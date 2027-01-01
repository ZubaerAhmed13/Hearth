// One Room per meeting: who is in, who waits, and which sound and video go where.
// Browsers never see the Cloudflare Realtime key. Every request for media passes this file.
import { DurableObject } from "cloudflare:workers";
import { type Env, memberByToken, vaultOf } from "./index";

const MAX_PEOPLE = 15, MAX_WAITING = 30, TICK = 30_000;
type Kind = "a" | "v" | "s"; // audio, camera video, screen
type Seat = { pid: string; name: string; uid?: string; avatar?: string | null; in: boolean; audio: boolean; video: boolean; screen: boolean; hand: boolean; talk: boolean; has: Kind[]; push?: string; pull?: string; bytes: number };
export type Meeting = { id: string; title: string; owner: string; by: string; created: number; expires: number; call?: boolean };
type Meta = Meeting & { open: boolean; ended: boolean };

/** What one viewer receives per camera, in kbit/s. The website uses the same steps, see src/meet/call.ts. */
export const camera = (people: number) => (people <= 2 ? 1200 : people <= 4 ? 700 : people <= 6 ? 400 : people <= 9 ? 250 : 150);
const BOOST = 500, SCREEN = 1500, AUDIO = 64, MARGIN = 1.25;

const rid = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
const seatOf = (ws: WebSocket) => ws.deserializeAttachment() as Seat | null;
const show = (s: Seat) => ({ id: s.pid, name: s.name, member: !!s.uid, avatar: s.avatar ?? null, audio: s.audio, video: s.video, screen: s.screen, hand: s.hand, talk: s.talk, has: s.has });
const send = (ws: WebSocket, m: unknown) => { try { ws.send(JSON.stringify(m)); } catch { /* already gone */ } };

