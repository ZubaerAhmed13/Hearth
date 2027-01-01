// Dominoes with a double-six set, for two to four, one round or up to a number of points.
import { type Rules, type Rnd, bad, pick, shuffle } from "./types";
export type Tile = [number, number];
export type Dominoes = { n: number; hand: (Tile | null)[][]; pile: (Tile | null)[]; /** the line on the table, already turned the right way */ line: Tile[]; /** place of the first tile in the line */ mid: number; t: number; pass: number; pts: number[]; to: number; out: boolean[]; show?: { w: number; got: number; blocked: boolean }; l?: { s: number; a: "play" | "draw" | "pass"; e?: number }; k: number };
/** Lay a tile at the left (0) or right (1) end, draw, pass, or go on to the next round. */
export type DomMove = { i: number; e: 0 | 1 } | "draw" | "pass" | "next";
const sum = (h: (Tile | null)[]) => h.reduce((n, t) => n + (t ? t[0] + t[1] : 0), 0);
const ends = (s: Dominoes): [number, number] => [s.line[0][0], s.line[s.line.length - 1][1]];
function deal(s: Pick<Dominoes, "n" | "pts" | "to" | "out" | "k">, rnd: Rnd, first?: number): Dominoes {
  const all: Tile[] = []; for (let a = 0; a < 7; a++) for (let b = a; b < 7; b++) all.push([a, b]); const d = shuffle(all, rnd), each = s.n === 2 ? 7 : 5, hand = Array.from({ length: s.n }, (_, i) => (s.out[i] ? [] : d.splice(0, each)));
  let t = first ?? -1; if (t < 0) { let top = -1; hand.forEach((h, i) => h.forEach((x) => { const v = (x[0] === x[1] ? 100 : 0) + x[0] + x[1]; if (v > top) { top = v; t = i; } })); } return { n: s.n, pts: s.pts, to: s.to, out: s.out, hand, pile: d, line: [], mid: 0, t, pass: 0, k: s.k + 1 };
}
const fits = (s: Dominoes, seat: number): DomMove[] => s.hand[seat].flatMap((x, i) => { if (!x) return []; if (!s.line.length) return [{ i, e: 1 as const }]; const [a, b] = ends(s), o: DomMove[] = []; if (x.includes(a)) o.push({ i, e: 0 }); if (x.includes(b) && !(a === b && s.line.length === 1 && o.length)) o.push({ i, e: 1 }); return o; });
const after = (s: Dominoes, t: number) => { do t = (t + 1) % s.n; while (s.out[t]); return t; };
const score = (s: Dominoes, w: number, blocked: boolean): Dominoes => { const got = s.hand.reduce((n, h, i) => n + (i === w ? 0 : sum(h)), 0) - (blocked ? sum(s.hand[w]) : 0), pts = s.pts.slice(); pts[w] += Math.max(1, got); return { ...s, pts, show: { w, got: Math.max(1, got), blocked }, t: w }; };
export const dominoes: Rules<Dominoes, DomMove> = {
  id: "dominoes", min: 2, max: 4, hidden: true, opts: [{ key: "to", name: "Play", values: [[0, "One round"], [50, "To 50 points"], [100, "To 100 points"]] }],
  start: (n, o, rnd) => deal({ n, pts: Array(n).fill(0), to: o.to ?? 0, out: Array(n).fill(false), k: 0 }, rnd),
  turn: (s) => [s.t], list(s, seat) { if (seat !== s.t) return []; if (s.show) return s.to && Math.max(...s.pts) < s.to ? ["next"] : []; const f = fits(s, seat); return f.length ? f : [s.pile.length ? "draw" : "pass"]; },
  play(s, seat, m, rnd) {
    if (seat !== s.t) return bad(); if (s.show) return m === "next" && s.to && Math.max(...s.pts) < s.to ? deal(s, rnd, s.show.w) : bad(); const f = fits(s, seat), k = s.k + 1;
    if (m === "draw") { if (f.length || !s.pile.length) return bad(); const hand = s.hand.map((h, i) => (i === seat ? [...h, s.pile[0]] : h)); return { ...s, hand, pile: s.pile.slice(1), l: { s: seat, a: "draw" }, k }; }
    if (m === "pass") { if (f.length || s.pile.length) return bad(); const pass = s.pass + 1, q: Dominoes = { ...s, pass, t: after(s, s.t), l: { s: seat, a: "pass" }, k }; if (pass < s.out.filter((x) => !x).length) return q; const left = s.hand.map((h, i) => (s.out[i] ? 1e9 : sum(h))); return score(q, left.indexOf(Math.min(...left)), true); }
    if (typeof m !== "object" || !f.some((x) => typeof x === "object" && x.i === m?.i && x.e === m?.e)) return bad();
    const x = s.hand[seat][m.i]!, hand = s.hand.map((h, i) => (i === seat ? h.filter((_, j) => j !== m.i) : h)); let line: Tile[], mid = s.mid; if (!s.line.length) line = [x]; else if (m.e === 0) { const a = ends(s)[0]; line = [x[1] === a ? x : [x[1], x[0]], ...s.line]; mid++; } else { const b = ends(s)[1]; line = [...s.line, x[0] === b ? x : [x[1], x[0]]]; }
    const q: Dominoes = { ...s, hand, line, mid, pass: 0, l: { s: seat, a: "play", e: m.e }, t: after(s, seat), k }; return hand[seat].length ? q : score(q, seat, false);
  },
  over: (s) => { const in_ = s.out.flatMap((x, i) => (x ? [] : [i])); if (in_.length === 1) return { win: in_, why: "left" }; if (!s.show || (s.to && Math.max(...s.pts) < s.to)) return null; const top = Math.max(...s.pts); return { win: s.pts.flatMap((p, i) => (p === top ? [i] : [])), why: s.to ? "target" : s.show.blocked ? "blockedround" : "empty" }; },
  pause: (s) => (s.show && s.to && Math.max(...s.pts) < s.to ? 12_000 : 0),
  view: (s, seat) => (s.show ? s : { ...s, pile: s.pile.map(() => null), hand: s.hand.map((h, i) => (i === seat ? h : h.map(() => null))) }),
  quit(s, seat) { const q = { ...s, out: s.out.map((x, i) => x || i === seat), hand: s.hand.map((h, i) => (i === seat ? [] : h)), pile: [...s.pile, ...s.hand[seat]] }; return s.t === seat && q.out.some((x) => !x) ? { ...q, t: after(q, seat) } : q; },
  bot(s, seat, level, rnd) { const l = this.list(s, seat); if (typeof l[0] === "string") return l[0]; if (level === 1) return pick(l, rnd); const h = s.hand[seat] as Tile[], v = (l as { i: number; e: 0 | 1 }[]).map((m) => { const x = h[m.i], rest = h.filter((_, j) => j !== m.i); let n = x[0] + x[1] + (x[0] === x[1] ? 5 : 0); if (level === 3 && s.line.length) { const [a, b] = ends(s), on = m.e === 0 ? a : b, open = x[0] === on ? x[1] : x[0], keep = m.e === 0 ? b : a; n += rest.filter((y) => y.includes(open) || y.includes(keep)).length * 2.5; const known = s.line.flat().filter((y) => y === open).length + h.flat().filter((y) => y === open).length; n += known * 0.6; } return n; }); return l[v.indexOf(Math.max(...v))]; },
};
