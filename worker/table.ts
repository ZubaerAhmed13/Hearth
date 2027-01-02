// One Table per game: who sits, who watches, whose turn it is. The server holds the truth and checks every move.
import { DurableObject } from "cloudflare:workers";
import { type Env, gamerByToken, vaultOf } from "./index";
import { arcadeOf } from "./arcade";
import { cupOf } from "./cup";
import { GAMES, type Level, type Over } from "../src/games";

const MAX_IN = 40, DAY = 86_400_000, MIN = 60_000;
export type CupTag = { id: string; i: number; name: string; /** a draw has to be played again */ ko: boolean };
export type Setup = { game: string; opts: Record<string, number>; seats: number; /** seconds for one move, 0 is no limit */ clock: number; open: boolean; watch: boolean; at: number | null };
type Meta = Setup & { id: string; host: string; hostUid: string | null; hostName: string; created: number; expires: number; voice?: string; round: number; /** a duel of a tournament */ cup?: CupTag };
type Chair = { pid: string; name: string; uid?: string; avatar?: string | null; bot?: Level; /** the computer plays for somebody who left */ stand?: boolean; missed: number; again?: boolean; draw?: boolean; gone?: number | null; /** was here at least once */ came?: boolean };
type Play = { phase: "lobby" | "play" | "over"; chairs: (Chair | null)[]; s: any; n: number; from: number; n0?: number; until: number | null; /** a result is shown until then */ rest?: number | null; /** the same player goes on */ more?: boolean; over: (Over & { prize?: Record<number, { pts: number; elo: number; badges: string[] }> }) | null };
type Line = { id: string; name: string; text: string; at: number; /** said by somebody who only watches */ w?: boolean };
type Here = { pid: string; name: string; uid?: string; avatar?: string | null };

const rid = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
export const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const hereOf = (ws: WebSocket) => ws.deserializeAttachment() as Here | null, send = (ws: WebSocket, m: unknown) => { try { ws.send(JSON.stringify(m)); } catch { /* gone */ } };
const FACES = ["👍", "😂", "😮", "😢", "😡", "🎉", "🤔", "👏"];

/** Cleans up what somebody chose for a table. */
export function setup(b: any, old?: Setup): Setup {
  const game = typeof b.game === "string" && Object.hasOwn(GAMES, b.game) ? b.game : old?.game; if (!game) throw { code: "bad_request" }; const g = GAMES[game], fresh = game !== old?.game, opts: Record<string, number> = {};
  for (const o of g.opts ?? []) { const v = b.opts?.[o.key] ?? (fresh ? undefined : old?.opts[o.key]); opts[o.key] = o.values.some(([x]) => x === v) ? v : o.values[0][0]; }
  const seats = Math.round(Number(b.seats ?? (fresh ? g.max : old!.seats))), at = b.at === undefined ? old?.at ?? null : Number(b.at) || null;
  return { game, opts, seats: Math.max(g.min, Math.min(g.max, seats || g.max)), clock: [0, 15, 30, 60, 120, 300, 86_400].includes(b.clock) ? b.clock : old?.clock ?? 0, open: b.open === undefined ? old?.open ?? false : !!b.open, watch: b.watch === undefined ? old?.watch ?? true : !!b.watch, at: at && at > Date.now() - MIN && at < Date.now() + 90 * DAY ? at : null };
}

