// One Room per call or meeting: who is in, who waits, what each person may do, and which sound and video go where.
// Browsers never see the Cloudflare Realtime key. Every request for media passes this file.
import { DurableObject } from "cloudflare:workers";
import { type Env, passByToken, vaultOf } from "./index";
import { type Plan, lastEnd, nextAt } from "../src/meet/when";

const MAX_PEOPLE = 15, MAX_WAITING = 30, TICK = 30_000, MIN = 60_000;
type Kind = "a" | "v" | "s"; // audio, camera video, screen
export type Role = "host" | "cohost" | "presenter" | "participant" | "guest";
export type Access = "open" | "members" | "lobby" | "restricted";
export type Allow = { mic: boolean; cam: boolean; share: boolean; chat: boolean; react: boolean };
type Seat = {
  pid: string; name: string; uid?: string; avatar?: string | null; role: Role; in: boolean; audio: boolean; video: boolean; screen: boolean; hand: number; talk: boolean; hold: boolean; has: Kind[]; push?: string; pull?: string; bytes: number;
  /** 0 is the main room. */ br: number; net: number; /** Wants captions. */ cap: boolean; /** Agreed to be recorded. */ rok: boolean;
};
export type Meeting = { id: string; title: string; owner: string; by: string; created: number; expires: number; call?: boolean; access?: Access; /** What guests find at a meeting for members: a lobby, or a closed door. */ guests?: "lobby" | "no"; allow?: Partial<Allow>; note?: string } & Partial<Plan>;
type Meta = Meeting & { ended: boolean };
type Breakout = { names: string[]; put: Record<string, number>; until: number | null };
type Rec = { pid: string; name: string; at: number };
export type Report = { title: string; from: number; to: number; most: number; msgs: number; rec: boolean; people: { name: string; role: Role; member: boolean; first: number; last: number; here: number; talk: number; msgs: number; hands: number }[] };

/** What one viewer receives per camera, in kbit/s. The website uses the same steps, see src/meet/call.ts. */
export const camera = (people: number) => (people <= 2 ? 2000 : people <= 4 ? 900 : people <= 6 ? 450 : people <= 9 ? 250 : 150);
const BOOST = 500, SCREEN = 1500, AUDIO = 64, MARGIN = 1.25;
const ALL: Allow = { mic: true, cam: true, share: true, chat: true, react: true };
const FACES = ["👍", "❤️", "😂", "👏", "🎉", "😮", "😢", "🙏"];

const rid = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
const seatOf = (ws: WebSocket) => ws.deserializeAttachment() as Seat | null;
const show = (s: Seat) => ({ id: s.pid, name: s.name, member: !!s.uid, avatar: s.avatar ?? null, role: s.role, audio: s.audio, video: s.video, screen: s.screen, hand: s.hand, talk: s.talk, hold: s.hold, has: s.has, br: s.br, net: s.net, rok: s.rok });
const send = (ws: WebSocket, m: unknown) => { try { ws.send(JSON.stringify(m)); } catch { /* already gone */ } };
const lead = (r: Role) => r === "host" || r === "cohost", speaks = (r: Role) => lead(r) || r === "presenter";

