// Go. Seat 0 is black and starts. Area counting, no position may come back. After two passes both agree on the dead stones.
import { type Over, type Rules, type Rnd, bad, pick } from "./types";
export type Go = { n: number; b: string; t: 0 | 1; p: number; seen: number[]; x: [number, number]; l?: number; /** marking dead stones */ m?: { dead: number[]; ok: number[] }; k: number; sc?: { a: number; b: number; own: string } };
/** A point, -1 to pass, a new list of dead stones, "ok" to agree, or "on" to keep playing. */
export type GoMove = number | { dead: number[] } | "ok" | "on";
const NB = new Map<number, number[][]>();
const near = (n: number) => { let l = NB.get(n); if (!l) { l = Array.from({ length: n * n }, (_, i) => { const r = Math.floor(i / n), c = i % n, o: number[] = []; if (r) o.push(i - n); if (r < n - 1) o.push(i + n); if (c) o.push(i - 1); if (c < n - 1) o.push(i + 1); return o; }); NB.set(n, l); } return l; };
type B = Int8Array; const read = (s: string): B => Int8Array.from(s, (c) => (c === "a" ? 1 : c === "b" ? 2 : 0)), write = (b: B) => Array.from(b, (x) => ".ab"[x]).join("");
const hash = (b: B) => { let h = 2166136261, g = 7; for (const x of b) { h = Math.imul(h ^ x, 16777619); g = (g * 31 + x) | 0; } return (h >>> 0) * 1048576 + (g >>> 12); };
/** The group at i, and whether it still has air. */
function group(b: B, i: number, nb: number[][]): { l: number[]; air: number } { const c = b[i], l = [i], seen = new Set(l), air = new Set<number>(); for (let k = 0; k < l.length; k++) for (const j of nb[l[k]]) { if (b[j] === 0) air.add(j); else if (b[j] === c && !seen.has(j)) { seen.add(j); l.push(j); } } return { l, air: air.size }; }
/** Plays on b itself. Gives the number of stones taken, or -1 when the stone would have no air. */
function put(b: B, i: number, c: number, nb: number[][]): number { b[i] = c; let took = 0; for (const j of nb[i]) if (b[j] === 3 - c) { const g = group(b, j, nb); if (!g.air) { for (const k of g.l) b[k] = 0; took += g.l.length; } } if (!took && !group(b, i, nb).air) { b[i] = 0; return -1; } return took; }
export const komi = (n: number) => (n === 9 ? 5.5 : 6.5);
function count(b: B, n: number) { const nb = near(n), own = new Int8Array(b), done = new Set<number>(); for (let i = 0; i < b.length; i++) { if (b[i] || done.has(i)) continue; const l = [i], edge = new Set<number>(); done.add(i); for (let k = 0; k < l.length; k++) for (const j of nb[l[k]]) { if (b[j]) edge.add(b[j]); else if (!done.has(j)) { done.add(j); l.push(j); } } if (edge.size === 1) for (const k of l) own[k] = [...edge][0]; } let a = 0, w = 0; for (const x of own) if (x === 1) a++; else if (x === 2) w++; return { a, b: w, own: write(own) }; }
const eye = (b: B, i: number, c: number, n: number, nb: number[][]) => { for (const j of nb[i]) if (b[j] !== c) return false; const r = Math.floor(i / n), q = i % n; let off = 0, at = 0; for (const y of [-1, 1]) for (const x of [-1, 1]) { const a = r + y, d = q + x; if (a < 0 || d < 0 || a >= n || d >= n) { at++; continue; } if (b[a * n + d] === 3 - c) off++; } return off + (at > 0 ? 1 : 0) < 2; };
/** Plays to the end without thinking. */
function rollout(b: B, t: number, n: number, rnd: Rnd): B {
  const nb = near(n), free: number[] = []; for (let i = 0; i < b.length; i++) if (!b[i]) free.push(i); let pass = 0, ko = -1, last = -1;
  for (let m = 0; m < n * n * 2 && pass < 2; m++) {
    let done = false;
    // First save or take a stone in danger next to the last move, which makes the guesses much better.
    if (last >= 0) for (const j of nb[last]) { if (done || !b[j]) continue; const g = group(b, j, nb); if (g.air !== 1) continue; let a = -1; for (const k of g.l) for (const q of nb[k]) if (!b[q]) a = q; if (a < 0 || a === ko) continue; const c = b.slice(), took = put(c, a, t, nb); if (took < 0 || (b[j] === t && group(c, a, nb).air < 2)) continue; b.set(c); last = a; ko = -1; done = true; }
    if (!done) { let left = free.length; while (left > 0) { const k = Math.floor(rnd() * left), i = free[k]; free[k] = free[--left]; free[left] = i; if (b[i] || i === ko || eye(b, i, t, n, nb)) continue; const took = put(b, i, t, nb); if (took < 0) continue; if (took) { ko = -1; if (took === 1) { for (const j of nb[i]) if (!b[j] && !nb[j].some((q) => b[q] !== t)) ko = j; } for (let q = 0; q < b.length; q++) if (!b[q] && !free.includes(q)) free.push(q); } else ko = -1; last = i; done = true; break; } }
    if (done) pass = 0; else { pass++; last = -1; ko = -1; } t = 3 - t;
  }
  return b;
}
/** Stones that are most likely dead, found by playing on many times. */
export function guessDead(s: Go, rnd: Rnd, times = 80): number[] { const b = read(s.b), nb = near(s.n), live = new Float64Array(b.length); for (let k = 0; k < times; k++) { const e = rollout(b.slice(), (k & 1) + 1, s.n, rnd), own = read(count(e, s.n).own); for (let i = 0; i < b.length; i++) if (b[i] && own[i] === b[i]) live[i]++; } const out: number[] = [], seen = new Set<number>(); for (let i = 0; i < b.length; i++) { if (!b[i] || seen.has(i)) continue; const g = group(b, i, nb).l; g.forEach((x) => seen.add(x)); if (g.reduce((n, x) => n + live[x], 0) / g.length < times * 0.3) out.push(...g); } return out; }
const legal = (s: Go, i: number): { b: B; took: number; h: number } | null => { const b = read(s.b); if (b[i]) return null; const took = put(b, i, s.t + 1, near(s.n)); if (took < 0) return null; const h = hash(b); return s.seen.includes(h) ? null : { b, took, h }; };
const finish = (s: Go, dead: number[]) => { const b = read(s.b); for (const i of dead) b[i] = 0; return count(b, s.n); };

