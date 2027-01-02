// What the screen talks to: a table on the server, or the computer on this device. Both look the same from outside.
import { GAMES, type Level, type Over } from "./index";
import { filesApi } from "../lib/api";
/** How long the computer seems to think, and how long it takes for another step in the same turn. */
export const THINK = 2500, MORE = 1300;
export type Chair = { id: string; name: string; member: boolean; uid: string | null; avatar: string | null; bot: number; stand: boolean; on: boolean; gone: number; again: boolean; draw: boolean };
export type Line = { id: string; name: string; text: string; at: number; w?: boolean };
export type TView = {
  step: "joining" | "in" | "ended"; why: string; online: boolean; solo: boolean; me: string; n: number; game: string; opts: Record<string, number>; clock: number; open: boolean; watch: boolean; at: number | null; host: string; phase: "lobby" | "play" | "over"; seat: number | null; /** when this move has to be made */ until: number | null; round: number;
  chairs: (Chair | null)[]; watchers: { id: string; name: string }[]; s: any; turn: number[]; over: (Over & { prize?: { pts: number; elo: number; badges: string[] } | null }) | null; chat: Line[]; faces: string[]; says: { k: number; id: string; e: string }[]; voice: boolean; /** a duel of a tournament */ cup: { id: string; name: string } | null; /** when a draw is played again */ redo: number | null; waited: number; level: number; busy: boolean; back: boolean; /** when it was received, for how long people are gone */ seen: number;
};
const START: TView = { step: "joining", why: "", online: true, solo: false, me: "", n: 0, game: "chess", opts: {}, clock: 0, open: false, watch: true, at: null, host: "", phase: "lobby", seat: null, until: null, round: 0, chairs: [], watchers: [], s: null, turn: [], over: null, chat: [], faces: [], says: [], voice: false, cup: null, redo: null, waited: 0, level: 0, busy: false, back: false, seen: 0 };
abstract class Base {
  view: TView = START; private subs = new Set<() => void>(); notice?: (t: string) => void;
  subscribe = (f: () => void) => { this.subs.add(f); return () => this.subs.delete(f); }; get = () => this.view;
  protected set(p: Partial<TView>) { this.view = { ...this.view, ...p }; this.subs.forEach((f) => f()); }
  abstract play(m: unknown): void; abstract send(t: string, b?: object): Promise<boolean>; abstract close(): void;
}
export type Drive = Base;
const SAID: Record<string, string> = { repeat: "That would bring the same position back.", stale: "", need_people: "More people are needed first.", too_many_people: "There are too many people at the table for this game.", offline: "No connection right now.", meet_full: "The free talk time for this month is used up.", not_allowed: "" };
export const keyOf = { get: (id: string) => { try { return localStorage.getItem(`table:${id}`) ?? undefined; } catch { return undefined; } }, set: (id: string, k: string) => { try { const all = Object.keys(localStorage).filter((x) => x.startsWith("table:")); if (all.length > 40) all.slice(0, 20).forEach((x) => localStorage.removeItem(x)); localStorage.setItem(`table:${id}`, k); } catch { /* private mode */ } } };

