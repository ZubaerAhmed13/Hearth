// Checkers on 8 by 8, the rules most people know: you must jump, and keep jumping. Seat 0 plays from the bottom and starts.
import { type Rules, bad, pick, same } from "./types";
export type Checkers = { b: string; t: 0 | 1; h: number; l?: number[] };
/** The squares a piece visits, from the first to the last. */
export type CheckersMove = number[];
type B = string[]; const me = (p: string, t: number) => (t === 0 ? p === "a" || p === "A" : p === "b" || p === "B"), foe = (p: string, t: number) => p !== "." && !me(p, t), king = (p: string) => p === "A" || p === "B";
const dirs = (p: string) => (king(p) ? [-1, 1] : p === "a" ? [-1] : [1]);
function jumps(b: B, sq: number, p: string, t: number): number[][] {
  const out: number[][] = [], r = sq >> 3, c = sq & 7;
  for (const y of dirs(p)) for (const x of [-1, 1]) { const a = r + 2 * y, d = c + 2 * x; if (a < 0 || a > 7 || d < 0 || d > 7) continue; const mid = (r + y) * 8 + c + x, to = a * 8 + d; if (!foe(b[mid], t) || b[to] !== ".") continue;
    const n = b.slice(); n[sq] = "."; n[mid] = "."; n[to] = p; const crowned = !king(p) && a === (t === 0 ? 0 : 7), more = crowned ? [] : jumps(n, to, p, t); if (more.length) for (const m of more) out.push([sq, ...m]); else out.push([sq, to]); }
  return out;
}
function all(b: B, t: number): CheckersMove[] {
  const js: number[][] = [], ms: number[][] = [];
  for (let i = 0; i < 64; i++) { if (!me(b[i], t)) continue; js.push(...jumps(b, i, b[i], t)); if (js.length) continue; for (const y of dirs(b[i])) for (const x of [-1, 1]) { const a = (i >> 3) + y, d = (i & 7) + x; if (a >= 0 && a < 8 && d >= 0 && d < 8 && b[a * 8 + d] === ".") ms.push([i, a * 8 + d]); } }
  return js.length ? js : ms;
}
function step(b: B, m: CheckersMove, t: number): B { const n = b.slice(), p = n[m[0]]; n[m[0]] = "."; for (let i = 1; i < m.length; i++) if (Math.abs((m[i] >> 3) - (m[i - 1] >> 3)) === 2) n[(m[i] + m[i - 1]) / 2] = "."; const to = m[m.length - 1]; n[to] = to >> 3 === (t === 0 ? 0 : 7) ? p.toUpperCase() : p; return n; }
const worth = (b: B, t: number) => { let n = 0; for (let i = 0; i < 64; i++) { const p = b[i]; if (p === ".") continue; const r = i >> 3, c = i & 7, own = me(p, t) ? 1 : -1, up = p === "a" ? 7 - r : p === "b" ? r : 0; n += own * (king(p) ? 175 : 100 + up * 3 + (up === 0 ? 8 : 0)) + own * (c > 1 && c < 6 && r > 1 && r < 6 ? 4 : 0); } return n; };
function think(b: B, t: number, d: number, a: number, z: number): number { const l = all(b, t); if (!l.length) return -9000 - d; if (d <= 0 && Math.abs((l[0][0] >> 3) - (l[0][1] >> 3)) < 2) return worth(b, t); let v = -1e9; for (const m of l) { v = Math.max(v, -think(step(b, m, t), 1 - t, d - 1, -z, -a)); a = Math.max(a, v); if (a >= z) break; } return v; }
export const checkers: Rules<Checkers, CheckersMove> = {
  id: "checkers", min: 2, max: 2,
  start: () => ({ b: Array.from({ length: 64 }, (_, i) => (((i >> 3) + i) & 1 ? (i < 24 ? "b" : i > 39 ? "a" : ".") : ".")).join(""), t: 0, h: 0 }),
  turn: (s) => [s.t], list: (s, seat) => (seat === s.t ? all([...s.b], s.t) : []),
  play(s, seat, m) { const b = [...s.b]; if (seat !== s.t || !all(b, s.t).some((x) => same(x, m))) return bad(); const took = Math.abs((m[0] >> 3) - (m[1] >> 3)) === 2; return { b: step(b, m, s.t).join(""), t: (1 - s.t) as 0 | 1, h: took || !king(b[m[0]]) ? 0 : s.h + 1, l: m }; },
  over: (s) => (!all([...s.b], s.t).length ? { win: [1 - s.t], why: [...s.b].some((p) => me(p, s.t)) ? "blocked" : "taken" } : s.h >= 80 ? { win: [], why: "fifty" } : null),
  bot(s, seat, level, rnd) { const b = [...s.b], l = all(b, seat); if (level === 1 && rnd() < 0.4) return pick(l, rnd); const d = level === 3 ? 7 : level === 2 ? 3 : 1, v = l.map((m) => -think(step(b, m, seat), 1 - seat, d, -1e9, 1e9)), top = Math.max(...v); return pick(l.filter((_, i) => v[i] >= top - (level === 3 ? 0 : 3)), rnd); },
};
