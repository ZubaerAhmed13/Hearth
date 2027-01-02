// Carrom: flick the striker and send the pieces into the corners. Two play for a colour, or two to four for points.
import { type Disc, type Field, type Hit, dir, fix, inside, roll } from "./physics";
import { type Rules, bad } from "./types";
export const SIZE = 74, PR = 1.95, SR = 2.6, LINE = 11.5, EDGE = 16, FAST = 420;
type P = [number, number]; export type Flick = { /** where the striker lies on the line, from 0 to 1 */ x: number; d: P; p: number };
/** 0 is the queen, 1 to 9 are light and 10 to 18 are dark. Directions are as seen from seat 0. */
export type Carrom = { n: number; out: boolean[]; b: (P | null)[]; t: number; pts: number[]; /** playing for points */ free: boolean; /** who took the queen: wait until it is covered, or for good */ queen: { s: number; done: boolean } | null; won?: number[]; why?: string; l?: { s: number; was: (P | null)[]; shot: Flick; from: P; pots: number[]; back: number[]; foul: boolean; got: number; ms: number }; k: number };
const Q = 3.7; export const HOLES: [number, number, number][] = [[Q, Q, 3.2], [SIZE - Q, Q, 3.2], [Q, SIZE - Q, 3.2], [SIZE - Q, SIZE - Q, 3.2]];
export const WOOD: Field = { W: SIZE, H: SIZE, holes: HOLES, jaws: [], slow: 44, drag: 0.45, e: 0.92, wall: 0.74, rub: 0.93 };
export const lightOf = (i: number) => i > 0 && i < 10, worthOf = (i: number) => (i === 0 ? 50 : lightOf(i) ? 20 : 10);
/** Which side of the board a seat has: 0 below, 1 right, 2 above, 3 left. */
export const sideOf = (n: number, seat: number) => (n === 2 ? seat * 2 : seat);
/** Turns a place as a player sees it, with the own line below, into a place on the board. */
export const spin = ([x, y]: P, side: number): P => (side === 0 ? [x, y] : side === 1 ? [y, SIZE - x] : side === 2 ? [SIZE - x, SIZE - y] : [SIZE - y, x]);
export const lay = (x: number, side: number): P => { const p = spin([EDGE + x * (SIZE - 2 * EDGE), SIZE - LINE], side); return [fix(p[0]), fix(p[1])]; };
export const clear = (b: (P | null)[], [x, y]: P, r = PR + SR) => b.every((p) => !p || (p[0] - x) * (p[0] - x) + (p[1] - y) * (p[1] - y) > r * r);
export const discs = (b: (P | null)[], from: P): Disc[] => [{ x: from[0], y: from[1], vx: 0, vy: 0, r: SR, w: 0.36, on: true }, ...b.map((p) => ({ x: p ? p[0] : 0, y: p ? p[1] : 0, vx: 0, vy: 0, r: PR, w: 1, on: !!p }))];
export function flick(b: (P | null)[], from: P, m: Flick, film = false): { d: Disc[]; hit: Hit } { const d = discs(b, from), v = (m.p / 1000) * FAST; d[0].vx = m.d[0] * v; d[0].vy = m.d[1] * v; return { d, hit: roll(d, WOOD, undefined, film) }; }
function setup(): (P | null)[] { const b: (P | null)[] = [[SIZE / 2, SIZE / 2]], c = SIZE / 2, g = PR * 2 + 0.06, h = 0.8660254037844386, ring: [number, number][] = [[1, 0], [0.5, h], [-0.5, h], [-1, 0], [-0.5, -h], [0.5, -h]], out: P[] = [], l: P[] = [], dk: P[] = []; ring.forEach(([x, y], i) => (i % 2 ? dk : l).push([c + x * g, c + y * g])); for (let i = 0; i < 6; i++) { const a = ring[i], z = ring[(i + 1) % 6]; out.push([c + a[0] * 2 * g, c + a[1] * 2 * g], [c + (a[0] + z[0]) * g, c + (a[1] + z[1]) * g]); } out.forEach((p, i) => (i % 2 ? dk : l).push(p)); return [...b, ...l, ...dk].map((p) => p && [fix(p[0]), fix(p[1])]); }
/** A free place as near to the middle as possible. */
const home = (b: (P | null)[]): P => { const c = SIZE / 2; for (let r = 0; ; r += PR) for (let k = 0; k < (r ? 12 : 1); k++) { const u = [[1, 0], [0.866, 0.5], [0.5, 0.866], [0, 1], [-0.5, 0.866], [-0.866, 0.5], [-1, 0], [-0.866, -0.5], [-0.5, -0.866], [0, -1], [0.5, -0.866], [0.866, -0.5]][k], p: P = [fix(c + u[0] * r), fix(c + u[1] * r)]; if (clear(b, p, PR * 2)) return p; } };
const next = (s: Carrom, t: number) => { do t = (t + 1) % s.n; while (s.out[t]); return t; }, own = (i: number, seat: number) => i > 0 && lightOf(i) === (seat === 0);
export const ownLeft = (s: Carrom, seat: number) => s.b.filter((p, i) => p && own(i, seat)).length;
export const carrom: Rules<Carrom, Flick> = {
  id: "carrom", min: 2, max: 4, opts: [{ key: "free", name: "Play for", values: [[0, "Your colour (2 players)"], [2, "Your colour, no queen (2 players)"], [1, "Points"]] }], lasts: (s) => s.l?.ms ?? 0,
  start: (n, o) => { const calm = n === 2 && o.free === 2, b = setup(); if (calm) b[0] = null; return { n, out: Array(n).fill(false), b, t: 0, pts: Array(n).fill(0), free: n > 2 || o.free === 1, queen: calm ? { s: -1, done: true } : null, k: 0 }; }, turn: (s) => [s.t],
  list: (s, seat) => (seat === s.t && !s.won ? [{ x: 0.5, d: spin([SIZE / 2, SIZE / 2 - 1], sideOf(s.n, seat)).map((v) => v - SIZE / 2) as P, p: 500 }] : []),
  play(s, seat, m) {
    if (seat !== s.t || s.won || !m || typeof m !== "object") return bad(); const x = fix(inside(m.x, 0, 1)), from = lay(x, sideOf(s.n, seat)), shot: Flick = { x, d: dir(m.d).map((v) => Math.round(v * 1e6) / 1e6) as P, p: Math.round(inside(m.p, 1, 1000)) }; if (!clear(s.b, from)) return bad("no_room");
    const { d, hit } = flick(s.b, from, shot), b = d.slice(1).map((q) => (q.on ? ([fix(q.x), fix(q.y)] as P) : null)), foul = hit.pots.includes(0), pots = hit.pots.filter((i) => i).map((i) => i - 1), back: number[] = [], give = (i: number) => { b[i] = home(b); back.push(i); }; let queen = s.queen, go = false, won: number[] | undefined, why: string | undefined; const pts = [...s.pts], was = s.pts[seat];
    if (s.free) {
      if (foul) { pots.forEach(give); pts[seat] = Math.max(0, pts[seat] - 10); if (queen && !queen.done) { give(0); queen = null; } }
      else { const plain = pots.filter((i) => i); for (const i of plain) pts[seat] += worthOf(i); if (plain.length && ((queen && !queen.done) || pots.includes(0))) { pts[seat] += 50; queen = { s: seat, done: true }; } else if (pots.includes(0)) { if (b.slice(1).some(Boolean)) queen = { s: seat, done: false }; else { pts[seat] += 50; queen = { s: seat, done: true }; } } else if (queen && !queen.done) { give(0); queen = null; } go = pots.length > 0; }
      if (b.every((p) => !p) && !(queen && !queen.done)) { const top = Math.max(...pts.filter((_, i) => !s.out[i])); won = pts.flatMap((p, i) => (p === top && !s.out[i] ? [i] : [])); why = "carrom"; }
    } else {
      const mine = pots.filter((i) => own(i, seat)), theirs = pots.filter((i) => i && !own(i, seat)), foe = 1 - seat;
      if (foul) { [...mine, ...pots.filter((i) => !i)].forEach(give); if (queen && !queen.done && !back.includes(0)) { give(0); } if (queen && !queen.done) queen = null; const paid = b.findIndex((p, i) => !p && own(i, seat) && !back.includes(i)); if (paid > 0) give(paid); }
      else if (pots.includes(0)) { if (mine.length) queen = { s: seat, done: true }; else queen = { s: seat, done: false }; go = true; } else if (queen && !queen.done) { if (mine.length) queen = { s: seat, done: true }; else { give(0); queen = null; } }
      if (!foul && mine.length) go = true; const done = (w: number) => !b.some((p, i) => p && own(i, w)); for (const w of [seat, foe]) if (done(w) && !(queen && queen.done)) { const last = (w === seat ? mine : theirs).at(-1); if (last !== undefined && !b[last]) { give(last); if (w === seat) go = !!(queen && !queen.done); } }
      if (done(seat) && queen?.done) { won = [seat]; why = "cleared"; } else if (done(foe) && queen?.done) { won = [foe]; why = "cleared"; }
    }
    return { ...s, b, pts, queen, t: won || go ? seat : next(s, seat), ...(won ? { won, why } : {}), l: { s: seat, was: s.b, shot, from, pots, back, foul, got: pts[seat] - was, ms: hit.ms }, k: s.k + 1 };
  },
  over(s) { if (s.won) return { win: s.won, why: s.why! }; const a = s.out.flatMap((o, i) => (o ? [] : [i])); return a.length === 1 ? { win: a, why: "left" } : null; },
  quit(s, seat) { const q = { ...s, out: s.out.map((o, i) => o || i === seat), k: s.k + 1 }; delete q.l; if (q.queen && !q.queen.done && q.queen.s === seat) { q.queen = null; q.b = q.b.map((p, i) => (i ? p : home(s.b))); } return s.t === seat && q.out.some((o) => !o) ? { ...q, t: next(q, seat) } : q; },
  bot(s, seat, level, rnd) {
    const side = sideOf(s.n, seat), shake = [0, 0.2, 0.1, 0.045][level], tries: { m: Flick; v: number }[] = [], goal = s.b.flatMap((p, i) => (p && (s.free || !i || own(i, seat)) ? [i] : [])), xs = Array.from({ length: level === 1 ? 5 : 11 }, (_, i) => i / (level === 1 ? 4 : 10));
    for (const x of xs) { const c = lay(x, side); if (!clear(s.b, c)) continue; for (const i of goal) for (const h of HOLES) { const [px, py] = s.b[i]!, hx = h[0] - px, hy = h[1] - py, lh = Math.sqrt(hx * hx + hy * hy) || 1, g: P = [px - (hx / lh) * (PR + SR), py - (hy / lh) * (PR + SR)], ax = g[0] - c[0], ay = g[1] - c[1], la = Math.sqrt(ax * ax + ay * ay) || 1, cut = (ax * hx + ay * hy) / la / lh; if (cut < 0.35 || g[0] < SR || g[1] < SR || g[0] > SIZE - SR || g[1] > SIZE - SR) continue; tries.push({ m: { x: fix(x), d: [ax / la, ay / la], p: Math.round(Math.min(1000, 230 + (la + lh / cut) * 6)) }, v: cut * (1 - (la + lh) / 220) + (i ? 0 : 0.1) }); } }
    tries.sort((a, b) => b.v - a.v); let best: Flick | null = null, top = -1e9; const judge = (m: Flick) => { let q: Carrom; try { q = carrom.play(s, seat, m, rnd); } catch { return -1e9; } if (q.won) return q.won.includes(seat) ? 1000 : -1000; const l = q.l!; if (l.foul) return -50; return s.free ? l.got + (q.queen && !s.queen ? 20 : 0) + (q.t === seat ? 10 : 0) : (ownLeft(s, seat) - ownLeft(q, seat)) * 20 - (ownLeft(s, 1 - seat) - ownLeft(q, 1 - seat)) * 18 + (q.t === seat ? 8 : 0) + (q.queen && !s.queen ? 15 : 0); };
    for (const x of tries.slice(0, [0, 2, 14, 34][level])) { const v = judge(x.m) + x.v; if (v > top) { top = v; best = x.m; } } if (!best || top < 1) for (let k = 0; k < [0, 3, 10, 16][level]; k++) { const x = fix(rnd()), c = lay(x, side), i = goal[Math.floor(rnd() * goal.length)], [px, py] = s.b[i]!, l = Math.sqrt((px - c[0]) * (px - c[0]) + (py - c[1]) * (py - c[1])) || 1, m: Flick = { x, d: [(px - c[0]) / l + (rnd() - 0.5) * 0.1, (py - c[1]) / l + (rnd() - 0.5) * 0.1], p: 400 + Math.floor(rnd() * 500) }, v = judge(m); if (v > top) { top = v; best = m; } }
    if (!best) { let x = 0.5; for (let k = 0; k < 200 && !clear(s.b, lay(x, side)); k++) x = fix(rnd()); return { x, d: this.list(s, seat)[0].d, p: 500 }; } const a = (rnd() + rnd() - 1) * shake; return { ...best, d: [best.d[0] - best.d[1] * a, best.d[1] + best.d[0] * a] };
  },
};
