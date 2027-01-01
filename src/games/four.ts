// Four in a row: seven columns, six rows. 0 is the top left.
import { type Rules, bad, pick } from "./types";
export type Four = { b: string; t: 0 | 1; l?: number; w?: number[] };
const DIR = [[0, 1], [1, 0], [1, 1], [1, -1]];
const LINES: number[][] = []; for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) for (const [y, x] of DIR) if (r + 3 * y < 6 && c + 3 * x < 7 && c + 3 * x >= 0) LINES.push([0, 1, 2, 3].map((i) => (r + i * y) * 7 + c + i * x));
const won = (b: string) => LINES.find((l) => b[l[0]] !== "." && l.every((i) => b[i] === b[l[0]]));
const drop = (b: string, c: number) => { for (let r = 5; r >= 0; r--) if (b[r * 7 + c] === ".") return r * 7 + c; return -1; };
const put = (b: string, i: number, t: number) => b.slice(0, i) + t + b.slice(i + 1);
const worth = (b: string, t: number) => { let n = 0; for (const l of LINES) { let m = 0, f = 0; for (const i of l) { if (b[i] === String(t)) m++; else if (b[i] !== ".") f++; } if (!f) n += [0, 1, 6, 32, 0][m]; else if (!m) n -= [0, 1, 6, 32, 0][f]; } return n; };
const MID = [3, 2, 4, 1, 5, 0, 6];
/** Looks only at lines through the last piece, which is much faster. */
const wins = (b: string, i: number) => { const r = Math.floor(i / 7), c = i % 7, p = b[i]; for (const [y, x] of DIR) { let n = 1; for (const s of [-1, 1]) for (let a = r + s * y, d = c + s * x; a >= 0 && a < 6 && d >= 0 && d < 7 && b[a * 7 + d] === p; a += s * y, d += s * x) n++; if (n > 3) return true; } return false; };
function think(b: string, t: number, d: number, a: number, z: number): number { if (!b.includes(".")) return 0; if (!d) return worth(b, t); let v = -1e9; for (const c of MID) { const i = drop(b, c); if (i < 0) continue; const n = put(b, i, t), r = wins(n, i) ? 10000 + d : -think(n, 1 - t, d - 1, -z, -a); if (r > v) v = r; if (v > a) a = v; if (a >= z) break; } return v; }
export const four: Rules<Four, number> = {
  id: "four", min: 2, max: 2, start: () => ({ b: ".".repeat(42), t: 0 }), turn: (s) => [s.t], list: (s, seat) => (seat === s.t ? MID.filter((c) => s.b[c] === ".").sort() : []),
  play(s, seat, c) { const i = seat === s.t && Number.isInteger(c) && c >= 0 && c < 7 ? drop(s.b, c) : -1; if (i < 0) return bad(); const b = put(s.b, i, s.t), w = won(b); return { b, t: (1 - s.t) as 0 | 1, l: i, ...(w ? { w } : {}) }; },
  over: (s) => (s.w ? { win: [1 - s.t], why: "line" } : s.b.includes(".") ? null : { win: [], why: "full" }),
  bot(s, seat, level, rnd) { const l = this.list(s, seat); if (level === 1 && rnd() < 0.3) return pick(l, rnd); const d = level === 3 ? 7 : level === 2 ? 3 : 1, v = l.map((c) => { const i = drop(s.b, c), n = put(s.b, i, seat); return wins(n, i) ? 1e5 : -think(n, 1 - seat, d, -1e9, 1e9); }), top = Math.max(...v); return pick(l.filter((_, i) => v[i] >= top - (level === 1 ? 12 : 0)), rnd); },
};
