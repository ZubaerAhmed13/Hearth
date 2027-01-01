// Ludo for two to four. Each piece counts its own way: -1 is at home, 0 is its first square, 51 to 55 the last stretch, 56 the goal.
import { type Rules, type Rnd, bad, die, pick } from "./types";
export type Ludo = { n: number; /** which corner each seat has */ c: number[]; p: number[][]; t: number; d: number; six: number; out: boolean[]; l?: { s: number; i: number; f: number; t: number; hit?: [number, number] }; /** the last throw that could not be used */ no?: { s: number; d: number }; k: number };
/** "r" to throw, or the number of a piece. */
export type LudoMove = "r" | number;
export const GOAL = 56, SAFE = [0, 8, 13, 21, 26, 34, 39, 47];
/** The square on the round track, or -1 when the piece is not on it. */
export const track = (corner: number, p: number) => (p < 0 || p > 50 ? -1 : (p + corner * 13) % 52);
const can = (s: Ludo, seat: number, d: number) => s.p[seat].flatMap((p, i) => (p === -1 ? (d === 6 ? [i] : []) : p + d <= GOAL && p !== GOAL ? [i] : []));
const next = (s: Ludo): Ludo => { let t = s.t; do t = (t + 1) % s.n; while (s.out[t]); return { ...s, t, d: 0, six: 0 }; };
export const ludo: Rules<Ludo, LudoMove> = {
  id: "ludo", luck: true, min: 2, max: 4, opts: [{ key: "men", name: "Pieces each", values: [[4, "4"], [2, "2, short game"]] }],
  start: (n, o, rnd) => ({ n, c: n === 2 ? [0, 2] : Array.from({ length: n }, (_, i) => i), p: Array.from({ length: n }, () => Array(o.men === 2 ? 2 : 4).fill(-1)), t: Math.floor(rnd() * n), d: 0, six: 0, out: Array(n).fill(false), k: 0 }),
  turn: (s) => [s.t], list: (s, seat) => (seat !== s.t ? [] : s.d ? can(s, seat, s.d) : ["r"]),
  play(s, seat, m, rnd: Rnd) {
    if (seat !== s.t) return bad();
    if (!s.d) { if (m !== "r") return bad(); const d = die(rnd), six = d === 6 ? s.six + 1 : 0, q = { ...s, d, six, k: s.k + 1, no: undefined }; if (six === 3 || !can(q, seat, d).length) return { ...(d === 6 && six < 3 ? { ...q, d: 0 } : next(q)), no: { s: seat, d } }; return q; }
    if (typeof m !== "number" || !can(s, seat, s.d).includes(m)) return bad(); const f = s.p[seat][m], to = f === -1 ? 0 : f + s.d, sq = track(s.c[seat], to), p = s.p.map((x) => x.slice()); p[seat][m] = to; let hit: [number, number] | undefined;
    if (sq >= 0 && !SAFE.includes(sq)) for (let o = 0; o < s.n; o++) if (o !== seat) p[o].forEach((x, i) => { if (track(s.c[o], x) === sq) { p[o][i] = -1; hit = [o, i]; } });
    const q: Ludo = { ...s, p, l: { s: seat, i: m, f, t: to, ...(hit ? { hit } : {}) }, no: undefined, k: s.k + 1 }; return s.d === 6 || hit || to === GOAL ? { ...q, d: 0 } : next(q);
  },
  over: (s) => { const w = s.p.findIndex((x) => x.every((y) => y === GOAL)); if (w >= 0) return { win: [w], why: "home" }; const in_ = s.out.flatMap((x, i) => (x ? [] : [i])); return in_.length === 1 ? { win: in_, why: "left" } : null; },
  quit(s, seat) { const q = { ...s, out: s.out.map((x, i) => x || i === seat), p: s.p.map((x, i) => (i === seat ? x.map(() => -1) : x)) }; return s.t === seat && q.out.some((x) => !x) ? next(q) : q; },
  bot(s, seat, level, rnd) {
    if (!s.d) return "r"; const l = can(s, seat, s.d); if (level === 1 && rnd() < 0.5) return pick(l, rnd);
    const danger = (sq: number) => (sq < 0 || SAFE.includes(sq) ? 0 : s.p.reduce((n, x, o) => n + (o === seat || s.out[o] ? 0 : x.filter((y) => { const q = track(s.c[o], y); if (q < 0) return false; const d = (sq - q + 52) % 52; return d > 0 && d < 7 && y + d < 51; }).length), 0));
    const v = l.map((i) => { const f = s.p[seat][i], to = f === -1 ? 0 : f + s.d, sq = track(s.c[seat], to); let n = to * 0.2; if (f === -1) n += 26; if (to === GOAL) n += 40; if (to > 50 && f < 51) n += 22; if (sq >= 0 && !SAFE.includes(sq)) for (let o = 0; o < s.n; o++) if (o !== seat) for (const y of s.p[o]) if (track(s.c[o], y) === sq) n += 45 + y * 0.6; if (level > 1) n += (danger(track(s.c[seat], f)) - danger(sq)) * (8 + to * (level === 3 ? 0.5 : 0.2)); if (sq >= 0 && SAFE.includes(sq)) n += 9; return n; }); return l[v.indexOf(Math.max(...v))];
  },
};