export class Room extends DurableObject<Env> {
  sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`create table if not exists grants(key text primary key, pid text not null, name text not null, ok integer not null);
      create table if not exists pulls(pid text not null, mid text not null, src text not null, kind text not null, primary key(pid, mid));
      create table if not exists roles(who text primary key, role text not null);
      create table if not exists passes(code text primary key, name text not null, role text not null, at integer not null);
      create table if not exists log(pid text primary key, name text not null, role text not null, member integer not null, first integer not null, last integer not null, since integer, here integer not null default 0, talk integer not null default 0, talking integer, msgs integer not null default 0, hands integer not null default 0, uid text);`);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  private get kv() { return this.ctx.storage.kv; }
  private meta() { const m = this.kv.get<Meta & { open?: boolean }>("m"); return m && { ...m, access: m.access ?? (m.open ? "open" : "members") } as Meta & { access: Access }; }
  private allow(): Allow { return { ...ALL, ...this.meta()?.allow }; }
  private seats() { return this.ctx.getWebSockets().map((ws) => ({ ws, s: seatOf(ws)! })).filter((x) => x.s); }
  private inside() { return this.seats().filter((x) => x.s.in); }
  private all(m: unknown, but?: WebSocket) { for (const x of this.inside()) if (x.ws !== but) send(x.ws, m); }
  private near(br: number, m: unknown) { for (const x of this.inside()) if (x.s.br === br) send(x.ws, m); }
  private save(ws: WebSocket, s: Seat, tell = true) { ws.serializeAttachment(s); if (tell && s.in) this.all({ t: "upd", p: show(s) }); }
  private admits(s: Seat) { return this.meta()?.call ? lead(s.role) : speaks(s.role); }
  private knocks() { const w = this.seats().filter((x) => !x.s.in).map((x) => ({ id: x.s.pid, name: x.s.name, member: !!x.s.uid })); for (const x of this.inside()) if (this.admits(x.s)) send(x.ws, { t: "knock", list: w }); }
  /** What a role may do at this moment. Settings of the meeting only hold back participants and guests. */
  private may(s: Seat, k: keyof Allow) { if (this.meta()?.call || speaks(s.role)) return true; return k === "share" && s.role === "guest" ? false : this.allow()[k]; }
  private room() {
    const m = this.meta()!; return { title: m.title, access: m.access, guests: m.guests ?? "lobby", allow: this.allow(), rec: this.kv.get<Rec>("rec") ?? null, spot: this.kv.get<string[]>("spot") ?? [], br: this.kv.get<Breakout>("br") ?? null, started: this.kv.get<number>("started") ?? null };
  }
  private news(x: object) { this.all({ t: "room", ...x }); }

  async create(m: Meeting) { this.kv.put<Meta>("m", { ...m, ended: false }); await this.plan(); }
  /** The organizer changed the meeting on the Meetings page. */
  async update(p: Partial<Meeting>) { const m = this.meta(); if (!m) return; this.kv.put("m", { ...m, ...p }); this.news(this.room()); this.enforce(); await this.openDoor(); await this.plan(); }
  async end(why: string) {
    const m = this.meta(); if (!m) return;
    await this.report();
    for (const ws of this.ctx.getWebSockets()) { ws.serializeAttachment(null); send(ws, { t: "ended", why }); try { ws.close(4000, why); } catch { /* closed */ } }
    await this.ctx.storage.deleteAll();
    await vaultOf(this.env).meetGone(m.id);
  }
  /** Ends this session. The link of a meeting that will take place again, or later, keeps working. */
  private async over(why: string) {
    const m = this.meta()!, next = nextAt(m as Plan, Date.now() + 15 * MIN);
    if (m.call || !m.start || why === "expired" || !(next && (m.rep || next > Date.now() + 15 * MIN))) return this.end(why);
    await this.report();
    for (const ws of this.ctx.getWebSockets()) { ws.serializeAttachment(null); send(ws, { t: "ended", why }); try { ws.close(4000, why); } catch { /* closed */ } }
    await this.reset();
  }
  private async reset() { for (const k of ["rec", "spot", "br", "started", "seen", "most", "empty"]) this.kv.delete(k); this.sql.exec("delete from pulls; delete from log; update grants set ok=0;"); await this.plan(); }

  // ------------------------------------------------------------ attendance
  private note(s: Seat, col: "msgs" | "hands") { this.sql.exec(`update log set ${col}=${col}+1 where pid=?`, s.pid); }
  private came(s: Seat) { const now = Date.now(); this.sql.exec("insert into log(pid,name,role,member,first,last,since,uid) values(?,?,?,?,?,?,?,?) on conflict(pid) do update set name=excluded.name, role=excluded.role, since=coalesce(since,excluded.since)", s.pid, s.name, s.role, +!!s.uid, now, now, now, s.uid ?? null); }
  private went(pid: string) { const now = Date.now(); this.sql.exec("update log set here=here+coalesce(?-since,0), talk=talk+coalesce(?-talking,0), last=?, since=null, talking=null where pid=?", now, now, now, pid); }
  private sheet(): Report {
    const now = Date.now(), m = this.meta()!, l: any[] = [];
    // Somebody with an account who left and came back, or changed from phone to computer, is one person.
    for (const x of this.sql.exec<any>("select * from log order by first").toArray()) { const o = x.uid && l.find((y) => y.uid === x.uid); if (!o) l.push({ ...x }); else { for (const k of ["here", "talk", "msgs", "hands"]) o[k] += x[k]; o.last = Math.max(o.last, x.last); if (x.since) { if (o.since) o.since = Math.min(o.since, x.since); else o.since = x.since; } o.talking ??= x.talking; o.role = x.role; } }
    const from = this.kv.get<number>("started") ?? now;
    return { title: m.title, from, to: l.some((x) => x.since) ? now : Math.max(from, ...l.map((x) => x.last)), most: this.kv.get<number>("most") ?? l.length, msgs: l.reduce((n, x) => n + x.msgs, 0), rec: !!this.kv.get("wasrec"), people: l.map((x) => ({ name: x.name, role: x.role, member: !!x.member, first: x.first, last: x.since ? now : x.last, here: x.here + (x.since ? now - x.since : 0), talk: x.talk + (x.talking ? now - x.talking : 0), msgs: x.msgs, hands: x.hands })) };
  }
  /** Keeps the attendance list for the organizer. A look at an empty meeting is not worth a line. */
  private async report() {
    const m = this.meta(); if (!m || m.call || !this.kv.get("started")) return;
    const r = this.sheet(); this.kv.delete("started"); this.kv.delete("wasrec");
    if (r.people.length > 1 || r.to - r.from > MIN) await vaultOf(this.env).meetReport(m.owner, r);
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
    let m = this.meta();
    if (!m || m.ended) { send(ws, { t: "ended", why: "gone" }); return ws.close(4000, "gone"); }
    const who = typeof b.token === "string" && b.token ? await passByToken(b.token, m.id, this.env) : null;
    m = this.meta(); if (seatOf(ws) || !m) return;
    const pass = typeof b.pass === "string" && b.pass ? this.sql.exec<{ code: string; name: string; role: Role }>("select code,name,role from passes where code=?", b.pass).toArray()[0] : undefined;
    const name = (who?.name ?? String(b.name || pass?.name || "")).replace(/\s+/g, " ").trim().slice(0, 40) || "Guest";
    const old = typeof b.key === "string" ? this.sql.exec<{ pid: string; ok: number }>("select pid, ok from grants where key=?", b.key).toArray()[0] : undefined;
    // Somebody with an account who may not know the others here is treated like any guest.
    const host = who?.id === m.owner, known = !!who && (host || (m.call ? who.call : who.near)), invited = (known && !!who!.role) || !!pass;
    const pid = old?.pid ?? rid(8), set = this.sql.exec<{ role: Role }>("select role from roles where who=?", known ? who!.id : pid).toArray()[0]?.role;
    const role: Role = host ? "host" : m.call ? (known ? "cohost" : "guest") : set ?? (known ? who!.role ?? "participant" : pass && pass.role !== "guest" ? pass.role : "guest");
    // The same browser coming back after a dropped connection takes its old place.
    let back: Seat | undefined;
    if (old) for (const x of this.seats()) if (x.s.pid === old.pid && x.ws !== ws) { back = x.s; this.leave(x.ws, x.s, "moved"); }
    const br = this.kv.get<Breakout>("br"), rec = this.kv.get<Rec>("rec");
    const s: Seat = { pid, name, uid: known ? who!.id : undefined, avatar: known ? who!.avatar ?? null : null, role, in: false, audio: !!b.audio, video: !!b.video, screen: false, hand: back?.hand ?? 0, talk: false, hold: false, has: [], bytes: 0, br: br?.put[pid] ?? 0, net: 0, cap: false, rok: !!b.rok || !!back?.rok || rec?.pid === pid };
    const key = old ? b.key : rid(24);
    this.sql.exec("insert into grants(key,pid,name,ok) values(?,?,?,?) on conflict(key) do update set name=excluded.name", key, s.pid, name, 0);
    ws.serializeAttachment(s);
    send(ws, { t: "key", key });
    const turned = this.sql.exec<{ ok: number }>("select ok from grants where key=?", key).toArray()[0]?.ok === 1;
    const direct = lead(role) || turned || (m.access === "open") || (m.access === "members" && (known || invited)) || (m.access === "restricted" && invited);
    if (m.call ? known || turned || m.access === "open" : direct) return this.admit(ws, s);
    if (!m.call && ((m.access === "restricted" && !invited) || (m.access === "members" && m.guests === "no" && !known))) { const why = m.access === "restricted" ? "uninvited" : "members"; ws.serializeAttachment(null); send(ws, { t: "ended", why }); return ws.close(4003, why); }
    if (this.seats().filter((x) => !x.s.in).length > MAX_WAITING) { ws.serializeAttachment(null); send(ws, { t: "full" }); return ws.close(4001, "full"); }
    send(ws, { t: "wait", title: m.title, host: this.inside().some((x) => this.admits(x.s)) });
    this.knocks();
  }

  private async admit(ws: WebSocket, s: Seat) {
    if (this.inside().length >= MAX_PEOPLE) { ws.serializeAttachment(null); send(ws, { t: "full" }); return ws.close(4001, "full"); }
    const m = this.meta()!;
    this.sql.exec("update grants set ok=1 where pid=?", s.pid);
    if (!this.kv.get("started")) this.kv.put("started", Date.now());
    if (!this.may(s, "mic")) s.audio = false; if (!this.may(s, "cam")) s.video = false;
    s.in = true; ws.serializeAttachment(s); this.came(s);
    const n = this.inside().length; if (n > (this.kv.get<number>("most") ?? 0)) this.kv.put("most", n);
    send(ws, { t: "in", me: s.pid, role: s.role, mod: this.admits(s), open: m.access === "open", faces: FACES, ...this.room(), people: this.inside().map((x) => show(x.s)) });
    this.all({ t: "join", p: show(s) }, ws);
    this.knocks();
    // Someone who waited while the host was away is told that the host is here now.
    if (this.admits(s)) for (const x of this.seats()) if (!x.s.in) send(x.ws, { t: "wait", title: m.title, host: true });
    if (n === 1) { this.kv.put("tick", Date.now()); await this.plan(); }
  }

  private leave(ws: WebSocket, s: Seat, why: string) {
    ws.serializeAttachment(null);
    if (!this.meta()) return; // the meeting is already over
    if (why !== "closed") { send(ws, { t: "ended", why }); try { ws.close(4000, why); } catch { /* closed */ } }
    this.sql.exec("delete from pulls where pid=?", s.pid);
    if (s.in) { this.went(s.pid); this.all({ t: "left", id: s.pid }, ws); if (this.kv.get<Rec>("rec")?.pid === s.pid) this.recording(null); }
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
  private async drop(s: Seat, mids: string[]) {
    const have = mids.filter((mid) => this.sql.exec("delete from pulls where pid=? and mid=? returning mid", s.pid, mid).toArray().length);
    if (s.pull && have.length) await this.sfu(`/sessions/${s.pull}/tracks/close`, "PUT", { tracks: have.map((mid) => ({ mid })), force: true });
  }

  /** Makes sure nobody sends or receives what they no longer may: after a change of role, of settings or of room. */
  private enforce() {
    if (this.meta()?.call) return;
    for (const { ws, s } of this.inside()) {
      const cut = ([["a", "mic"], ["v", "cam"], ["s", "share"]] as const).filter(([k, w]) => s.has.includes(k) && !this.may(s, w)).map(([k]) => k);
      const mic = s.audio && !this.may(s, "mic"), cam = s.video && !this.may(s, "cam"), scr = s.screen && !this.may(s, "share");
      if (!cut.length && !mic && !cam && !scr) continue;
      this.save(ws, { ...s, audio: s.audio && !mic, video: s.video && !cam, screen: s.screen && !scr, has: s.has.filter((k) => !(cut as Kind[]).includes(k)) });
      send(ws, { t: "off", a: mic || cut.includes("a"), v: cam || cut.includes("v"), s: scr || cut.includes("s") });
    }
    this.trim();
  }
  private trim() {
    const by = new Map(this.inside().map((x) => [x.s.pid, x]));
    for (const { ws, s } of this.inside()) {
      const bad = this.sql.exec<{ mid: string; src: string; kind: Kind }>("select mid,src,kind from pulls where pid=?", s.pid).toArray().filter((r) => { const o = by.get(r.src)?.s; return !o || o.br !== s.br || !o.has.includes(r.kind); });
      if (!bad.length) continue;
      send(ws, { t: "cut", list: bad.map((r) => `${r.src}:${r.kind}`) });
      this.ctx.waitUntil(this.drop(s, bad.map((r) => r.mid)).catch((e) => console.error("cut", e)));
    }
  }
  /** Lets everyone in who no longer has to wait under the present settings. */
  private async openDoor() { if (this.meta()?.access === "open") for (const x of this.seats()) if (!x.s.in) await this.admit(x.ws, x.s); }
  private recording(r: Rec | null) { if (r) { this.kv.put("rec", r); this.kv.put("wasrec", true); } else this.kv.delete("rec"); this.news({ rec: r }); }
  private move(ws: WebSocket, n: number) { const s = seatOf(ws)!; if (s.br === n) return; this.save(ws, { ...s, br: n, talk: false }); send(ws, { t: "moved", br: n }); }
  private async closeRooms() { this.kv.delete("br"); for (const x of this.inside()) this.move(x.ws, 0); this.news({ br: null }); this.trim(); await this.plan(); }

  private async act(ws: WebSocket, s: Seat, b: any) {
    const ok = (x: object = {}) => b.n && send(ws, { t: "r", n: b.n, ...x });
    const need = (x: boolean) => { if (!x) throw { code: "not_allowed" }; };
    const find = (id: unknown) => this.seats().find((x) => x.s.pid === id);
    /** Nobody acts on the organizer, and a co-organizer doesn't act on another one. */
    const above = (o: Seat) => o.pid === s.pid || s.role === "host" || (!lead(o.role) && lead(s.role)) || (!speaks(o.role) && speaks(s.role));
    const m = this.meta()!, chief = lead(s.role);
    switch (b.t) {
      case "state": {
        const up = !!b.hand && !s.hand; if (up) this.note(s, "hands");
        const n = { ...s, audio: !!b.audio && this.may(s, "mic"), video: !!b.video && this.may(s, "cam"), screen: !!b.screen && this.may(s, "share"), hold: !!b.hold, hand: b.hand ? s.hand || Date.now() : 0 };
        if (!n.screen && s.has.includes("s")) n.has = n.has.filter((k) => k !== "s");
        this.save(ws, n); return ok();
      }
      case "talk": if (s.talk !== !!b.on) { const now = Date.now(); this.sql.exec(b.on ? "update log set talking=? where pid=?" : "update log set talk=talk+coalesce(?-talking,0), talking=null where pid=?", now, s.pid); this.save(ws, { ...s, talk: !!b.on }); } return;
      case "net": { const v = Math.max(0, Math.min(2, Math.round(Number(b.v)) || 0)); if (v !== s.net) this.save(ws, { ...s, net: v }); return; }
      case "chat": { need(this.may(s, "chat")); const text = String(b.text ?? "").trim().slice(0, 1000); if (text) { this.note(s, "msgs"); this.near(s.br, { t: "chat", id: s.pid, name: s.name, text, at: Date.now() }); } return ok(); }
      case "react": { need(this.may(s, "react")); if (FACES.includes(b.e)) this.near(s.br, { t: "react", id: s.pid, name: s.name, e: b.e }); return ok(); }
      case "stats": { const n = Number(b.bytes); if (n > s.bytes && n < 1e12) { this.kv.put("seen", (this.kv.get<number>("seen") ?? 0) + n - s.bytes); this.save(ws, { ...s, bytes: n }, false); } return; }

      case "push": {
        const tracks = (Array.isArray(b.tracks) ? b.tracks : []).slice(0, 3).filter((t: any) => /^[avs]$/.test(t?.k) && typeof t.mid === "string");
        if (!tracks.length || typeof b.sdp !== "string") throw { code: "bad_request" };
        const id = b.fresh || !s.push ? (await this.sfu("/sessions/new", "POST")).sessionId : s.push;
        const r = await this.sfu(`/sessions/${id}/tracks/new`, "POST", { sessionDescription: { type: "offer", sdp: b.sdp }, tracks: tracks.map((t: any) => ({ location: "local", mid: t.mid, trackName: t.k })) });
        if (r.tracks?.some((t: any) => t.errorCode)) throw { code: "media" };
        this.patch(ws, b.fresh ? { push: id, has: [] } : { push: id }, !!b.fresh);
        return ok({ sdp: r.sessionDescription.sdp });
      }
      case "live": { const k = (Array.isArray(b.k) ? b.k : []).filter((k: any) => (k === "a" && this.may(s, "mic")) || (k === "v" && this.may(s, "cam")) || (k === "s" && this.may(s, "share"))); this.save(ws, { ...s, has: [...new Set([...s.has, ...k])] as Kind[] }); return ok(); }

      case "pull": {
        const want: { p: string; k: Kind; src: string }[] = [];
        for (const w of (Array.isArray(b.want) ? b.want : []).slice(0, 45)) { const o = find(w?.p)?.s; if (o?.in && o.push && o.pid !== s.pid && o.br === s.br && o.has.includes(w.k)) want.push({ p: o.pid, k: w.k, src: o.push }); }
        const fresh = b.fresh || !s.pull;
        if (fresh) this.sql.exec("delete from pulls where pid=?", s.pid);
        if (!want.length) return ok({ tracks: [] });
        const id = fresh ? (await this.sfu("/sessions/new", "POST")).sessionId : s.pull;
        const r = await this.sfu(`/sessions/${id}/tracks/new`, "POST", { tracks: want.map((w) => ({ location: "remote", sessionId: w.src, trackName: w.k })) });
        this.patch(ws, { pull: id });
        const got = (r.tracks ?? []).map((t: any, i: number) => ({ mid: t.mid, bad: !!t.errorCode, ...(want.find((w) => w.src === t.sessionId && w.k === t.trackName) ?? want[i]) }));
        for (const g of got) if (!g.bad && g.mid) this.sql.exec("insert or replace into pulls(pid,mid,src,kind) values(?,?,?,?)", s.pid, g.mid, g.p, g.k);
        ok({ sdp: r.requiresImmediateRenegotiation ? r.sessionDescription.sdp : undefined, tracks: got.map((g: any) => ({ p: g.p, k: g.k, mid: g.mid, bad: g.bad })) });
        return this.trim(); // something may have changed while the media server was working
      }
      case "answer": if (!s.pull || typeof b.sdp !== "string") throw { code: "bad_request" }; await this.sfu(`/sessions/${s.pull}/renegotiate`, "PUT", { sessionDescription: { type: "answer", sdp: b.sdp } }); return ok();
      case "drop": await this.drop(s, (Array.isArray(b.mids) ? b.mids : []).slice(0, 60).map(String)); return ok();

      // ------------------------------------------- running a meeting
      case "admit": { need(this.admits(s)); for (const x of this.seats()) if (!x.s.in && (b.id === "*" || x.s.pid === b.id)) await this.admit(x.ws, x.s); return ok(); }
      case "deny": { need(this.admits(s)); const x = find(b.id); if (x && !x.s.in) this.leave(x.ws, x.s, "denied"); return ok(); }
      case "mute": { need(speaks(s.role)); for (const x of this.inside()) if (x.ws !== ws && x.s.audio && above(x.s) && (b.id === "*" ? !speaks(x.s.role) : x.s.pid === b.id)) send(x.ws, { t: "mute", by: s.name }); return ok(); }
      case "camoff": { need(chief); const x = find(b.id); if (x && above(x.s)) send(x.ws, { t: "off", v: true, by: s.name }); return ok(); }
      case "lower": { need(speaks(s.role)); for (const x of this.inside()) if (x.s.hand && (b.id === "*" || x.s.pid === b.id)) { this.save(x.ws, { ...x.s, hand: 0 }); send(x.ws, { t: "lower" }); } return ok(); }
      case "kick": { need(chief); const x = find(b.id); if (x) { need(m.call ? !x.s.uid || s.uid === m.owner : above(x.s) && x.ws !== ws); this.sql.exec("delete from grants where pid=?", x.s.pid); this.leave(x.ws, x.s, "removed"); } return ok(); }
      case "open": { need(m.call === true && chief); this.kv.put("m", { ...m, access: b.on ? "open" : "members" }); this.all({ t: "open", on: !!b.on }); await this.openDoor(); return ok(); }
      case "role": {
        need(s.role === "host"); const x = find(b.id); need(!!x?.s.in && x.s.role !== "host" && ["cohost", "presenter", "participant"].includes(b.role));
        const role: Role = b.role === "participant" && !x!.s.uid ? "guest" : b.role; need(!!x!.s.uid || role !== "cohost"); // somebody without an account can't run the meeting
        this.sql.exec("insert or replace into roles(who,role) values(?,?)", x!.s.uid ?? x!.s.pid, role); this.sql.exec("update log set role=? where pid=?", role, x!.s.pid);
        this.save(x!.ws, { ...x!.s, role }); send(x!.ws, { t: "role", role, mod: this.admits({ ...x!.s, role }) }); this.enforce(); this.knocks(); return ok();
      }
      case "set": {
        need(chief && !m.call); const n = { ...m };
        if (["open", "members", "lobby", "restricted"].includes(b.access)) n.access = b.access; if (["lobby", "no"].includes(b.guests)) n.guests = b.guests;
        if (b.allow && typeof b.allow === "object") n.allow = Object.fromEntries(Object.keys(ALL).map((k) => [k, b.allow[k] === undefined ? this.allow()[k as keyof Allow] : !!b.allow[k]])) as Allow;
        this.kv.put("m", n); await vaultOf(this.env).meetSet(m.id, { access: n.access, guests: n.guests, allow: n.allow }); this.news(this.room()); this.enforce(); await this.openDoor(); return ok();
      }
      case "pass": { // a link that is only for one guest
        need(chief && !m.call); const name = String(b.name ?? "").replace(/\s+/g, " ").trim().slice(0, 40); need(!!name && this.sql.exec<{ c: number }>("select count(*) c from passes").one().c < 60);
        const code = rid(12); this.sql.exec("insert into passes(code,name,role,at) values(?,?,?,?)", code, name, "guest", Date.now()); return ok({ code });
      }
      case "spot": { need(chief); const l = (this.kv.get<string[]>("spot") ?? []).filter((x) => x !== b.id && find(x)); if (b.on && find(b.id)) l.push(b.id); this.kv.put("spot", l.slice(-3)); this.news({ spot: l.slice(-3) }); return ok(); }
      case "rec": { need(chief); const r = this.kv.get<Rec>("rec"); if (b.on) { if (r && r.pid !== s.pid) throw { code: "busy" }; this.patch(ws, { rok: true }, true); this.recording({ pid: s.pid, name: s.name, at: Date.now() }); } else if (r) { this.recording(null); for (const x of this.inside()) this.patch(x.ws, { rok: false }, true); } return ok(); }
      case "recok": this.save(ws, { ...s, rok: !!b.on }); return ok();
      case "cap": { this.save(ws, { ...s, cap: !!b.on }, false); this.hearing(); return ok({ left: await vaultOf(this.env).aiLeft() }); }
      case "sheet": need(chief && !m.call); return ok({ sheet: this.sheet() });

      case "rooms": {
        need(chief && !m.call); const names = (Array.isArray(b.names) ? b.names : []).slice(0, 7).map((x: any, i: number) => String(x ?? "").trim().slice(0, 30) || `Room ${i + 1}`); need(names.length > 0);
        const put: Record<string, number> = {}; for (const [k, v] of Object.entries(b.put ?? {})) { const x = find(k); if (x?.s.in && Number.isInteger(v) && (v as number) >= 0 && (v as number) <= names.length) put[k] = v as number; }
        const mins = Number(b.mins) || 0; this.kv.put<Breakout>("br", { names, put, until: mins > 0 ? Date.now() + Math.min(mins, 180) * MIN : null });
        this.kv.delete("spot"); this.news(this.room()); for (const x of this.inside()) this.move(x.ws, put[x.s.pid] ?? 0); this.trim(); await this.plan(); return ok();
      }
      case "go": { // the organizer walks around, others may move between the main room and their own
        const r = this.kv.get<Breakout>("br"), n = Number(b.br); need(!!r && Number.isInteger(n) && n >= 0 && n <= r.names.length && (chief || n === 0 || r.put[s.pid] === n)); this.move(ws, n); this.trim(); return ok();
      }
      case "put": { need(chief); const r = this.kv.get<Breakout>("br"), x = find(b.id), n = Number(b.br); need(!!r && !!x?.s.in && Number.isInteger(n) && n >= 0 && n <= r.names.length); r!.put[x!.s.pid] = n; this.kv.put("br", r!); this.news({ br: r }); this.move(x!.ws, n); this.trim(); return ok(); }
      case "unroom": { need(chief); const r = this.kv.get<Breakout>("br"); if (r) { r.until = Date.now() + 10_000; this.kv.put("br", r); this.news({ br: r }); await this.plan(); } return ok(); }
      case "help": { need(s.br > 0); for (const x of this.inside()) if (lead(x.s.role)) send(x.ws, { t: "help", id: s.pid, name: s.name, br: s.br }); return ok(); }
      case "tell": { need(chief); const text = String(b.text ?? "").trim().slice(0, 300); if (text) this.all({ t: "said", name: s.name, text }); return ok(); }
      case "end": need(chief); ok(); return m.call ? this.end("ended") : this.over("ended");
    }
  }

  // -------------------------------------------------------------- captions
  /** Tells browsers whether somebody reads along. Only then is anything that is said turned into text. */
  private hearing() { const on = this.inside().filter((x) => x.s.cap).map((x) => x.s.br); for (const x of this.inside()) send(x.ws, { t: "ears", on: on.includes(x.s.br) }); }
  /** A few seconds of one person's voice come in, and go out as text. The sound is not kept. */
  async say(key: string, wav: ArrayBuffer, lang: string): Promise<string> {
    const g = this.sql.exec<{ pid: string }>("select pid from grants where key=? and ok=1", key).toArray()[0], x = g && this.inside().find((y) => y.s.pid === g.pid);
    if (!x || !x.s.audio || !this.may(x.s, "mic")) return "not_here"; const secs = wav.byteLength / 32_000; if (secs < 0.2 || secs > 16) return "bad_request";
    if (!this.inside().some((y) => y.s.cap && y.s.br === x.s.br)) return "nobody";
    if (!(await vaultOf(this.env).aiSpend(secs))) { for (const y of this.inside()) if (y.s.cap) { this.save(y.ws, { ...y.s, cap: false }, false); send(y.ws, { t: "capoff" }); } this.hearing(); return "limit"; }
    const text = (await hear(wav, lang, this.env)).replace(/\s+/g, " ").trim().slice(0, 600); if (!text) return "silence";
    for (const y of this.inside()) if (y.s.cap && y.s.br === x.s.br) send(y.ws, { t: "cap", id: x.s.pid, name: x.s.name, text, at: Date.now() });
    return "ok";
  }

  /** Sets the alarm for whatever comes first. */
  private async plan() {
    const m = this.meta(); if (!m) return; const now = Date.now(), at = [m.expires], n = this.inside().length, next = m.start ? nextAt(m as Plan, now) : null;
    if (m.call && !n) at.push(Math.max(m.created + 120_000, now + 1000)); if (n) at.push(Math.max(now + 1000, (this.kv.get<number>("tick") ?? 0) + TICK)); else if (this.kv.get("started")) at.push(now + 2 * TICK);
    if (next) { const r = next - 10 * MIN; if (r > now) at.push(r); else if (this.kv.get("told") !== next) at.push(now + 1000); }
    const br = this.kv.get<Breakout>("br"); if (br?.until) at.push(br.until);
    await this.ctx.storage.setAlarm(Math.max(now + 250, Math.min(...at)));
  }
  /** Every 30 seconds: count the traffic, and stop before the free amount is used up. Also reminders and the end of breakout rooms. */
  override async alarm() {
    const m = this.meta(); if (!m) return; const now = Date.now();
    if (now >= m.expires) return this.end("expired");
    const br = this.kv.get<Breakout>("br"); if (br?.until && now >= br.until - 100) await this.closeRooms();
    const next = m.start ? nextAt(m as Plan, now) : null;
    if (next && now >= next - 10 * MIN - 500 && this.kv.get("told") !== next) { this.kv.put("told", next); if (now < next + 5 * MIN) await ping(m.id, this.env); }
    const inside = this.inside(), n = inside.length;
    if (!n && m.call) return this.end("ended"); // a call is over when everybody has left
    if (!n) { if (this.kv.get("started")) { if (!this.kv.get("empty")) { this.kv.put("empty", 1); return this.plan(); } await this.report(); await this.reset(); } return this.plan(); }
    this.kv.delete("empty");
    const last = this.kv.get<number>("tick") ?? 0; if (now - last < TICK - 2000) return this.plan(); this.kv.put("tick", now); const secs = now - last < 4 * TICK ? (now - last) / 1000 : TICK / 1000;
    let kbit = 0; const size = (id: string) => { const s = inside.find((x) => x.s.pid === id)?.s; return inside.filter((x) => x.s.br === s?.br).length; };
    for (const r of this.sql.exec<{ pid: string; kind: Kind; c: number }>("select pid, kind, count(*) c from pulls group by pid, kind")) kbit += r.c * (r.kind === "a" ? AUDIO : r.kind === "s" ? SCREEN : camera(size(r.pid)));
    kbit += Math.max(0, BOOST - camera(n)) * (n - 1);
    const guess = ((kbit * 1000) / 8) * secs * MARGIN, seen = this.kv.get<number>("seen") ?? 0;
    this.kv.put("seen", 0);
    if (!(await vaultOf(this.env).meetSpend(Math.ceil(Math.max(guess, seen))))) return this.end("limit");
    await this.plan();
  }
}

