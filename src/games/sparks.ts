// Sparks: our own card game for two to six. Four elements, numbers from 1 to 10, and runs that burn down several cards at once.
import { type Rnd, type Rules, bad, pick, shuffle } from "./types";
/** element * 20 + 1 to 10, or 11 gust, 12 frost, 13 flood. 99 is a spark, which fits everywhere. */
export type Sparks = { n: number; out: boolean[]; hand: (number | null)[][]; pile: (number | null)[]; used: number[]; top: number; /** the element that counts now */ el: number; dir: 1 | -1; t: number; /** a run is going on: up, down, or not known yet */ run?: 1 | -1 | 0; /** cards somebody has to take */ due: number; /** the card just drawn may still be played */ fresh?: number; wins: number[]; to: number; show?: { w: number }; l?: { s: number; a: "play" | "draw" | "done"; c?: number; n?: number }; k: number };
export type SparksMove = { c: number; e?: number } | "draw" | "done" | "next";
export const SPARK = 99, EL = ["Fire", "Water", "Leaf", "Stone"], kindOf = (c: number) => (c === SPARK ? 14 : c % 20), elOf = (c: number) => (c === SPARK ? -1 : Math.floor(c / 20));
export const sayCard = (c: number) => (c === SPARK ? "Spark" : `${EL[elOf(c)]} ${kindOf(c) < 11 ? kindOf(c) : ["gust", "frost", "flood"][kindOf(c) - 11]}`);
const ALL = [0, 1, 2, 3].flatMap((e) => Array.from({ length: 13 }, (_, i) => e * 20 + i + 1)).flatMap((c) => [c, c]).concat(Array(8).fill(SPARK));
const after = (s: Sparks, t: number, steps = 1) => { for (; steps > 0; steps--) do t = (t + s.dir + s.n) % s.n; while (s.out[t]); return t; };
const live = (s: Pick<Sparks, "out">) => s.out.filter((x) => !x).length;
function deal(p: Pick<Sparks, "n" | "out" | "wins" | "to" | "k">, t: number, rnd: Rnd): Sparks { const d = shuffle(ALL, rnd), hand = p.out.map((o) => (o ? [] : d.splice(0, 7))), i = d.findIndex((c) => kindOf(c) < 11), [top] = d.splice(i, 1); return { n: p.n, out: p.out, wins: p.wins, to: p.to, hand, pile: d, used: [], top, el: elOf(top), dir: 1, t, due: 0, k: p.k + 1 }; }
/** May this card go on the table now? */
export function fits(s: Sparks, c: number): boolean {
  const k = kindOf(c), e = elOf(c), v = kindOf(s.top); if (s.run !== undefined) return k < 11 && e === s.el && (s.run ? k === v + s.run : Math.abs(k - v) === 1); if (s.due) return k === 13; if (c === SPARK) return true; if (e === s.el) return true; if (s.top === SPARK) return false; return k > 10 ? k === v : v < 11 && Math.abs(k - v) === 1;
}
const take = (s: Sparks, seat: number, n: number, rnd: Rnd): [Sparks, number[]] => { let pile = s.pile as number[], used = s.used; const got: number[] = []; while (got.length < n) { if (!pile.length) { if (!used.length) break; pile = shuffle(used, rnd); used = []; } got.push(pile[0]); pile = pile.slice(1); } return [{ ...s, pile, used, hand: s.hand.map((h, i) => (i === seat ? [...h, ...got] : h)) }, got]; };
const pass = (s: Sparks, steps = 1): Sparks => { const { run: _r, fresh: _f, ...q } = s; return { ...q, t: after(s, s.t, steps) }; };
const open = (s: Sparks) => s.to > Math.max(...s.wins);
export const sparks: Rules<Sparks, SparksMove> = {
  id: "sparks", min: 2, max: 6, hidden: true, opts: [{ key: "to", name: "Play", values: [[1, "One round"], [2, "To 2 wins"], [3, "To 3 wins"]] }],
  start: (n, o, rnd) => deal({ n, out: Array(n).fill(false), wins: Array(n).fill(0), to: o.to ?? 1, k: 0 }, Math.floor(rnd() * n), rnd),
  turn: (s) => (s.show ? s.out.flatMap((o, i) => (o ? [] : [i])) : [s.t]), pause: (s) => (s.show && open(s) ? 10_000 : 0),
  list(s, seat) { if (s.show) return open(s) && !s.out[seat] ? ["next"] : []; if (seat !== s.t) return []; const can = (s.fresh !== undefined ? [s.fresh] : [...new Set(s.hand[seat] as number[])]).filter((c) => fits(s, c)), l: SparksMove[] = can.flatMap((c) => (c === SPARK ? [0, 1, 2, 3].map((e) => ({ c, e })) : [{ c }])); return [...l, s.run !== undefined || s.fresh !== undefined ? "done" : "draw"]; },
  play(s, seat, m, rnd) {
    if (s.show) return m === "next" && open(s) && !s.out[seat] ? deal(s, s.show.w, rnd) : bad(); if (seat !== s.t) return bad(); const k = s.k + 1;
    if (m === "draw") { if (s.run !== undefined || s.fresh !== undefined) return bad(); const n = s.due || 1, [q, got] = take(s, seat, n, rnd), l = { s: seat, a: "draw" as const, n: got.length }; if (!s.due && got.length && fits(q, got[0])) return { ...q, fresh: got[0], l, k }; return { ...pass({ ...q, due: 0 }), l, k }; }
    if (m === "done") { if (s.run === undefined && s.fresh === undefined) return bad(); return { ...pass(s), l: { s: seat, a: "done" }, k }; }
    const c = m && typeof m === "object" ? m.c : NaN, i = s.hand[seat].indexOf(c); if (i < 0 || (s.fresh !== undefined && c !== s.fresh) || !fits(s, c) || (c === SPARK && ![0, 1, 2, 3].includes((m as { e?: number }).e!))) return bad();
    const kind = kindOf(c), hand = s.hand.map((h, j) => (j === seat ? h.filter((_, x) => x !== i) : h)), { run, fresh: _f, ...rest } = s, q: Sparks = { ...rest, hand, used: [...s.used, s.top], top: c, el: c === SPARK ? (m as { e: number }).e : elOf(c), l: { s: seat, a: "play", c }, k };
    if (!hand[seat].length) { const wins = s.wins.map((w, j) => w + +(j === seat)); return { ...q, due: 0, wins, show: { w: seat } }; }
    if (kind < 11) { const dir = run !== undefined ? ((kind - kindOf(s.top)) as 1 | -1) : (0 as const), on: Sparks = { ...q, run: dir }; return (hand[seat] as number[]).some((x) => fits(on, x)) ? on : pass(q); }
    if (kind === 11) { const r: Sparks = { ...q, dir: -s.dir as 1 | -1 }; return live(s) === 2 ? r : pass(r); } if (kind === 12) return pass(q, 2); if (kind === 13) return pass({ ...q, due: s.due + 2 }); return pass(q);
  },
  over(s) { const a = s.out.flatMap((o, i) => (o ? [] : [i])); if (a.length === 1) return { win: a, why: "left" }; return s.show && !open(s) ? { win: [s.show.w], why: "cards" } : null; },
  view: (s, seat) => ({ ...s, pile: s.pile.map(() => null), hand: s.hand.map((h, i) => (i === seat || s.show ? h : h.map(() => null))), ...(s.fresh !== undefined && seat !== s.t ? { fresh: -1 } : {}) }),
  quit(s, seat) { const q: Sparks = { ...s, out: s.out.map((x, i) => x || i === seat), hand: s.hand.map((h, i) => (i === seat ? [] : h)), used: [...s.used, ...(s.hand[seat] as number[])], k: s.k + 1 }; return !s.show && s.t === seat && live(q) ? { ...pass(q), due: 0 } : q; },
  bot(s, seat, level, rnd) {
    const l = this.list(s, seat); if (s.show) return "next"; const cards = l.filter((m): m is { c: number; e?: number } => typeof m === "object"); if (!cards.length) return l[0]; if (level === 1 && s.run === undefined) return rnd() < 0.12 ? l[l.length - 1] : pick(cards, rnd);
    const h = s.hand[seat] as number[], nextOne = after(s, seat), danger = s.hand[nextOne].length < 3, left = (c: number) => { const i = h.indexOf(c); return h.filter((_, j) => j !== i); };
    /** How many cards this one burns down together with the run behind it. */
    const burn = (q: Sparks, rest: number[]): number => Math.max(0, ...[...new Set(rest)].filter((x) => fits(q, x)).map((x) => { const i = rest.indexOf(x); return 1 + burn({ ...q, top: x, run: (kindOf(x) - kindOf(q.top)) as 1 | -1 }, rest.filter((_, j) => j !== i)); }));
    const val = (m: { c: number; e?: number }) => { const k = kindOf(m.c), rest = left(m.c), e = m.e ?? elOf(m.c); let v = k < 11 ? 3 + 3 * burn({ ...s, top: m.c, el: e, run: s.run === undefined ? 0 : ((k - kindOf(s.top)) as 1 | -1) }, rest) : 0; if (k === 14) v = h.length < 3 ? 4 : -3; else if (k > 10) v = danger ? 7 : 2; v += rest.filter((x) => elOf(x) === e).length * (level === 3 ? 0.7 : 0.3); return v + rnd() * 0.2; };
    if (s.run !== undefined && level === 1) return rnd() < 0.5 ? pick(cards, rnd) : "done"; return cards.map((m) => [val(m), m] as const).sort((a, b) => b[0] - a[0])[0][1];
  },
};
