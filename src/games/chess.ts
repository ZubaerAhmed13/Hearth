// Chess with all its rules. Square 0 is a8, 63 is h1. Capital letters are white, who is seat 0.
import { type Over, type Rules, bad, pick } from "./types";
export type Chess = { b: string; t: 0 | 1; c: string; e: number; h: number; k: Record<string, number>; l?: [number, number]; out?: number; /** taken pieces */ x: string };
export type ChessMove = { f: number; t: number; p?: string };
const N = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]], D = [[-1, -1], [-1, 1], [1, -1], [1, 1]], O = [[-1, 0], [1, 0], [0, -1], [0, 1]], A = [...D, ...O];
const white = (p: string) => p < "a", side = (p: string): 0 | 1 => (white(p) ? 0 : 1);
type B = string[];

export function attacked(b: B, sq: number, by: 0 | 1): boolean {
  const r = sq >> 3, c = sq & 7, is = (p: string, k: string) => p !== "." && side(p) === by && p.toLowerCase() === k;
  const pr = by === 0 ? r + 1 : r - 1; if (pr >= 0 && pr < 8) { if (c > 0 && is(b[pr * 8 + c - 1], "p")) return true; if (c < 7 && is(b[pr * 8 + c + 1], "p")) return true; }
  for (const [y, x] of N) { const a = r + y, d = c + x; if (a >= 0 && a < 8 && d >= 0 && d < 8 && is(b[a * 8 + d], "n")) return true; }
  for (const [y, x] of A) { const diag = y !== 0 && x !== 0; for (let a = r + y, d = c + x, i = 1; a >= 0 && a < 8 && d >= 0 && d < 8; a += y, d += x, i++) { const p = b[a * 8 + d]; if (p === ".") continue; if (side(p) === by) { const k = p.toLowerCase(); if (k === "q" || k === (diag ? "b" : "r") || (i === 1 && k === "k")) return true; } break; } }
  return false;
}
/** Moves without looking whether the own king is left in check. */
function rough(b: B, t: 0 | 1, castle: string, ep: number, only?: "takes"): ChessMove[] {
  const out: ChessMove[] = [];
  for (let sq = 0; sq < 64; sq++) {
    const p = b[sq]; if (p === "." || side(p) !== t) continue; const r = sq >> 3, c = sq & 7, k = p.toLowerCase();
    if (k === "p") {
      const d = t === 0 ? -1 : 1, last = t === 0 ? 0 : 7, add = (to: number) => { if (to >> 3 === last) for (const q of "qrbn") out.push({ f: sq, t: to, p: q }); else out.push({ f: sq, t: to }); }, one = sq + d * 8;
      if (only !== "takes" || one >> 3 === last) if (b[one] === ".") { add(one); if (!only && r === (t === 0 ? 6 : 1) && b[sq + d * 16] === ".") out.push({ f: sq, t: sq + d * 16 }); }
      for (const x of [-1, 1]) { if (c + x < 0 || c + x > 7) continue; const to = one + x, q = b[to]; if (q !== "." ? side(q) !== t : to === ep) add(to); }
    } else if (k === "n" || k === "k") {
      for (const [y, x] of k === "n" ? N : A) { const a = r + y, d = c + x; if (a < 0 || a > 7 || d < 0 || d > 7) continue; const q = b[a * 8 + d]; if (q === "." ? !only : side(q) !== t) out.push({ f: sq, t: a * 8 + d }); }
      if (k === "k" && !only) {
        const [K, Q] = t === 0 ? ["K", "Q"] : ["k", "q"], foe = (1 - t) as 0 | 1;
        if (castle.includes(K) && b[sq + 1] === "." && b[sq + 2] === "." && !attacked(b, sq, foe) && !attacked(b, sq + 1, foe)) out.push({ f: sq, t: sq + 2 });
        if (castle.includes(Q) && b[sq - 1] === "." && b[sq - 2] === "." && b[sq - 3] === "." && !attacked(b, sq, foe) && !attacked(b, sq - 1, foe)) out.push({ f: sq, t: sq - 2 });
      }
    } else for (const [y, x] of k === "b" ? D : k === "r" ? O : A) for (let a = r + y, d = c + x; a >= 0 && a < 8 && d >= 0 && d < 8; a += y, d += x) { const q = b[a * 8 + d]; if (q === ".") { if (!only) out.push({ f: sq, t: a * 8 + d }); continue; } if (side(q) !== t) out.push({ f: sq, t: a * 8 + d }); break; }
  }
  return out;
}
type Pos = { b: B; t: 0 | 1; c: string; e: number };
const LOSE: Record<number, string> = { 60: "KQ", 63: "K", 56: "Q", 4: "kq", 7: "k", 0: "q" };
function step(s: Pos, m: ChessMove): Pos {
  const b = s.b.slice(), p = b[m.f], k = p.toLowerCase(); b[m.f] = "."; b[m.t] = m.p ? (s.t === 0 ? m.p.toUpperCase() : m.p) : p;
  if (k === "p" && m.t === s.e) b[m.t + (s.t === 0 ? 8 : -8)] = ".";
  if (k === "k" && Math.abs(m.t - m.f) === 2) { const right = m.t > m.f, rf = right ? m.t + 1 : m.t - 2; b[right ? m.t - 1 : m.t + 1] = b[rf]; b[rf] = "."; }
  let c = s.c; if (c) for (const q of [m.f, m.t]) if (LOSE[q]) for (const x of LOSE[q]) c = c.replace(x, "");
  return { b, t: (1 - s.t) as 0 | 1, c, e: k === "p" && Math.abs(m.t - m.f) === 16 ? (m.f + m.t) / 2 : -1 };
}
const safe = (s: Pos, m: ChessMove) => { const n = step(s, m); return !attacked(n.b, n.b.indexOf(s.t === 0 ? "K" : "k"), (1 - s.t) as 0 | 1); };
const legal = (s: Pos) => rough(s.b, s.t, s.c, s.e).filter((m) => safe(s, m));
const pos = (s: Chess): Pos => ({ b: [...s.b], t: s.t, c: s.c, e: s.e });
/** Counts positions, to compare with published numbers. */
export const perft = (s: Pos, d: number): number => (d === 0 ? 1 : legal(s).reduce((n, m) => n + perft(step(s, m), d - 1), 0));
export const fromFen = (f: string): Pos => { const [a, t, c, e] = f.split(" "); return { b: [...a.replace(/\//g, "").replace(/\d/g, (x) => ".".repeat(+x))], t: t === "w" ? 0 : 1, c: c === "-" ? "" : c, e: e && e !== "-" ? (8 - +e[1]) * 8 + "abcdefgh".indexOf(e[0]) : -1 }; };
export const inCheck = (s: Chess) => { const b = [...s.b], k = b.indexOf(s.t === 0 ? "K" : "k"); return attacked(b, k, (1 - s.t) as 0 | 1) ? k : -1; };
const key = (s: Pos) => { const real = s.e >= 0 && rough(s.b, s.t, "", s.e).some((m) => m.t === s.e && s.b[m.f].toLowerCase() === "p" && safe(s, m)); return s.b.join("") + s.t + s.c + (real ? s.e : ""); };

const V: Record<string, number> = { p: 100, n: 320, b: 332, r: 500, q: 910, k: 0 };
const T: Record<string, number[]> = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 12, 12, 22, 32, 32, 22, 12, 12, 6, 6, 12, 27, 27, 12, 6, 6, 0, 0, 4, 24, 24, 4, 0, 0, 5, -4, -8, 2, 2, -8, -4, 5, 5, 9, 9, -22, -22, 9, 9, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 11, 15, 15, 11, 0, -30, -30, 5, 15, 21, 21, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 11, 15, 15, 11, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -38, -30, -30, -30, -30, -38, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 6, 10, 10, 6, 5, -10, -10, 0, 11, 10, 10, 11, 0, -10, -10, 10, 10, 9, 9, 10, 10, -10, -10, 6, 0, 0, 0, 0, 6, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 6, 10, 10, 10, 10, 10, 10, 6, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 2, 6, 6, 4, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 18, 18, -4, -6, -6, -4, 18, 18, 20, 32, 12, 0, 0, 8, 32, 20],
};
function worth(s: Pos): number { let n = 0, heavy = 0, wk = 0, bk = 0; for (let i = 0; i < 64; i++) { const p = s.b[i]; if (p === ".") continue; const k = p.toLowerCase(), w = white(p); if (k === "k") { if (w) wk = i; else bk = i; continue; } if (k !== "p") heavy += V[k]; n += (w ? 1 : -1) * (V[k] + T[k][w ? i : i ^ 56]); }
  const end = heavy < 2600, mid = (i: number) => -8 * (Math.abs((i >> 3) - 3.5) + Math.abs((i & 7) - 3.5)); n += end ? mid(wk) - mid(bk) : T.k[wk] - T.k[bk ^ 56];
  if (end && Math.abs(n) > 300) n += Math.sign(n) * (14 - Math.abs((wk >> 3) - (bk >> 3)) - Math.abs((wk & 7) - (bk & 7))) * 4; return s.t === 0 ? n : -n; }
const order = (s: Pos, l: ChessMove[], best?: ChessMove) => { const v = (m: ChessMove) => (best && m.f === best.f && m.t === best.t ? 1e6 : 0) + (s.b[m.t] !== "." ? 10 * V[s.b[m.t].toLowerCase()] - V[s.b[m.f].toLowerCase()] + 1000 : 0) + (m.p === "q" ? 900 : 0); return l.map((m) => [v(m), m] as const).sort((a, b) => b[0] - a[0]).map((x) => x[1]); };
const LATE = new Error("late");
function think(s: Pos, depth: number, a: number, z: number, until: number, ply: number, best?: ChessMove): { v: number; m?: ChessMove } {
  if (Date.now() > until) throw LATE; const foe = (1 - s.t) as 0 | 1, check = attacked(s.b, s.b.indexOf(s.t === 0 ? "K" : "k"), foe); if (check && depth < 1) depth = 1;
  if (depth <= 0) { let v = worth(s); if (v >= z || ply > 14) return { v }; a = Math.max(a, v); for (const m of order(s, rough(s.b, s.t, s.c, s.e, "takes"))) { if (!safe(s, m)) continue; const r = -think(step(s, m), 0, -z, -a, until, ply + 1).v; if (r > v) v = r; if (v > a) a = v; if (a >= z) break; } return { v }; }
  let top = -1e9, tm: ChessMove | undefined, any = false; for (const m of order(s, rough(s.b, s.t, s.c, s.e), best)) { if (!safe(s, m)) continue; any = true; const v = -think(step(s, m), depth - 1, -z, -a, until, ply + 1).v; if (v > top) { top = v; tm = m; } if (top > a) a = top; if (a >= z) break; }
  return any ? { v: top, m: tm } : { v: check ? -100000 + ply : 0 };
}

export const chess: Rules<Chess, ChessMove> = {
  id: "chess", min: 2, max: 2,
  start: () => { const p = fromFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -"); return { b: p.b.join(""), t: 0, c: p.c, e: -1, h: 0, k: { [key(p)]: 1 }, x: "" }; },
  turn: (s) => [s.t], list: (s, seat) => (seat === s.t ? legal(pos(s)) : []),
  play(s, seat, m) {
    const q = pos(s), ok = seat === s.t && legal(q).find((x) => x.f === m.f && x.t === m.t && (x.p ?? "") === (m.p ?? "")); if (!ok) return bad();
    const pawn = q.b[m.f].toLowerCase() === "p", took = q.b[m.t] !== "." ? q.b[m.t] : pawn && m.t === s.e ? (s.t === 0 ? "p" : "P") : "", n = step(q, ok), h = pawn || took ? 0 : s.h + 1, kk = key(n), k = h === 0 ? { [kk]: 1 } : { ...s.k, [kk]: (s.k[kk] ?? 0) + 1 };
    return { b: n.b.join(""), t: n.t, c: n.c, e: n.e, h, k, l: [m.f, m.t], x: s.x + took };
  },
  over(s): Over | null {
    const p = pos(s); if (!legal(p).length) return inCheck(s) >= 0 ? { win: [1 - s.t], why: "mate" } : { win: [], why: "stalemate" };
    if (s.h >= 100) return { win: [], why: "fifty" }; if (Object.values(s.k).some((n) => n >= 3)) return { win: [], why: "threefold" };
    const l = [...s.b].map((c, i) => [c, i] as const).filter(([c]) => c !== "." && c.toLowerCase() !== "k"); if (!l.length || (l.length === 1 && /[nb]/i.test(l[0][0])) || (l.every(([c]) => /b/i.test(c)) && new Set(l.map(([, i]) => ((i >> 3) + i) & 1)).size === 1)) return { win: [], why: "material" }; return null;
  },
  bot(s, _seat, level, rnd) {
    const p = pos(s), l = legal(p); if (level === 1 && rnd() < 0.35) return pick(l, rnd);
    const until = Date.now() + (level === 3 ? 1800 : level === 2 ? 700 : 300), deep = level === 3 ? 7 : level === 2 ? 2 : 1; let best = pick(l, rnd);
    try { for (let d = 1; d <= deep; d++) { const r = think(p, d, -1e9, 1e9, until, 0, best); if (r.m) best = r.m; if (Math.abs(r.v) > 90000) break; } } catch (e) { if (e !== LATE) throw e; }
    if (level < 3) { const near = l.filter((m) => { try { return -think(step(p, m), level - 1, -1e9, 1e9, until + 600, 1).v >= -think(step(p, best), level - 1, -1e9, 1e9, until + 600, 1).v - (level === 1 ? 60 : 12); } catch { return false; } }); if (near.length) return pick(near, rnd); } return best;
  },
};
