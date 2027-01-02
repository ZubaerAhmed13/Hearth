// One tournament: who takes part, who plays whom, and what is said about it. The games themselves are ordinary tables, which report back here.
import { DurableObject } from "cloudflare:workers";
import { type Env, gamerByToken } from "./index";
import { arcadeOf } from "./arcade";
import { type Setup, callOut, rnd, setup } from "./table";
import { type Duel, type Kind, draw, pair, roundsOf, settle, step, table as standings } from "../src/games/cup";

const DAY = 86_400_000, MIN = 60_000, MAX = 32, MAX_IN = 120;
export type CupSet = { name: string; game: string; opts: Record<string, number>; clock: number; kind: Kind; size: number; open: boolean; at: number | null; /** a new round every so many milliseconds; 0 is as soon as everybody is done */ every: number };
type Meta = CupSet & { id: string; host: string; hostUid: string | null; hostName: string; created: number; started: number; expires: number; phase: "join" | "play" | "over" };
type Man = { pid: string; key: string; name: string; uid?: string; avatar?: string | null; out?: boolean };
type Here = { pid: string; name: string; uid?: string; avatar?: string | null };
type Line = { id: string; name: string; text: string; at: number };
const rid = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
const id22 = (): string => { const x = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, ""); return isCup(x) ? id22() : x; };
/** The address of a tournament always begins like this, and that of a table never does. */
export const isCup = (i?: string) => !!i && i.startsWith("CUP"); export const newCup = () => `CUP${id22().slice(0, 19)}`; export const newTable = id22;
export const cupOf = (env: Env, id: string) => env.CUP.get(env.CUP.idFromName(id));
const hereOf = (ws: WebSocket) => ws.deserializeAttachment() as Here | null, send = (ws: WebSocket, m: unknown) => { try { ws.send(JSON.stringify(m)); } catch { /* gone */ } };
export function wishCup(b: any, old?: CupSet): CupSet {
  const s: Setup = setup({ ...b, seats: 2 }, old ? { ...old, seats: 2, watch: true } : undefined), kind = (["ko", "all", "swiss"] as const).find((k) => k === b.kind) ?? old?.kind ?? "ko", size = Math.round(Number(b.size ?? old?.size ?? 16)) || 16, name = String(b.name ?? old?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 50);
  return { name: name || "Tournament", game: s.game, opts: s.opts, clock: s.clock, kind, size: Math.max(2, Math.min(kind === "all" ? 12 : MAX, size)), open: b.open === undefined ? old?.open ?? false : !!b.open, at: s.at, every: b.every === undefined ? old?.every ?? 0 : [0, DAY, 7 * DAY].includes(b.every) ? b.every : 0 };
}