export const go: Rules<Go, GoMove> = {
  id: "go", min: 2, max: 2, opts: [{ key: "size", name: "Board", values: [[9, "9 × 9, short"], [13, "13 × 13"], [19, "19 × 19, long"]] }],
  start: (_n, o) => { const n = [9, 13, 19].includes(o.size) ? o.size : 9, b = ".".repeat(n * n); return { n, b, t: 0, p: 0, seen: [hash(read(b))], x: [0, 0], k: 0 }; },
  turn: (s) => (s.sc ? [] : s.m ? [0, 1].filter((i) => !s.m!.ok.includes(i)) : [s.t]),
  list(s, seat) { if (s.sc) return []; if (s.m) return ["ok", "on"]; if (seat !== s.t) return []; const out: GoMove[] = []; for (let i = 0; i < s.n * s.n; i++) if (s.b[i] === "." && legal(s, i)) out.push(i); return [...out, -1]; },
  play(s, seat, m) {
    if (s.sc) return bad();
    if (s.m) {
      if (m === "ok") { const ok = [...new Set([...s.m.ok, seat])]; return ok.length < 2 ? { ...s, m: { ...s.m, ok } } : { ...s, m: { ...s.m, ok }, sc: finish(s, s.m.dead) }; }
      if (m === "on") return { ...s, m: undefined, p: 0 };
      if (typeof m === "object" && Array.isArray(m?.dead) && m.dead.length <= s.n * s.n && m.dead.every((i) => Number.isInteger(i) && s.b[i] && s.b[i] !== ".")) return { ...s, m: { dead: [...new Set(m.dead)], ok: [] } }; return bad();
    }
    if (seat !== s.t || typeof m !== "number" || !Number.isInteger(m)) return bad();
    if (m === -1) return s.p ? { ...s, t: (1 - s.t) as 0 | 1, p: 2, l: -1, k: s.k + 1, m: { dead: [], ok: [] } } : { ...s, t: (1 - s.t) as 0 | 1, p: 1, l: -1, k: s.k + 1 };
    const r = m >= 0 && m < s.n * s.n ? legal(s, m) : null; if (!r) return bad(s.b[m] === "." ? "repeat" : "not_allowed"); const x: [number, number] = [...s.x]; x[seat] += r.took; return { ...s, b: write(r.b), t: (1 - s.t) as 0 | 1, p: 0, l: m, k: s.k + 1, x, seen: [...s.seen, r.h] };
  },
  over(s): Over | null { if (!s.sc) return null; const d = s.sc.a - s.sc.b - komi(s.n); return { win: [d > 0 ? 0 : 1], why: `points:${Math.abs(d)}` }; },
  bot(s, seat, level, rnd) {
    if (s.m) return "ok"; const n = s.n, b0 = read(s.b), nb = near(n), t = seat + 1, all: { i: number; n: number; w: number }[] = [], ms = (level === 3 ? 3200 : level === 2 ? 1100 : 250) * (n > 9 ? 1.3 : 1);
    for (let i = 0; i < n * n; i++) { if (b0[i] || eye(b0, i, t, n, nb)) continue; const q = legal(s, i); if (!q) continue; const r = Math.floor(i / n), c = i % n, edge = Math.min(r, c, n - 1 - r, n - 1 - c), close = nb[i].some((j) => b0[j]) || (s.l !== undefined && s.l >= 0 && Math.abs(Math.floor(s.l / n) - r) + Math.abs((s.l % n) - c) < 4); if (edge === 0 && !nb[i].some((j) => b0[j]) && s.k < n * 4) continue; all.push({ i, n: 2, w: 1 + Math.min(0.5, q.took * 0.25) + (close ? 0.12 : 0) + (edge === 2 || edge === 3 ? 0.1 : 0) + (group(q.b, i, nb).air < 2 ? -0.5 : 0) }); }
    if (!all.length) return -1; const mine = count(b0, n), lead = (t === 1 ? 1 : -1) * (mine.a - mine.b - komi(n)); if (s.p && lead > 0 && s.k > n * n * 0.45) return -1;
    const end = Date.now() + ms; let total = 0; for (let k = 0; k < 40_000 && (k % 8 || Date.now() < end); k++) { let best = all[0], top = -1; for (const a of all) { const v = a.w / a.n + 0.45 * Math.sqrt(Math.log(total + 2) / a.n); if (v > top) { top = v; best = a; } } const c = b0.slice(); put(c, best.i, t, nb); const e = count(rollout(c, 3 - t, n, rnd), n), d = e.a - e.b - komi(n); best.n++; total++; if ((d > 0) === (t === 1)) best.w++; }
    all.sort((a, b) => b.n - a.n); if (all[0].w / all[0].n < 0.06 && s.k > n * 3) return -1; return level === 1 ? pick(all.slice(0, 5), rnd).i : all[0].i;
  },
};