export class Table extends DurableObject<Env> {
  sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) { super(ctx, env); this.sql.exec("create table if not exists grants(key text primary key, pid text not null, uid text)"); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); }
  private get kv() { return this.ctx.storage.kv; }
  private meta() { return this.kv.get<Meta>("m"); }
  private now_?: Play; private get p(): Play { return (this.now_ ??= this.kv.get<Play>("p")!); } private set p(x: Play) { this.now_ = x; this.kv.put("p", x); }
  private people() { return this.ctx.getWebSockets().map((ws) => ({ ws, h: hereOf(ws)! })).filter((x) => x.h); }
  private seat(pid: string) { return this.p.chairs.findIndex((c) => c?.pid === pid); }
  private game() { return GAMES[this.meta()!.game]; }

  async create(id: string, s: Setup, host: { uid?: string; name: string; avatar?: string | null }): Promise<string> {
    const key = rid(24), pid = rid(8), now = Date.now(); this.sql.exec("insert into grants(key,pid,uid) values(?,?,?)", key, pid, host.uid ?? null);
    this.kv.put<Meta>("m", { ...s, id, host: pid, hostUid: host.uid ?? null, hostName: host.name, created: now, expires: (s.at ?? now) + DAY, round: 0 });
    this.p = { phase: "lobby", chairs: Array.from({ length: s.seats }, (_, i) => (i ? null : { pid, name: host.name, uid: host.uid, avatar: host.avatar, missed: 0, gone: now })), s: null, n: 0, from: 0, until: null, over: null };
    await this.list(); await this.plan(); return key;
  }
  /** A table for two people of a tournament. It starts as soon as both are there. */
  async forCup(id: string, s: Setup, cup: CupTag, host: { uid: string | null; name: string }, two: { pid: string; key: string; name: string; uid?: string; avatar?: string | null }[]) {
    const now = Date.now(); for (const x of two) this.sql.exec("insert into grants(key,pid,uid) values(?,?,?)", x.key, x.pid, x.uid ?? null); this.kv.put<Meta>("m", { ...s, id, host: "", hostUid: host.uid, hostName: host.name, created: now, expires: now + 14 * DAY, round: 0, cup }); this.kv.put("two", two.map((x) => x.pid));
    this.p = { phase: "lobby", chairs: two.map((x) => ({ pid: x.pid, name: x.name, uid: x.uid, avatar: x.avatar, missed: 0, gone: now })), s: null, n: 0, from: 0, until: null, over: null }; await this.list(); await this.plan();
  }
  /** Time is up for this duel: who came, or whose turn it was not, goes on. Null when nobody can be preferred. */
  judge(): 0 | 1 | null { const m = this.meta(), p = this.p; if (!m) return null; const two = this.kv.get<string[]>("two")!, side = (c: Chair | null) => two.indexOf(c?.pid ?? "") as 0 | 1, came = p.chairs.filter((c) => c?.came); if (p.phase === "play") { const t = this.game().turn(p.s); if (t.length === 1) return side(p.chairs[1 - t[0]]); } return came.length === 1 ? side(came[0]) : null; }
  private async tellCup(win: number[], why: string) {
    const m = this.meta()!; if (!m.cup) return; const two = this.kv.get<string[]>("two")!; let w = win.length === 1 ? (two.indexOf(this.p.chairs[win[0]]!.pid) as 0 | 1) : null;
    if (w === null && m.cup.ko) { if (m.round < 3) { this.kv.put("redo", Date.now() + 9000 + (this.game().lasts?.(this.p.s) ?? 0)); this.tell(); return this.plan(); } w = rnd() < 0.5 ? 0 : 1; why = "lot"; this.p = { ...this.p, over: { ...this.p.over!, win: [this.p.chairs.findIndex((c) => c?.pid === two[w!])], why } }; this.tell(); }
    await cupOf(this.env, m.cup.id).result(m.cup.i, m.id, w, why);
  }
  info() { const m = this.meta(); return m ? { ok: true as const, game: m.game, by: m.hostName, at: m.at, phase: this.p.phase } : { ok: false as const, error: "not_found", status: 404 }; }
  async close() { if (!this.meta()) return; const id = this.meta()!.id; for (const ws of this.ctx.getWebSockets()) { ws.serializeAttachment(null); send(ws, { t: "ended", why: "gone" }); try { ws.close(4000, "gone"); } catch { /* closed */ } } await this.ctx.storage.deleteAll(); this.now_ = undefined; await arcadeOf(this.env).drop(id); }
  private async list() { const m = this.meta()!, p = this.p; await arcadeOf(this.env).put({ id: m.id, game: m.game, host: m.hostUid, name: m.hostName, open: m.open, phase: p.phase, seats: p.chairs.length, people: p.chairs.filter((c): c is Chair => !!c && (!c.bot || !!c.stand)).map((c) => ({ uid: c.uid, name: c.name })), at: m.at, turn: p.phase === "play" ? this.game().turn(p.s).map((i) => p.chairs[i]?.uid).filter((u): u is string => !!u) : m.cup && p.phase === "lobby" ? p.chairs.map((c) => c?.uid).filter((u): u is string => !!u) : [] }); }

  override async fetch(): Promise<Response> { if (this.ctx.getWebSockets().length >= MAX_IN) return new Response(null, { status: 503 }); const x = new WebSocketPair(); this.ctx.acceptWebSocket(x[1]); return new Response(null, { status: 101, webSocket: x[0] }); }
  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > 20_000) return ws.close(1009, "too big"); let b: any; try { b = JSON.parse(raw); } catch { return; } if (!b || typeof b !== "object") return;
    try { const h = hereOf(ws); if (!h) { if (b.t === "hello") await this.hello(ws, b); return; } await this.act(ws, h, b); if (b.k) send(ws, { t: "r", k: b.k }); } catch (e: any) { const code = e?.code ?? (e instanceof Error && /^[a-z_]{3,20}$/.test(e.message) ? e.message : "failed"); send(ws, { t: "r", k: b.k, error: code }); if (code === "failed") console.error(e); else if (b.t === "move") this.show(ws); }
  }
  private async hello(ws: WebSocket, b: any) {
    const m = this.meta(); if (!m) { send(ws, { t: "ended", why: "gone" }); return ws.close(4000, "gone"); }
    const who = typeof b.token === "string" && b.token ? await gamerByToken(b.token, this.env) : null; if (hereOf(ws) || !this.meta()) return;
    // Somebody who may not know the people at this table is a guest here, like anyone without an account.
    const uids = [m.hostUid, ...this.p.chairs.map((c) => c?.uid)].filter((u): u is string => !!u), known = !!who && uids.every((u) => u === who.id || who.sees.includes(u));
    const g = (typeof b.key === "string" ? this.sql.exec<{ pid: string; uid: string | null }>("select pid,uid from grants where key=?", b.key).toArray()[0] : undefined) ?? (known ? this.sql.exec<{ pid: string; uid: string | null }>("select pid,uid from grants where uid=?", who!.id).toArray()[0] : undefined);
    const old = g && (!g.uid || (known && g.uid === who!.id)) ? g : undefined, pid = old?.pid ?? rid(8), key = old && typeof b.key === "string" && this.sql.exec("select 1 from grants where key=? and pid=?", b.key, pid).toArray().length ? b.key : rid(24);
    const name = (known ? who!.name : String(b.name ?? "")).replace(/\s+/g, " ").trim().slice(0, 40) || (pid === m.host ? m.hostName : "Guest"); this.sql.exec("insert or ignore into grants(key,pid,uid) values(?,?,?)", key, pid, known ? who!.id : null);
    const at = this.seat(pid); if (at < 0 && !m.watch && this.p.phase === "play") { send(ws, { t: "ended", why: "private" }); return ws.close(4003, "private"); }
    const h: Here = { pid, name, uid: known ? who!.id : undefined, avatar: known ? who!.avatar ?? null : null }; ws.serializeAttachment(h);
    if (at >= 0) { const c = this.p.chairs[at]!, back = c.stand ? { bot: undefined, stand: undefined } : {}; this.chair(at, { ...c, ...back, gone: null, came: true, missed: 0, name, ...(known ? { avatar: h.avatar } : {}) }); }
    send(ws, { t: "in", me: pid, key, faces: FACES, chat: this.talk(at >= 0) }); const on = new Set(this.people().map((x) => x.h.pid)); if (m.cup && this.p.phase === "lobby" && this.p.chairs.every((c) => c && on.has(c.pid))) return this.begin(this.p.chairs, false); this.tell(); await this.plan();
  }
  private chair(i: number, c: Chair | null) { const chairs = this.p.chairs.slice(); chairs[i] = c; this.p = { ...this.p, chairs }; }
  override async webSocketClose(ws: WebSocket) { await this.left(ws); } override async webSocketError(ws: WebSocket) { await this.left(ws); }
  private async left(ws: WebSocket) {
    const h = hereOf(ws); ws.serializeAttachment(null); if (!h || !this.meta()) return; if (this.people().some((x) => x.h.pid === h.pid)) return; const i = this.seat(h.pid);
    if (i >= 0) this.chair(i, { ...this.p.chairs[i]!, gone: Date.now() }); this.tell(); await this.plan();
  }

  // ------------------------------------------------------- what people see
  private talk(player: boolean) { return (this.kv.get<Line[]>("chat") ?? []).filter((l) => !l.w || !player || this.p.phase !== "play"); }
  private show(ws: WebSocket) {
    const h = hereOf(ws); if (!h) return; const m = this.meta()!, p = this.p, i = this.seat(h.pid), g = this.game(), ps = this.people(), on = new Set(ps.map((x) => x.h.pid));
    const watchers = [...new Map(ps.filter((x) => this.seat(x.h.pid) < 0).map((x) => [x.h.pid, x.h.name])).entries()].map(([id, name]) => ({ id, name }));
    send(ws, { t: "s", n: p.n, game: m.game, opts: m.opts, clock: m.clock, open: m.open, watch: m.watch, at: m.at, host: m.host, phase: p.phase, seat: i < 0 ? null : i, left: p.until ? p.until - Date.now() : null, voice: !!m.voice, round: m.round, from: p.from, cup: m.cup ? { id: m.cup.id, name: m.cup.name } : null, redo: this.kv.get<number>("redo") ? this.kv.get<number>("redo")! - Date.now() : null, waited: m.cup && p.phase === "lobby" ? Date.now() - m.created : 0,
      chairs: p.chairs.map((c) => c && { id: c.pid, name: c.name, member: !!c.uid, uid: c.uid ?? null, avatar: c.avatar ?? null, bot: c.bot ?? 0, stand: !!c.stand, on: !!c.bot || on.has(c.pid), gone: c.gone ? Date.now() - c.gone : 0, again: !!c.again, draw: !!c.draw }), watchers,
      s: p.s ? (g.view && !p.over ? g.view(p.s, i < 0 ? null : i) : p.s) : null, turn: p.phase === "play" ? g.turn(p.s) : [], over: p.over && { win: p.over.win, why: p.over.why, prize: i >= 0 ? p.over.prize?.[i] ?? null : null } });
  }
  private tell() { for (const x of this.people()) this.show(x.ws); }

  // ------------------------------------------------------------- the game
  private async begin(chairs: (Chair | null)[], turned: boolean) {
    const m = this.meta()!, g = this.game(); let l = chairs.filter((c): c is Chair => !!c).map((c) => ({ ...c, again: false, draw: false, missed: 0 })); if (l.length < g.min) throw { code: "need_people" };
    if (turned) l = [...l.slice(1), l[0]]; // everybody gets to start
    const now = Date.now(); this.kv.put("m", { ...m, at: null, round: m.round + 1, seats: l.length, expires: now + 14 * DAY }); this.p = { phase: "play", chairs: l, s: g.start(l.length, m.opts, rnd), n: this.p.n + 1, n0: this.p.n + 1, from: now, until: null, over: null }; this.ticking(); this.tell(); await this.list(); await this.plan();
  }
  private ticking() { const m = this.meta()!, on = this.p.phase === "play", wait = (on && this.game().pause?.(this.p.s)) || 0; this.p = { ...this.p, rest: wait ? Date.now() + wait : null, until: m.clock && on && !wait ? Date.now() + m.clock * 1000 + (this.game().lasts?.(this.p.s) ?? 0) : null }; }
  private async moved(s: any) { const g = this.game(), was = g.turn(this.p.s).join(), o = g.over(s); this.p = { ...this.p, more: g.turn(s).join() === was, s, n: this.p.n + 1, chairs: this.p.chairs.map((c) => (c?.draw ? { ...c, draw: false } : c)) }; if (o) return this.finish(o); this.ticking(); this.tell(); if (g.turn(s).join() !== was) await this.list(); await this.plan(); }
  private async finish(o: Over) {
    const m = this.meta()!, p = this.p, now = Date.now(), people = p.chairs.map((c, i) => ({ uid: c!.uid, name: c!.name, ...(c!.bot && !c!.stand ? { bot: c!.bot } : {}), res: (o.win.includes(i) ? (o.win.length > 1 && o.win.length === p.chairs.length ? "draw" : "win") : o.win.length ? "loss" : "draw") as "win" | "draw" | "loss" }));
    this.p = { ...p, phase: "over", over: o, until: null }; this.tell(); let got: Awaited<ReturnType<ReturnType<typeof arcadeOf>["done"]>> = {}; try { got = await arcadeOf(this.env).done({ game: m.game, at: p.from, mins: Math.round((now - p.from) / MIN), moves: p.n - (p.n0 ?? 0), why: o.why, people, ...(m.cup ? { cup: m.cup.name } : {}) }); } catch (e) { console.error("result", e); }
    this.kv.put("m", { ...this.meta()!, expires: now + DAY }); this.p = { ...this.p, over: { ...o, prize: Object.fromEntries(p.chairs.flatMap((c, i) => (c?.uid && got[c.uid] ? [[i, got[c.uid]]] : []))) } }; this.tell(); await this.list(); await this.plan(); if (m.cup) await this.tellCup(o.win, o.why);
  }
  /** A player is gone for good: the other one wins, or the game goes on without them. */
  private async out(i: number, why: string) { const g = this.game(), p = this.p; if (p.chairs.length === 2 || !g.quit) return this.finish({ win: p.chairs.flatMap((_, k) => (k === i ? [] : [k])), why }); const s = g.quit(p.s, i); this.chair(i, { ...p.chairs[i]!, missed: 99 }); return this.moved(s); }

  private async act(ws: WebSocket, h: Here, b: any) {
    const m = this.meta()!, p = this.p, i = this.seat(h.pid), host = h.pid === m.host, need = (x: boolean, code = "not_allowed") => { if (!x) throw { code }; }, g = this.game();
    switch (b.t) {
      case "move": need(p.phase === "play" && i >= 0 && g.turn(p.s).includes(i)); need(b.n === p.n, "stale"); if (p.chairs[i]!.missed) this.chair(i, { ...p.chairs[i]!, missed: 0 }); return this.moved(g.play(p.s, i, b.m, rnd));
      case "sit": {
        need(p.phase === "lobby" && Number.isInteger(b.i) && b.i >= 0 && b.i < p.chairs.length && !p.chairs[b.i]); if (i >= 0) { const c = p.chairs[i]; this.chair(i, null); this.chair(b.i, c); } else this.chair(b.i, { pid: h.pid, name: h.name, uid: h.uid, avatar: h.avatar, missed: 0, gone: null }); this.tell(); return this.list();
      }
      case "stand": need(p.phase !== "play" && i >= 0 && !m.cup); this.chair(i, null); if (p.phase === "over") { this.p = { ...this.p, phase: "lobby", s: null, over: null }; } this.tell(); return this.list();
      case "bot": need(host && p.phase === "lobby" && g.max > 2 && Number.isInteger(b.i) && b.i >= 0 && b.i < p.chairs.length && (!p.chairs[b.i] || !!p.chairs[b.i]!.bot)); this.chair(b.i, b.level ? { pid: rid(4), name: p.chairs[b.i]?.name ?? ["Pip", "Juno", "Atlas", "Mika", "Nova"].find((x) => !p.chairs.some((c) => c?.name === x)) ?? "Pip", bot: Math.max(1, Math.min(3, b.level | 0)) as Level, missed: 0 } : null); return this.tell();
      case "set": {
        need(host && p.phase !== "play"); const s = setup(b, m), nobody = p.chairs.filter((c): c is Chair => !!c && !(c.bot && GAMES[s.game].max < 3)); need(nobody.length <= GAMES[s.game].max || nobody.some((c) => c.bot), "too_many_people");
        const keep = nobody.sort((x, y) => +!!x.bot - +!!y.bot).slice(0, GAMES[s.game].max), seats = Math.max(s.seats, keep.length); this.kv.put("m", { ...m, ...s, seats, expires: (s.at ?? Date.now()) + DAY }); this.p = { ...p, phase: "lobby", s: null, over: null, chairs: Array.from({ length: seats }, (_, k) => keep[k] ?? null) }; this.tell(); await this.list(); return this.plan();
      }
      case "start": need(host && p.phase === "lobby"); return this.begin(p.chairs, false);
      case "again": {
        need(p.phase === "over" && i >= 0 && !m.cup); this.chair(i, { ...p.chairs[i]!, again: true }); const c = this.p.chairs, on = new Set(this.people().map((x) => x.h.pid)); if (c.every((x) => !!x && (x.again || (!!x.bot && !x.stand)))) return this.begin(c.filter((x) => on.has(x!.pid) || x!.bot), true); return this.tell();
      }
      case "resign": need(p.phase === "play" && i >= 0 && p.chairs[i]!.missed < 99); return this.out(i, "resign");
      case "draw": {
        need(p.phase === "play" && i >= 0 && p.chairs.length === 2); if (b.on === false) { this.p = { ...p, chairs: p.chairs.map((c) => c && { ...c, draw: false }) }; return this.tell(); } if (p.chairs[1 - i]!.draw) return this.finish({ win: [], why: "agreed" }); this.chair(i, { ...p.chairs[i]!, draw: true }); return this.tell();
      }
      case "claim": { // somebody has been away for more than a minute
        const c = p.chairs[b.i]; if (m.cup && p.phase === "lobby") { need(i >= 0 && b.i !== i && !!c?.gone && Date.now() - m.created > 3 * MIN); this.p = { ...p, phase: "over", over: { win: [i], why: "late" } }; this.tell(); await this.list(); await this.plan(); return this.tellCup([i], "late"); } need(p.phase === "play" && i >= 0 && !!c && c.missed < 99 && !c.bot && !!c.gone && Date.now() - c.gone > MIN); if (p.chairs.length === 2) return this.out(b.i, "left"); this.chair(b.i, { ...c!, bot: 2, stand: true }); this.tell(); return this.plan();
      }
      case "chat": { const text = String(b.text ?? "").trim().slice(0, 300); if (!text) return; const l: Line = { id: h.pid, name: h.name, text, at: Date.now(), ...(i < 0 ? { w: true } : {}) }; this.kv.put("chat", [...(this.kv.get<Line[]>("chat") ?? []), l].slice(-80)); for (const x of this.people()) if (!l.w || p.phase !== "play" || this.seat(x.h.pid) < 0) send(x.ws, { t: "chat", ...l }); return; }
      case "face": if (FACES.includes(b.e)) for (const x of this.people()) if (i >= 0 || p.phase !== "play" || this.seat(x.h.pid) < 0) send(x.ws, { t: "face", id: h.pid, name: h.name, e: b.e }); return;
      case "voice": { // the players can talk; the sound runs in a room of its own
        need(i >= 0); const v = vaultOf(this.env); let id = m.voice; if (!id || !(await v.meetInfo(id)).ok) { const r = await v.meetNew({ id: m.hostUid ?? "game", name: m.hostName, owner: false }, "Game", true, { access: "open" }); if (!r.ok) throw { code: r.error }; id = r.id; this.kv.put("m", { ...this.meta()!, voice: id }); } send(ws, { t: "voice", id }); return this.tell();
      }
      case "kick": { need(host && b.id !== h.pid); const at = this.seat(b.id); need(at < 0 || p.phase !== "play"); if (at >= 0) this.chair(at, null); this.sql.exec("delete from grants where pid=?", b.id); for (const x of this.people()) if (x.h.pid === b.id) { x.ws.serializeAttachment(null); send(x.ws, { t: "ended", why: "removed" }); try { x.ws.close(4000, "removed"); } catch { /* closed */ } } this.tell(); return this.list(); }
      case "close": need(host && p.phase !== "play"); return this.close();
    }
  }

  // ---------------------------------------------------------------- time
  private async plan() {
    const m = this.meta(); if (!m) return; const now = Date.now(), p = this.p, at = [m.expires]; if (p.until) at.push(p.until + 400); if (m.at && !this.kv.get("told")) at.push(m.at - 10 * MIN); const redo = this.kv.get<number>("redo"); if (redo) at.push(redo);
    if (p.phase === "play" && p.rest) at.push(p.rest); else if (p.phase === "play" && this.game().turn(p.s).some((i) => p.chairs[i]?.bot)) at.push(now + (p.more ? 1300 : 2500) + (this.game().lasts?.(p.s) ?? 0)); await this.ctx.storage.setAlarm(Math.max(now + 100, Math.min(...at)));
  }
  override async alarm() {
    const m = this.meta(); if (!m) return; const now = Date.now(); if (now >= m.expires) return this.close();
    if (m.at && !this.kv.get("told") && now >= m.at - 10 * MIN - 500) { this.kv.put("told", 1); await callOut(m.id, this.env); }
    const redo = this.kv.get<number>("redo"); if (redo && now >= redo - 100) { this.kv.delete("redo"); return this.begin(this.p.chairs, true); }
    const p = this.p, g = this.game(); if (p.phase !== "play") return this.plan(); const turn = g.turn(p.s), i = turn.find((x) => p.chairs[x]?.bot);
    if (p.rest) { if (now < p.rest - 50) return this.plan(); const k = turn[0]; return this.moved(g.play(p.s, k, g.list(p.s, k)[0], rnd)); }
    if (i !== undefined) return this.moved(g.play(p.s, i, g.bot(g.view ? g.view(p.s, i) : p.s, i, p.chairs[i]!.bot!, rnd), rnd));
    if (p.until && now >= p.until) { const k = turn[0], c = p.chairs[k]!; if (p.chairs.length === 2) return this.out(k, "time"); this.chair(k, { ...c, missed: c.missed + 1, ...(c.missed >= 2 ? { bot: 2 as Level, stand: true, missed: 0 } : {}) }); return this.moved(g.play(p.s, k, g.bot(g.view ? g.view(p.s, k) : p.s, k, 2, rnd), rnd)); }
    return this.plan();
  }
}
/** Has invitations and reminders for a game sent, if any are due. */
export const callOut = (id: string, env: Env) => fetch(`${env.SUPABASE_URL}/functions/v1/gate`, { method: "POST", headers: { apikey: env.SUPABASE_KEY, "content-type": "application/json" }, body: JSON.stringify({ a: "game", id }) }).then((r) => { if (!r.ok) console.error("game call", r.status); }).catch((e) => console.error("game call", e));