export class Room extends DurableObject<Env> {
  sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`create table if not exists grants(key text primary key, pid text not null, name text not null, ok integer not null);
      create table if not exists pulls(pid text not null, mid text not null, src text not null, kind text not null, primary key(pid, mid));`);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  private meta() { return this.ctx.storage.kv.get<Meta>("m"); }
  private seats() { return this.ctx.getWebSockets().map((ws) => ({ ws, s: seatOf(ws)! })).filter((x) => x.s); }
  private inside() { return this.seats().filter((x) => x.s.in); }
  private all(m: unknown, but?: WebSocket) { for (const x of this.inside()) if (x.ws !== but) send(x.ws, m); }
  private save(ws: WebSocket, s: Seat, tell = true) { ws.serializeAttachment(s); if (tell && s.in) this.all({ t: "upd", p: show(s) }); }
  private knocks() { const w = this.seats().filter((x) => !x.s.in).map((x) => ({ id: x.s.pid, name: x.s.name })); for (const x of this.inside()) if (x.s.uid) send(x.ws, { t: "knock", list: w }); }

  async create(m: Meeting) { this.ctx.storage.kv.put<Meta>("m", { ...m, open: false, ended: false }); await this.ctx.storage.setAlarm(m.call ? m.created + 120_000 : m.expires); }
  async end(why: string) {
    const m = this.meta(); if (!m) return;
    for (const ws of this.ctx.getWebSockets()) { send(ws, { t: "ended", why }); try { ws.close(4000, why); } catch { /* closed */ } }
    await this.ctx.storage.deleteAll();
    await vaultOf(this.env).meetGone(m.id);
  }

  override async fetch(): Promise<Response> {
    if (this.ctx.getWebSockets().length >= MAX_PEOPLE + MAX_WAITING) return new Response(null, { status: 503 });
    const p = new WebSocketPair();
    this.ctx.acceptWebSocket(p[1]);
    return new Response(null, { status: 101, webSocket: p[0] });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > 200_000) return ws.close(1009, "too big");
    let b: any; try { b = JSON.parse(raw); } catch { return; }
    if (!b || typeof b !== "object") return;
    try {
      const s = seatOf(ws);
      if (!s) { if (b.t === "hello") await this.hello(ws, b); return; }
      if (!s.in) return; // people who wait can do nothing
      await this.act(ws, s, b);
    } catch (e: any) { if (b.n) send(ws, { t: "r", n: b.n, error: e?.code || "failed" }); if (!e?.code) console.error(e); }
  }

  private async hello(ws: WebSocket, b: any) {
    const m = this.meta();
    if (!m || m.ended) { send(ws, { t: "ended", why: "gone" }); return ws.close(4000, "gone"); }
    const who = typeof b.token === "string" && b.token ? await memberByToken(b.token, this.env) : null;
    if (seatOf(ws)) return;
    const name = (who?.name ?? String(b.name ?? "")).replace(/\s+/g, " ").trim().slice(0, 40) || "Guest";
    const old = typeof b.key === "string" ? this.sql.exec<{ pid: string; ok: number }>("select pid, ok from grants where key=?", b.key).toArray()[0] : undefined;
    // The same browser coming back after a dropped connection takes its old place.
    if (old) for (const x of this.seats()) if (x.s.pid === old.pid && x.ws !== ws) this.leave(x.ws, x.s, "moved");
    const s: Seat = { pid: old?.pid ?? rid(8), name, uid: who?.id, avatar: who?.avatar ?? null, in: false, audio: !!b.audio, video: !!b.video, screen: false, hand: false, talk: false, has: [], bytes: 0 };
    const key = old ? b.key : rid(24);
    this.sql.exec("insert into grants(key,pid,name,ok) values(?,?,?,?) on conflict(key) do update set name=excluded.name", key, s.pid, name, 0);
    ws.serializeAttachment(s);
    send(ws, { t: "key", key });
    if (who || old?.ok || m.open) return this.admit(ws, s);
    if (this.seats().filter((x) => !x.s.in).length > MAX_WAITING) { send(ws, { t: "full" }); return ws.close(4001, "full"); }
    send(ws, { t: "wait", title: m.title, host: this.inside().some((x) => x.s.uid) });
    this.knocks();
  }

  private async admit(ws: WebSocket, s: Seat) {
    if (this.inside().length >= MAX_PEOPLE) { send(ws, { t: "full" }); return ws.close(4001, "full"); }
    const m = this.meta()!;
    this.sql.exec("update grants set ok=1 where pid=?", s.pid);
    s.in = true; ws.serializeAttachment(s);
    send(ws, { t: "in", me: s.pid, mod: !!s.uid, title: m.title, open: m.open, people: this.inside().map((x) => show(x.s)) });
    this.all({ t: "join", p: show(s) }, ws);
    this.knocks();
    if (this.inside().length === 1) await this.ctx.storage.setAlarm(Date.now() + TICK);
  }

  private leave(ws: WebSocket, s: Seat, why: string) {
    ws.serializeAttachment(null);
    if (!this.meta()) return; // the meeting is already over
    if (why !== "closed") { send(ws, { t: "ended", why }); try { ws.close(4000, why); } catch { /* closed */ } }
    this.sql.exec("delete from pulls where pid=?", s.pid);
    if (s.in) this.all({ t: "left", id: s.pid }, ws);
    this.knocks();
  }
  override async webSocketClose(ws: WebSocket) { const s = seatOf(ws); if (s) this.leave(ws, s, "closed"); }
  override async webSocketError(ws: WebSocket) { const s = seatOf(ws); if (s) this.leave(ws, s, "closed"); }

  private async sfu(path: string, method: string, body?: unknown) {
    if (!this.env.CALLS_APP_ID || !this.env.CALLS_SECRET) throw { code: "not_ready" };
    const r = await fetch(`${this.env.CALLS_URL || "https://rtc.live.cloudflare.com/v1"}/apps/${this.env.CALLS_APP_ID}${path}`, { method, headers: { authorization: `Bearer ${this.env.CALLS_SECRET}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const d = (await r.json().catch(() => ({}))) as any;
    if (!r.ok || d.errorCode) { console.error("sfu", path.split("/").pop(), r.status, d.errorCode, d.errorDescription); throw { code: "media" }; }
    return d;
  }
  /** Saves onto the newest copy of a seat, because others may have changed it while we waited for the network. */
  private patch(ws: WebSocket, p: Partial<Seat>, tell = false) { const s = seatOf(ws); if (s) this.save(ws, { ...s, ...p }, tell); return s; }

  private async act(ws: WebSocket, s: Seat, b: any) {
    const ok = (x: object = {}) => b.n && send(ws, { t: "r", n: b.n, ...x });
    const mod = () => { if (!s.uid) throw { code: "not_allowed" }; };
    const find = (id: unknown) => this.seats().find((x) => x.s.pid === id);
    switch (b.t) {
      case "state": this.save(ws, { ...s, audio: !!b.audio, video: !!b.video, screen: !!b.screen, hand: !!b.hand }); return ok();
      case "talk": if (s.talk !== !!b.on) this.save(ws, { ...s, talk: !!b.on }); return;
      case "chat": { const text = String(b.text ?? "").trim().slice(0, 1000); if (text) this.all({ t: "chat", id: s.pid, name: s.name, text, at: Date.now() }); return ok(); }
      case "stats": { const n = Number(b.bytes); if (n > s.bytes && n < 1e12) { this.ctx.storage.kv.put("seen", (this.ctx.storage.kv.get<number>("seen") ?? 0) + n - s.bytes); this.save(ws, { ...s, bytes: n }, false); } return; }

      case "push": {
        const tracks = (Array.isArray(b.tracks) ? b.tracks : []).slice(0, 3).filter((t: any) => /^[avs]$/.test(t?.k) && typeof t.mid === "string");
        if (!tracks.length || typeof b.sdp !== "string") throw { code: "bad_request" };
        const id = b.fresh || !s.push ? (await this.sfu("/sessions/new", "POST")).sessionId : s.push;
        const r = await this.sfu(`/sessions/${id}/tracks/new`, "POST", { sessionDescription: { type: "offer", sdp: b.sdp }, tracks: tracks.map((t: any) => ({ location: "local", mid: t.mid, trackName: t.k })) });
        if (r.tracks?.some((t: any) => t.errorCode)) throw { code: "media" };
        this.patch(ws, b.fresh ? { push: id, has: [] } : { push: id }, !!b.fresh);
        return ok({ sdp: r.sessionDescription.sdp });
      }
      case "live": this.save(ws, { ...s, has: [...new Set([...s.has, ...(b.k ?? []).filter((k: any) => /^[avs]$/.test(k))])] as Kind[] }); return ok();

      case "pull": {
        const want: { p: string; k: Kind; src: string }[] = [];
        for (const w of (Array.isArray(b.want) ? b.want : []).slice(0, 45)) { const o = find(w?.p)?.s; if (o?.in && o.push && o.pid !== s.pid && o.has.includes(w.k)) want.push({ p: o.pid, k: w.k, src: o.push }); }
        const fresh = b.fresh || !s.pull;
        if (fresh) this.sql.exec("delete from pulls where pid=?", s.pid);
        if (!want.length) return ok({ tracks: [] });
        const id = fresh ? (await this.sfu("/sessions/new", "POST")).sessionId : s.pull;
        const r = await this.sfu(`/sessions/${id}/tracks/new`, "POST", { tracks: want.map((w) => ({ location: "remote", sessionId: w.src, trackName: w.k })) });
        this.patch(ws, { pull: id });
        const got = (r.tracks ?? []).map((t: any, i: number) => ({ mid: t.mid, bad: !!t.errorCode, ...(want.find((w) => w.src === t.sessionId && w.k === t.trackName) ?? want[i]) }));
        for (const g of got) if (!g.bad && g.mid) this.sql.exec("insert or replace into pulls(pid,mid,src,kind) values(?,?,?,?)", s.pid, g.mid, g.p, g.k);
        return ok({ sdp: r.requiresImmediateRenegotiation ? r.sessionDescription.sdp : undefined, tracks: got.map((g: any) => ({ p: g.p, k: g.k, mid: g.mid, bad: g.bad })) });
      }
      case "answer": if (!s.pull || typeof b.sdp !== "string") throw { code: "bad_request" }; await this.sfu(`/sessions/${s.pull}/renegotiate`, "PUT", { sessionDescription: { type: "answer", sdp: b.sdp } }); return ok();
      case "drop": {
        const mids = (Array.isArray(b.mids) ? b.mids : []).slice(0, 60).map(String);
        if (s.pull && mids.length) await this.sfu(`/sessions/${s.pull}/tracks/close`, "PUT", { tracks: mids.map((mid: string) => ({ mid })), force: true });
        for (const mid of mids) this.sql.exec("delete from pulls where pid=? and mid=?", s.pid, mid);
        return ok();
      }

      // Only for people with a Hearth account
      case "admit": { mod(); for (const x of this.seats()) if (!x.s.in && (b.id === "*" || x.s.pid === b.id)) await this.admit(x.ws, x.s); return ok(); }
      case "deny": { mod(); const x = find(b.id); if (x && !x.s.in) this.leave(x.ws, x.s, "denied"); return ok(); }
      case "mute": { mod(); const x = find(b.id); if (x) send(x.ws, { t: "mute", by: s.name }); return ok(); }
      case "kick": { mod(); const x = find(b.id); if (x?.s.uid && s.uid !== this.meta()?.owner) throw { code: "not_allowed" }; if (x) { this.sql.exec("delete from grants where pid=?", x.s.pid); this.leave(x.ws, x.s, "removed"); } return ok(); }
      case "open": { mod(); const m = this.meta()!; this.ctx.storage.kv.put("m", { ...m, open: !!b.on }); this.all({ t: "open", on: !!b.on }); if (b.on) for (const x of this.seats()) if (!x.s.in) await this.admit(x.ws, x.s); return ok(); }
      case "end": mod(); return this.end("ended");
    }
  }

  /** Every 30 seconds: count the traffic, and stop before the free amount is used up. */
  override async alarm() {
    const m = this.meta(); if (!m) return;
    if (Date.now() >= m.expires) return this.end("expired");
    const n = this.inside().length;
    if (!n && m.call) return this.end("ended"); // a call is over when everybody has left
    if (!n) return void (await this.ctx.storage.setAlarm(m.expires));
    let kbit = 0;
    for (const r of this.sql.exec<{ kind: Kind; c: number }>("select kind, count(*) c from pulls group by kind")) kbit += r.c * (r.kind === "a" ? AUDIO : r.kind === "s" ? SCREEN : camera(n));
    kbit += Math.max(0, BOOST - camera(n)) * (n - 1);
    const guess = ((kbit * 1000) / 8) * (TICK / 1000) * MARGIN, seen = this.ctx.storage.kv.get<number>("seen") ?? 0;
    this.ctx.storage.kv.put("seen", 0);
    if (!(await vaultOf(this.env).meetSpend(Math.ceil(Math.max(guess, seen))))) return this.end("limit");
    await this.ctx.storage.setAlarm(Math.min(Date.now() + TICK, m.expires));
  }
}