export class Remote extends Base {
  private ws: WebSocket | null = null; private over = false; private tries = 0; private k = 0; private asks = new Map<number, (e?: string) => void>(); private beat = 0; private nudge?: () => void; onVoice?: (id: string) => void;
  constructor(private id: string, private name: string, private token: () => Promise<string | null>) { super(); this.connect(); this.beat = window.setInterval(() => this.ws?.readyState === 1 && this.ws.send("ping"), 20_000); addEventListener("online", this.wake); document.addEventListener("visibilitychange", this.wake); }
  private wake = () => { if (document.visibilityState === "visible") this.nudge?.(); };
  private async connect() {
    if (this.over) return; const token = await Promise.race([this.token(), new Promise<null>((r) => setTimeout(() => r(null), 6000))]).catch(() => null); if (this.over) return;
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/games/${this.id}/ws`); this.ws = ws; const late = setTimeout(() => ws.readyState !== 1 && ws.close(), 9000);
    ws.onopen = () => { clearTimeout(late); ws.send(JSON.stringify({ t: "hello", name: this.name, token, key: keyOf.get(this.id) })); }; ws.onmessage = (e) => e.data !== "pong" && this.on(JSON.parse(e.data));
    ws.onclose = async () => { clearTimeout(late); if (this.ws !== ws || this.over) return; this.asks.forEach((f) => f("offline")); this.asks.clear(); this.set({ online: false }); if (this.tries++ > 40) return this.end("lost"); await Promise.race([new Promise((r) => setTimeout(r, Math.min(400 * 2 ** this.tries, 8000))), new Promise<void>((r) => (this.nudge = r))]); this.connect(); };
  }
  private on(m: any) {
    if (m.t === "in") { this.tries = 0; keyOf.set(this.id, m.key); this.set({ step: "in", me: m.me, faces: m.faces, chat: m.chat, online: true }); }
    else if (m.t === "s") { const { t: _, left, from: _f, redo, ...x } = m; this.set({ ...x, redo: redo == null ? null : Date.now() + redo, until: left === null ? null : Date.now() + left, seen: Date.now(), busy: false }); }
    else if (m.t === "r") { const f = this.asks.get(m.k); this.asks.delete(m.k); f?.(m.error); } else if (m.t === "chat") this.set({ chat: [...this.view.chat, m].slice(-80) });
    else if (m.t === "face") this.say(m.id, m.e); else if (m.t === "voice") this.onVoice?.(m.id); else if (m.t === "ended") this.end(m.why);
  }
  private say(id: string, e: string) { const k = ++this.k; this.set({ says: [...this.view.says.filter((x) => x.id !== id), { k, id, e }] }); setTimeout(() => this.set({ says: this.view.says.filter((x) => x.k !== k) }), 3200); }
  send(t: string, b: object = {}): Promise<boolean> { return new Promise((ok) => { if (this.ws?.readyState !== 1) { this.notice?.(SAID.offline); return ok(false); } const k = ++this.k, done = (e?: string) => { clearTimeout(late); this.asks.delete(k); if (e) { const w = SAID[e] ?? "That didn't work. Try again."; if (w) this.notice?.(w); this.set({ busy: false }); } ok(!e); }, late = setTimeout(() => done("offline"), 9000); this.asks.set(k, done); this.ws.send(JSON.stringify({ ...b, t, k })); }); }
  play(m: unknown) { if (this.view.busy) return; const v = this.view, g = GAMES[v.game]; this.set({ busy: true });
    // What can be known for certain is shown at once. Dice and hidden things wait for the server.
    if (!g.hidden && !g.luck && v.seat !== null) try { const s = g.play(v.s, v.seat, m, Math.random); this.set({ s, turn: [] }); } catch { /* the server will say */ }
    void this.send("move", { m, n: v.n }); }
  private end(why: string) { if (this.over) return; this.over = true; clearInterval(this.beat); removeEventListener("online", this.wake); document.removeEventListener("visibilitychange", this.wake); this.ws?.close(); this.set({ step: "ended", why }); }
  close() { this.end("left"); }
}

type Saved = { game: string; opts: Record<string, number>; level: Level; seat: number; n: number; s: any; old: any[] };
/** Against the computer, on this device. Works without internet, and can be picked up again later. */
export class Solo extends Base {
  private w: Worker | null = null; private k = 0; private t = 0; private old: any[] = []; private done = false;
  static saved(game: string): Saved | null { try { const x = JSON.parse(localStorage.getItem(`solo:${game}`) ?? "null"); return x && GAMES[game] && !GAMES[game].over(x.s) ? x : null; } catch { return null; } }
  constructor(game: string, opts: Record<string, number>, private level: Level, private people: number, me: { id: string; name: string; avatar: string | null }, again?: Saved | null, private report?: (won: boolean) => Promise<string[]>) {
    super(); const g = GAMES[game], n = again ? again.n : Math.max(g.min, Math.min(g.max, people)), seat = again ? again.seat : n === 2 ? Math.floor(Math.random() * 2) : 0; this.people = n; if (again) { this.level = again.level; this.old = again.old; opts = again.opts; }
    const names = ["Pip", "Juno", "Atlas", "Mika", "Nova"], chair = (i: number): Chair => (i === seat ? { id: me.id, name: me.name, member: true, uid: me.id, avatar: me.avatar, bot: 0, stand: false, on: true, gone: 0, again: false, draw: false } : { id: `bot${i}`, name: n === 2 ? names[this.level - 1] : names[(i > seat ? i - 1 : i) % 5], member: false, uid: null, avatar: null, bot: this.level, stand: false, on: true, gone: 0, again: false, draw: false });
    this.view = { ...START, step: "in", solo: true, me: me.id, host: me.id, game, opts, phase: "play", seat, level: this.level, chairs: Array.from({ length: n }, (_, i) => chair(i)), n: 1 }; this.put(again?.s ?? g.start(n, opts, Math.random));
  }
  private put(s: any) {
    const g = GAMES[this.view.game], v = this.view, o = g.over(s) ?? (s.out?.[v.seat!] ? { win: s.out.flatMap((x: boolean, i: number) => (x ? [] : [i])), why: "out" } : null), turn = o ? [] : g.turn(s); this.set({ s: g.view && !o ? g.view(s, v.seat) : s, turn, n: v.n + 1, phase: o ? "over" : "play", over: o, back: this.old.length > 0 && !g.hidden && !g.luck && !g.lasts, busy: false }); this.real = s;
    try { if (o) localStorage.removeItem(`solo:${v.game}`); else localStorage.setItem(`solo:${v.game}`, JSON.stringify({ game: v.game, opts: v.opts, level: this.level, seat: v.seat, n: this.people, s, old: this.old.slice(-30) })); } catch { /* storage is full */ }
    if (o) { if (!this.done) { this.done = true; if (o.win.length) this.report?.(o.win.includes(v.seat!)).then((badges) => badges.length && this.view.over && this.set({ over: { ...this.view.over, prize: { pts: 0, elo: 0, badges } } })).catch(() => {}); } return; }
    if (g.pause?.(s) && turn.includes(v.seat!)) return; const i = turn.find((x) => x !== v.seat); if (i !== undefined) this.ask(s, i);
  }
  private real: any; private last = -1;
  private ask(s: any, seat: number) {
    const k = ++this.k, game = this.view.game, t0 = Date.now(), rest = (GAMES[game].lasts?.(s) ?? 0) + (this.last === seat ? MORE : THINK); this.last = seat;
    this.w ??= new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" }); this.w.onmessage = (e) => { if (e.data.k !== this.k || this.view.step !== "in") return; const go = () => { if (e.data.k !== this.k || this.view.step !== "in") return; const g = GAMES[game]; let m = e.data.m; if (e.data.error) { console.warn("computer", e.data.error); m = g.list(s, seat)[0]; } this.put(g.play(this.real, seat, m, Math.random)); }; this.t = window.setTimeout(go, Math.max(0, rest - (Date.now() - t0))); };
    this.w.postMessage({ k, game, s, seat, level: this.level });
  }
  play(m: unknown) { const g = GAMES[this.view.game], v = this.view; this.last = -1; if (v.phase !== "play" || !v.turn.includes(v.seat!)) return; try { const s = g.play(this.real, v.seat!, m, Math.random); this.old = [...this.old, this.real].slice(-60); this.put(s); } catch (e) { const w = SAID[(e as Error).message]; if (w) this.notice?.(w); this.set({ s: { ...v.s } }); } }
  async send(t: string) {
    if (t === "again") { clearTimeout(this.t); this.k++; this.old = []; this.done = false; const v = this.view, g = GAMES[v.game]; let seat = v.seat!; if (this.people === 2) { seat = 1 - seat; this.view = { ...v, seat, chairs: [...v.chairs].reverse() }; } this.put(g.start(this.people, v.opts, Math.random)); }
    else if (t === "resign") { clearTimeout(this.t); this.k++; const v = this.view; this.set({ phase: "over", turn: [], over: { win: v.chairs.flatMap((_, i) => (i === v.seat ? [] : [i])), why: "resign" } }); try { localStorage.removeItem(`solo:${v.game}`); } catch { /* private mode */ } if (!this.done) { this.done = true; void this.report?.(false).catch(() => {}); } }
    else if (t === "back") { clearTimeout(this.t); this.k++; const s = this.old.pop(); if (s) this.put(s); } return true;
  }
  close() { clearTimeout(this.t); this.k++; this.w?.terminate(); this.w = null; this.set({ step: "ended", why: "left" }); }
}
export const reportSolo = (game: string, level: number) => async (won: boolean): Promise<string[]> => (await filesApi<{ badges: string[] }>("games/solo", { method: "POST", body: { game, level, won } })).badges;