/** Asks for what is due about a meeting to be sent: invitations, changes, reminders. Harmless to call at any time. */
export const ping = (id: string, env: Env) => fetch(`${env.SUPABASE_URL}/functions/v1/gate`, { method: "POST", headers: { apikey: env.SUPABASE_KEY, "content-type": "application/json" }, body: JSON.stringify({ a: "meet", id }) }).then((r) => { if (!r.ok) console.error("ping", r.status); }).catch((e) => console.error("ping", e));
/** When a room can be thrown away. */
export const until = (m: Partial<Plan>, now: number) => (m.start ? lastEnd(m as Plan) + 86_400_000 : now + 7 * 86_400_000);

async function hear(wav: ArrayBuffer, lang: string, env: Env): Promise<string> {
  const u = new Uint8Array(wav); let bin = ""; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
  const input = { audio: btoa(bin), task: "transcribe", vad_filter: true, ...(/^[a-z]{2}$/.test(lang) ? { language: lang } : {}) };
  try {
    const r: any = env.AI ? await env.AI.run("@cf/openai/whisper-large-v3-turbo" as any, input as any) : env.AI_URL ? await (await fetch(env.AI_URL, { method: "POST", body: JSON.stringify(input) })).json() : null;
    return String(r?.text ?? "");
  } catch (e) { console.error("captions", String(e).slice(0, 200)); return ""; }
}