export class Cup extends DurableObject<Env> {
  sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) { super(ctx, env); this.sql.exec("create table if not exists grants(key text primary key, pid text not null, uid text)"); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); }
  private get kv() { return this.ctx.storage.kv; }
  private meta() { return this.kv.get<Meta>("m"); } private men() { return this.kv.get<Man[]>("men") ?? []; } private duels() { return this.kv.get<Duel[]>("duels") ?? []; }
  private here() { return this.ctx.getWebSockets().map((ws) => ({ ws, h: hereOf(ws)! })).filter((x) => x.h); }
  private tables(id: string) { return this.env.TABLE.get(this.env.TABLE.idFromName(id)); }

  async create(id: string, s: CupSet, host: { uid: string; name: string; avatar?: string | null }): Promise<string> {
    const key = rid(24), pid = rid(8), now = Date.now(); this.sql.exec("insert into grants(key,pid,uid) values(?,?,?)", key, pid, host.uid); this.kv.put<Meta>("m", { ...s, id, host: pid, hostUid: host.uid, hostName: host.name, created: now, started: 0, expires: (s.at ?? now) + 30 * DAY, phase: "join" });
    this.kv.put<Man[]>("men", [{ pid, key, name: host.name, uid: host.uid, avatar: host.avatar }]); await this.list(); await this.plan(); return key;
  }
  info() { const m = this.meta(); return m ? { ok: true as const, game: m.game, by: m.hostName, at: m.at, phase: m.phase, cup: m.name } : { ok: false as const, error: "not_found", status: 404 }; }
  async close() { const m = this.meta(); if (!m) return; for (const d of this.duels()) if (d.state === "play" && d.table) await this.tables(d.table).close(); for (const ws of this.ctx.getWebSockets()) { ws.serializeAttachment(null); send(ws, { t: "ended", why: "gone" }); try { ws.close(4000, "gone"); } catch { /* closed */ } } await this.ctx.storage.deleteAll(); await arcadeOf(this.env).cupDrop(m.id); }
  private async list() { const m = this.meta()!, men = this.men(); await arcadeOf(this.env).cupPut({ id: m.id, name: m.name, game: m.game, host: m.hostUid, by: m.hostName, open: m.open, phase: m.phase, size: m.size, at: m.at, people: men.map((x) => ({ uid: x.uid, name: x.name })) }); }
  /** An account was deleted: the name goes, the results stay. */
  async forget(uid: string) { const m = this.meta(); if (!m) return; if (m.hostUid === uid) return this.close(); this.kv.put("men", this.men().map((x) => (x.uid === uid ? { pid: x.pid, key: x.key, name: "Deleted account", out: true } : x))); this.sql.exec("delete from grants where uid=?", uid); this.kv.put("chat", (this.kv.get<Line[]>("chat") ?? []).filter((l) => this.men().some((x) => x.pid === l.id) ? this.men().find((x) => x.pid === l.id)!.name !== "Deleted account" : true)); await this.list(); await this.advance(); }

  override async fetch(): Promise<Response> { if (this.ctx.getWebSockets().length >= MAX_IN) return new Response(null, { status: 503 }); const x = new WebSocketPair(); this.ctx.acceptWebSocket(x[1]); return new Response(null, { status: 101, webSocket: x[0] }); }
  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > 10_000) return ws.close(1009, "too big"); let b: any; try { b = JSON.parse(raw); } catch { return; } if (!b || typeof b !== "object") return;
    try { const h = hereOf(ws); if (!h) { if (b.t === "hello") await this.hello(ws, b); return; } await this.act(ws, h, b); if (b.k) send(ws, { t: "r", k: b.k }); } catch (e: any) { const code = e?.code ?? "failed"; send(ws, { t: "r", k: b.k, error: code }); if (code === "failed") console.error(e); }
  }
  private async hello(ws: WebSocket, b: any) {
    if (!this.meta()) { send(ws, { t: "ended", why: "gone" }); return ws.close(4000, "gone"); } const who = typeof b.token === "string" && b.token ? await gamerByToken(b.token, this.env) : null, m = this.meta(); if (hereOf(ws) || !m) return;
    // Somebody who may not know the others is a guest here, like anyone without an account.
    const uids = [m.hostUid, ...this.men().map((x) => x.uid)].filter((u): u is string => !!u), known = !!who && uids.every((u) => u === who.id || who.sees.includes(u));
    const g = (typeof b.key === "string" ? this.sql.exec<{ pid: string; uid: string | null }>("select pid,uid from grants where key=?", b.key).toArray()[0] : undefined) ?? (known ? this.sql.exec<{ pid: string; uid: string | null }>("select pid,uid from grants where uid=?", who!.id).toArray()[0] : undefined);
    const old = g && (!g.uid || (known && g.uid === who!.id)) ? g : undefined, pid = old?.pid ?? rid(8), key = (old && this.sql.exec<{ key: string }>("select key from grants where pid=?", pid).toArray()[0]?.key) || rid(24), name = (known ? who!.name : String(b.name ?? "")).replace(/\s+/g, " ").trim().slice(0, 40) || "Guest";
    this.sql.exec("insert or ignore into grants(key,pid,uid) values(?,?,?)", key, pid, known ? who!.id : null); ws.serializeAttachment({ pid, name, uid: known ? who!.id : undefined, avatar: known ? who!.avatar ?? null : null } satisfies Here);
    send(ws, { t: "in", me: pid, key, chat: this.kv.get<Line[]>("chat") ?? [] }); this.tell();
  }
  override async webSocketClose(ws: WebSocket) { ws.serializeAttachment(null); if (this.meta()) this.tell(); } override async webSocketError(ws: WebSocket) { ws.serializeAttachment(null); if (this.meta()) this.tell(); }
  private tell() {
    const m = this.meta()!, men = this.men(), l = this.here(), on = new Set(l.map((x) => x.h.pid)), { hostUid: _, ...pub } = m, names = [...new Map(l.filter((x) => !men.some((y) => y.pid === x.h.pid)).map((x) => [x.h.pid, x.h.name])).values()];
    const all = { t: "s", ...pub, rounds: m.phase === "join" ? 0 : roundsOf(m.kind, men.length), now: Date.now(), people: men.map((x) => ({ id: x.pid, name: x.name, uid: x.uid ?? null, avatar: x.avatar ?? null, member: !!x.uid, on: on.has(x.pid), out: !!x.out })), duels: this.duels(), watchers: names };
    for (const x of l) { const i = men.findIndex((y) => y.pid === x.h.pid); send(x.ws, { ...all, seat: i < 0 ? null : i }); }
  }

  private async act(ws: WebSocket, h: Here, b: any) {
    const m = this.meta()!, men = this.men(), i = men.findIndex((x) => x.pid === h.pid), host = h.pid === m.host, need = (x: boolean, code = "not_allowed") => { if (!x) throw { code }; }; void ws;
    switch (b.t) {
      case "join": { need(m.phase === "join" && i < 0); need(men.length < m.size, "cup_full"); const key = this.sql.exec<{ key: string }>("select key from grants where pid=?", h.pid).toArray()[0].key; this.kv.put("men", [...men, { pid: h.pid, key, name: h.name, uid: h.uid, avatar: h.avatar }]); this.tell(); return this.list(); }
      case "leave": need(i >= 0 && m.phase !== "over"); if (m.phase === "join") { this.kv.put("men", men.filter((_, k) => k !== i)); this.tell(); return this.list(); } this.kv.put("men", men.map((x, k) => (k === i ? { ...x, out: true } : x))); for (const [k, d] of this.duels().entries()) if (d.state === "play" && (d.a === i || d.b === i)) { if (d.table) await this.tables(d.table).close(); if (this.duels()[k].state === "play") this.done(k, d.a === i ? 1 : 0, "left"); } this.tell(); return this.advance();
      case "set": need(host && m.phase === "join"); { const s = wishCup(b, m); need(men.length <= s.size, "too_many_people"); this.kv.put("m", { ...m, ...s, expires: (s.at ?? Date.now()) + 30 * DAY }); this.kv.delete("told"); this.tell(); await this.list(); return this.plan(); }
      case "start": need(host && m.phase === "join"); need(men.length > 1, "need_people"); return this.begin();
      case "kick": { need(host && m.phase === "join" && b.id !== h.pid); this.kv.put("men", men.filter((x) => x.pid !== b.id)); this.sql.exec("delete from grants where pid=?", b.id); for (const x of this.here()) if (x.h.pid === b.id) { x.ws.serializeAttachment(null); send(x.ws, { t: "ended", why: "removed" }); try { x.ws.close(4000, "removed"); } catch { /* closed */ } } this.tell(); return this.list(); }
      case "settle": { const d = this.duels()[b.i]; need(host && m.phase === "play" && d?.state === "play" && (b.w === 0 || b.w === 1)); if (d.table) await this.tables(d.table).close(); if (this.duels()[b.i].state === "play") this.done(b.i, b.w, "host"); this.tell(); return this.advance(); }
      case "chat": { const text = String(b.text ?? "").trim().slice(0, 300); if (!text) return; const l: Line = { id: h.pid, name: h.name, text, at: Date.now() }; this.kv.put("chat", [...(this.kv.get<Line[]>("chat") ?? []), l].slice(-120)); for (const x of this.here()) send(x.ws, { t: "chat", ...l }); return; }
      case "close": need(host); return this.close();
    }
  }

  // ------------------------------------------------------------ the course
  private async begin() { const m = this.meta()!, men = this.men(), now = Date.now(); this.kv.put<Meta>("m", { ...m, phase: "play", at: null, started: now, expires: now + Math.max(30, (roundsOf(m.kind, men.length) * m.every) / DAY + 14) * DAY }); this.kv.put("duels", draw(m.kind, men.length, rnd)); this.tell(); await this.list(); return this.advance(); }
  private done(i: number, win: 0 | 1 | null, why: string) { this.kv.put("duels", settle(this.duels(), i, win, why)); }
  /** Starts whatever can start now. */
  private async advance(): Promise<void> {
    for (let guard = 0; guard < 400; guard++) {
      const m = this.meta(); if (!m || m.phase !== "play") return; const men = this.men(), l = this.duels(), s = step(m.kind, men.length, l), due = (r: number) => !m.every || Date.now() >= m.started + r * m.every - 500;
      if (s.over) return this.finish(); if (s.more) { const r = Math.max(...l.map((d) => d.r)) + 1; if (!due(r)) break; this.kv.put("duels", [...l, ...pair(men.length, l, r, rnd)]); continue; }
      const i = s.start.find((k) => due(l[k].r)); if (i === undefined) break; const d = l[i], a = men[d.a!], z = men[d.b!]; if (a.out || z.out) { this.done(i, a.out ? (z.out ? (rnd() < 0.5 ? 0 : 1) : 1) : 0, "left"); continue; }
      const id = newTable(); this.kv.put("duels", l.map((x, k) => (k === i ? { ...x, state: "play" as const, table: id, at: Date.now() } : x))); await this.tables(id).forCup(id, { game: m.game, opts: m.opts, seats: 2, clock: m.clock, open: false, watch: true, at: null }, { id: m.id, i, name: m.name, ko: m.kind === "ko" }, { uid: m.hostUid, name: m.hostName }, [a, z].map((x) => ({ pid: x.pid, key: x.key, name: x.name, uid: x.uid, avatar: x.avatar })));
    }
    this.tell(); await this.plan();
  }
  /** A table says how its duel ended. */
  async result(i: number, tableId: string, win: 0 | 1 | null, why: string) { const d = this.duels()[i]; if (!this.meta() || d?.state !== "play" || d.table !== tableId) return; this.done(i, win, why); await this.advance(); this.tell(); }
  private async finish() {
    const m = this.meta()!, men = this.men(), t = standings(m.kind, men.length, this.duels()), real = this.duels().filter((d) => !d.free).length; this.kv.put<Meta>("m", { ...m, phase: "over", expires: Date.now() + 60 * DAY }); this.tell(); await this.list();
    await arcadeOf(this.env).cupDone({ game: m.game, at: m.started, mins: Math.round((Date.now() - m.started) / MIN), moves: real, why: "cup", cup: m.name, people: t.map((x) => ({ uid: men[x.i].uid, name: men[x.i].name, res: x.place === 1 ? ("win" as const) : ("loss" as const) })) }, t.map((x) => x.place)); return this.plan();
  }

  // ---------------------------------------------------------------- time
  private async plan() {
    const m = this.meta(); if (!m) return; const at = [m.expires], now = Date.now(); if (m.phase === "join" && m.at) { at.push(m.at); if (!this.kv.get("told")) at.push(m.at - 10 * MIN); } if (m.phase === "play" && m.every) at.push(m.started + (Math.floor((now - m.started + 1000) / m.every) + 1) * m.every); await this.ctx.storage.setAlarm(Math.max(now + 200, Math.min(...at)));
  }
  override async alarm() {
    const m = this.meta(); if (!m) return; const now = Date.now(); if (now >= m.expires) return this.close(); if (m.phase === "join" && m.at) { if (!this.kv.get("told") && now >= m.at - 10 * MIN - 500) { this.kv.put("told", 1); await callOut(m.id, this.env); } if (now >= m.at - 300) { if (this.men().length > 1) return this.begin(); this.kv.put<Meta>("m", { ...m, at: null }); this.tell(); await this.list(); } return this.plan(); }
    // The time for a round is over: what was not played is decided now.
    if (m.phase === "play" && m.every) { const r = Math.floor((now - m.started + 1000) / m.every); for (const [i, d] of this.duels().entries()) if (d.state === "play" && d.r < r && d.table) { const w = await this.tables(d.table).judge(); await this.tables(d.table).close(); if (this.duels()[i].state === "play") this.done(i, w ?? (rnd() < 0.5 ? 0 : 1), w === null ? "lot" : "late"); } await this.advance(); } return this.plan();
  }
}
