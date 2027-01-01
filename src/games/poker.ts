// Poker: Texas hold 'em with play chips, for two to six. Nothing here is or stands for money.
import { type Rnd, type Rules, bad, shuffle } from "./types";
/** A card is a number: the rank (2 is 0, ace is 12) times four, plus the suit (spades, hearts, diamonds, clubs). */
export type Poker = {
  n: number; out: boolean[]; chips: number[]; /** put in this round of betting */ bet: number[]; /** put in this hand */ put: number[]; fold: boolean[]; /** has acted since the last full raise */ done: boolean[];
  cards: (number | null)[][]; deck: (number | null)[]; board: number[]; btn: number; t: number; cur: number; raise: number; hand: number; hands: number; bb: number;
  show?: { pots: { n: number; win: number[] }[]; open: boolean[]; say: string[]; got: number[] }; l?: { s: number; a: "fold" | "check" | "call" | "raise" | "all"; n: number }; k: number };
export type PokerMove = "fold" | "call" | "next" | { r: number };
export const START = 1000;
const BLINDS = [20, 30, 40, 60, 80, 120, 160, 240, 320, 480, 640, 960, 1280, 2000];
export const NAMES = ["High card", "A pair", "Two pairs", "Three of a kind", "A straight", "A flush", "A full house", "Four of a kind", "A straight flush"];
const run = (bits: number) => { for (let h = 12; h >= 4; h--) if (((bits >> (h - 4)) & 31) === 31) return h; return (bits & 0x100f) === 0x100f ? 3 : -1; };
/** How good the best five of up to seven cards are. Bigger is better; the kind is in the highest place. */
export function rate(c: number[]): number {
  const n = new Uint8Array(13), suits = [0, 0, 0, 0], many = [0, 0, 0, 0]; let all = 0; for (const x of c) { const r = x >> 2; n[r]++; all |= 1 << r; suits[x & 3] |= 1 << r; many[x & 3]++; }
  const f = many.findIndex((x) => x > 4), put = (kind: number, l: number[]) => l.slice(0, 5).concat([0, 0, 0, 0, 0]).slice(0, 5).reduce((a, r) => a * 13 + r, kind), tops = (bits: number) => { const l: number[] = []; for (let r = 12; r >= 0; r--) if (bits & (1 << r)) l.push(r); return l; };
  if (f >= 0) { const s = run(suits[f]); if (s >= 0) return put(8, [s]); } let four = -1, pairs: number[] = []; const threes: number[] = []; for (let r = 12; r >= 0; r--) { if (n[r] === 4) four = r; else if (n[r] === 3) threes.push(r); else if (n[r] === 2) pairs.push(r); } const rest = (...no: number[]) => tops(all).filter((r) => !no.includes(r));
  if (four >= 0) return put(7, [four, rest(four)[0] ?? 0]); if (threes.length && (threes.length > 1 || pairs.length)) return put(6, [threes[0], Math.max(threes[1] ?? -1, pairs[0] ?? -1)]); if (f >= 0) return put(5, tops(suits[f])); const s = run(all); if (s >= 0) return put(4, [s]);
  if (threes.length) return put(3, [threes[0], ...rest(threes[0]).slice(0, 2)]); if (pairs.length > 1) { pairs = pairs.slice(0, 2); return put(2, [...pairs, rest(...pairs)[0] ?? 0]); } if (pairs.length) return put(1, [pairs[0], ...rest(pairs[0]).slice(0, 3)]); return put(0, tops(all));
}
export const kindOf = (v: number) => Math.floor(v / 13 ** 5);
const next = (s: Poker, i: number, ok: (j: number) => boolean) => { for (let k = 1; k <= s.n; k++) { const j = (i + k) % s.n; if (ok(j)) return j; } return i; };
const pay = (s: Poker, i: number, n: number) => { const x = Math.min(n, s.chips[i]); s.chips[i] -= x; s.bet[i] += x; s.put[i] += x; };
const copy = (s: Poker): Poker => ({ ...s, out: [...s.out], chips: [...s.chips], bet: [...s.bet], put: [...s.put], fold: [...s.fold], done: [...s.done] });
function deal(p: Pick<Poker, "n" | "out" | "chips" | "hands" | "hand" | "k"> & { btn: number }, rnd: Rnd): Poker {
  const d = shuffle(Array.from({ length: 52 }, (_, i) => i), rnd), live = p.out.filter((x) => !x).length, hand = p.hand + 1, bb = BLINDS[Math.min(BLINDS.length - 1, Math.floor((hand - 1) / 5))], zero = () => Array(p.n).fill(0), no = () => Array(p.n).fill(false);
  const s: Poker = { n: p.n, out: [...p.out], chips: [...p.chips], hands: p.hands, hand, bb, bet: zero(), put: zero(), fold: p.out.slice(), done: no(), cards: p.out.map((o) => (o ? [] : d.splice(0, 2))), deck: d, board: [], btn: 0, t: 0, cur: bb, raise: bb, k: p.k + 1 }, here = (j: number) => !s.out[j];
  s.btn = next(s, p.btn, here); const sb = live === 2 ? s.btn : next(s, s.btn, here), big = next(s, sb, here); pay(s, sb, bb / 2); pay(s, big, bb); s.t = next(s, big, here); return s.chips[s.t] && needs(s, s.t) ? s : onward(s, big);
}
const needs = (s: Poker, i: number) => !s.fold[i] && s.chips[i] > 0 && (s.bet[i] < s.cur || (!s.done[i] && s.fold.some((f, j) => !f && j !== i && (s.chips[j] > 0 || s.bet[j] > s.bet[i]))));
/** After somebody acted: the next person, the next cards, or the end of the hand. */
function onward(s: Poker, from: number): Poker {
  const left = s.fold.flatMap((f, i) => (f ? [] : [i])); if (left.length === 1) return settle(s, false); const t = next(s, from, (j) => needs(s, j)); if (needs(s, t)) return { ...s, t };
  while (s.board.length < 5) { const deck = [...s.deck], board = [...s.board, ...(deck.splice(0, s.board.length ? 1 : 3) as number[])]; s = { ...s, deck, board, bet: s.bet.map(() => 0), done: s.done.map(() => false), cur: 0, raise: s.bb }; const a = next(s, s.btn, (j) => needs(s, j)); if (needs(s, a)) return { ...s, t: a }; }
  return settle(s, true);
}
function settle(s: Poker, open: boolean): Poker {
  const chips = [...s.chips], got = s.chips.map(() => 0), val = s.cards.map((c, i) => (s.fold[i] ? -1 : open ? rate([...(c as number[]), ...s.board]) : 0)), levels = [...new Set(s.put.filter((x, i) => x > 0 && !s.fold[i]))].sort((a, b) => a - b), pots: { n: number; win: number[] }[] = []; let low = 0;
  const give = (n: number, who: number[], top: boolean) => { const best = Math.max(...who.map((i) => val[i])), win = who.filter((i) => val[i] === best), order = Array.from({ length: s.n }, (_, k) => (s.btn + 1 + k) % s.n).filter((i) => win.includes(i)); order.forEach((i, k) => { const x = Math.floor(n / win.length) + (k < n % win.length ? 1 : 0); got[i] += x; chips[i] += x; }); if (top) pots.push({ n, win }); };
  for (const [k, l] of levels.entries()) { const last = k === levels.length - 1, n = s.put.reduce((a, x) => a + Math.max(0, Math.min(last ? 1e9 : l, x) - low), 0), who = s.put.flatMap((x, i) => (!s.fold[i] && x >= l ? [i] : [])); give(n, who, who.length > 1 || levels.length === 1 || !open); low = l; }
  const show = { pots, open: s.fold.map((f) => open && !f), say: val.map((v) => (v > 0 && open ? NAMES[kindOf(v)] : "")), got }; return { ...s, chips, show, out: s.out.map((o, i) => o || chips[i] === 0), bet: s.bet.map(() => 0), t: pots[0]?.win[0] ?? s.t };
}
const alive = (s: Poker) => s.out.flatMap((o, i) => (o ? [] : [i])), ended = (s: Poker) => alive(s).length === 1 || (!!s.show && s.hands > 0 && s.hand >= s.hands);
/** What a raise may be: from the smallest full one to everything. Null when only calling is left. */
export const raises = (s: Poker, i: number): [number, number] | null => { const all = s.bet[i] + s.chips[i]; return s.done[i] || all <= s.cur || !s.fold.some((f, j) => !f && j !== i && s.chips[j] > 0) ? null : [Math.min(all, s.cur + s.raise), all]; };
export const pot = (s: Poker) => s.put.reduce((a, x) => a + x, 0);
/** The chance to win against hands nobody knows, by trying it out many times. */
function chance(mine: number[], board: number[], foes: number, tries: number, rnd: Rnd) {
  const deck = Array.from({ length: 52 }, (_, i) => i).filter((x) => !mine.includes(x) && !board.includes(x)); let w = 0;
  for (let k = 0; k < tries; k++) { const need = foes * 2 + 5 - board.length; for (let i = 0; i < need; i++) { const j = i + Math.floor(rnd() * (deck.length - i)); [deck[i], deck[j]] = [deck[j], deck[i]]; } const b = [...board, ...deck.slice(foes * 2, need)], me = rate([...mine, ...b]); let best = 0, same = 1; for (let f = 0; f < foes; f++) { const v = rate([deck[f * 2], deck[f * 2 + 1], ...b]); if (v > best) { best = v; same = 1; } else if (v === best) same++; } w += me > best ? 1 : me === best ? 1 / (same + 1) : 0; }
  return w / tries;
}
export const poker: Rules<Poker, PokerMove> = {
  id: "poker", min: 2, max: 6, hidden: true, opts: [{ key: "hands", name: "Play", values: [[0, "Until one has it all"], [10, "10 hands"], [20, "20 hands"]] }],
  start: (n, o, rnd) => deal({ n, out: Array(n).fill(false), chips: Array(n).fill(START), hands: o.hands ?? 0, hand: 0, btn: Math.floor(rnd() * n), k: 0 }, rnd),
  turn: (s) => (s.show ? alive(s) : [s.t]), pause: (s) => (s.show && !ended(s) ? (s.show.open.some(Boolean) ? 11_000 : 5_000) : 0),
  list(s, seat) { if (s.show) return ended(s) || s.out[seat] ? [] : ["next"]; if (seat !== s.t) return []; const r = raises(s, seat); return [...(s.bet[seat] < s.cur ? ["fold" as const] : []), "call", ...(r ? [...new Set(r)].map((x) => ({ r: x })) : [])]; },
  play(s, seat, m, rnd) {
    if (s.show) return m === "next" && !s.out[seat] && !ended(s) ? deal({ ...s, hand: s.hand, btn: s.btn }, rnd) : bad(); if (seat !== s.t) return bad(); const q = copy(s); q.k++; const owe = s.cur - s.bet[seat]; q.done[seat] = true;
    if (m === "fold") { q.fold[seat] = true; q.l = { s: seat, a: "fold", n: 0 }; }
    else if (m === "call") { pay(q, seat, Math.max(0, owe)); q.l = { s: seat, a: owe <= 0 ? "check" : q.chips[seat] ? "call" : "all", n: q.bet[seat] }; }
    else { const r = raises(s, seat), x = typeof m === "object" && m ? m.r : NaN; if (!r || !Number.isInteger(x) || x < r[0] || x > r[1]) return bad(); pay(q, seat, x - s.bet[seat]); if (x - s.cur >= s.raise) { q.raise = x - s.cur; q.done = q.done.map((_, i) => i === seat); } q.cur = x; q.l = { s: seat, a: q.chips[seat] ? "raise" : "all", n: x }; }
    return onward(q, seat);
  },
  over(s) { const a = alive(s); if (!ended(s)) return null; if (a.length === 1) return { win: a, why: "chips" }; const top = Math.max(...s.chips); return { win: s.chips.flatMap((c, i) => (c === top ? [i] : [])), why: "hands" }; },
  view: (s, seat) => ({ ...s, deck: s.deck.map(() => null), cards: s.cards.map((c, i) => (i === seat || s.show?.open[i] ? c : c.map(() => null))) }),
  quit(s, seat) { const q = copy(s); q.out[seat] = true; q.chips[seat] = 0; q.k++; if (s.show || s.fold[seat]) return q; q.fold[seat] = true; return s.t === seat || q.fold.filter((f) => !f).length === 1 ? onward(q, seat) : q; },
  bot(s, seat, level, rnd) {
    if (s.show) return "next"; const foes = s.fold.filter((f, i) => !f && i !== seat).length, owe = Math.min(s.chips[seat], s.cur - s.bet[seat]), p = pot(s), r = raises(s, seat), /* whoever bets usually has something */ tough = level === 3 && owe > s.bb / 2 ? 0.05 + 0.14 * Math.min(1, owe / Math.max(1, p - owe)) : 0, w = chance(s.cards[seat] as number[], s.board, foes, [0, 40, 140, 320][level], rnd) + (level === 1 ? (rnd() - 0.45) * 0.3 : (rnd() - 0.5) * 0.05) - tough, odds = owe / (p + owe || 1), fair = 1 / (foes + 1);
    const up = (x: number): PokerMove => { if (!r) return "call"; const step = s.bb / 2, to = Math.max(r[0], Math.min(r[1], Math.round((s.cur + x) / step) * step)); return { r: to > r[1] * 0.75 ? r[1] : Math.round(to) }; };
    if (level === 1) return w < odds * 0.8 && owe > s.bb ? "fold" : w > fair + 0.3 && rnd() < 0.4 ? up(s.bb * (1 + Math.floor(rnd() * 3))) : owe > s.chips[seat] * 0.6 && w < 0.45 ? "fold" : "call";
    if (w > (level === 3 ? Math.max(fair * 1.3, 0.53) : Math.max(fair * 1.45, 0.56)) && rnd() < 0.85) return up(Math.max(s.bb, p * (w > 0.75 ? 1 : level === 3 ? 0.75 : 0.5) * (0.8 + rnd() * 0.4))); if (level === 3 && !owe && s.board.length && foes < 3 && rnd() < 0.05) return up(p * 0.5);
    if (!owe) return "call"; const fear = level === 3 ? 0.01 : 0.03; return w > odds + fear && (owe < s.chips[seat] * 0.35 || w > 0.5 * (foes > 1 ? 0.8 : 1)) ? "call" : "fold";
  },
};
