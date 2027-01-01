// Dragon: our own game of nerve for two to six. Sneak through the cave, collect five different treasures, and don't wake it up.
import { type Rnd, type Rules, bad, pick, shuffle } from "./types";
/** D dragon, L lullaby, P peek, T tiptoe, M muddle, W push, G grab, B back door, and the treasures 1 to 5. */
export type Card = "D" | "L" | "P" | "T" | "M" | "W" | "G" | "B" | "1" | "2" | "3" | "4" | "5";
export type Dragon = { n: number; out: boolean[]; hand: (Card | null)[][]; pile: (Card | null)[]; used: Card[]; t: number; /** how often this player still has to draw */ left: number; /** this player sings, and puts the dragon back */ wake?: boolean; /** what a player saw on top of the pile, and where it still is */ seen: (null | (Card | null)[])[]; won?: number; l?: { s: number; a: Card | "draw" | "sing" | "burn" | "put" | "pair"; to?: number }; k: number };
export type DragonMove = { c: Card; to?: number } | "draw" | { put: number };
export const CARDS: Record<Card, [name: string, text: string]> = {
  D: ["The dragon", "It is awake! Sing, or you are out."], L: ["Lullaby", "Sings the dragon back to sleep. Keep it."], P: ["Peek", "Look at the next three cards."], T: ["Tiptoe", "Skip one draw."], M: ["Muddle", "Mix the pile."], W: ["Push", "Don't draw. The next one draws one more."], G: ["Grab", "Take a card from somebody."], B: ["Back door", "Draw from the bottom instead."],
  1: ["Crown", "A treasure"], 2: ["Goblet", "A treasure"], 3: ["Ring", "A treasure"], 4: ["Gem", "A treasure"], 5: ["Lamp", "A treasure"] };
export const isGold = (c: Card | null) => !!c && c >= "1" && c <= "5";
const many = (c: Card, n: number): Card[] => Array(n).fill(c), after = (s: Dragon, t: number) => { do t = (t + 1) % s.n; while (s.out[t]); return t; }, alive = (s: Dragon) => s.out.flatMap((o, i) => (o ? [] : [i])), rich = (h: (Card | null)[]) => new Set(h.filter(isGold)).size === 5;
const drop = (h: (Card | null)[], c: Card, n = 1) => { const q = [...h]; for (; n > 0; n--) q.splice(q.indexOf(c), 1); return q; }, put = <T,>(l: T[], i: number, x: T) => l.map((y, j) => (j === i ? x : y)), none = (s: Dragon) => s.seen.map(() => null);
const turn = (s: Dragon, left = s.left - 1, more = 1): Dragon => (left > 0 ? { ...s, left } : { ...s, t: after(s, s.t), left: more });
/** The pile lost its first card, or its last. */
const shift = (s: Dragon, last: boolean) => s.seen.map((x) => (x && !last ? (x.length > 1 ? x.slice(1) : null) : x && s.pile.length <= x.length ? x.slice(0, -1) : x));
function gone(s: Dragon, i: number): Dragon { const used = [...s.used, ...(s.hand[i] as Card[])], q: Dragon = { ...s, out: put(s.out, i, true), hand: put(s.hand, i, []), used, wake: false }; return q; }
function draw(s: Dragon, last: boolean): Dragon {
  const c = (last ? s.pile[s.pile.length - 1] : s.pile[0]) as Card, pile = last ? s.pile.slice(0, -1) : s.pile.slice(1), q: Dragon = { ...s, pile, seen: shift(s, last), l: { s: s.t, a: last ? "B" : "draw" } };
  if (c !== "D") { const hand = put(s.hand, s.t, [...s.hand[s.t], c]); return rich(hand[s.t]) ? { ...q, hand, won: s.t } : turn({ ...q, hand }); }
  if (s.hand[s.t].includes("L")) return { ...q, hand: put(s.hand, s.t, drop(s.hand[s.t], "L")), used: [...s.used, "L"], wake: true, l: { s: s.t, a: "sing" } }; const b = gone({ ...q, l: { s: s.t, a: "burn" } }, s.t); return alive(b).length > 1 ? turn(b, 0) : b;
}
export const dragon: Rules<Dragon, DragonMove> = {
  id: "dragon", min: 2, max: 6, hidden: true,
  start(n, _o, rnd) { const d = shuffle([...many("P", 5), ...many("T", 4), ...many("M", 4), ...many("W", 4), ...many("G", 4), ...many("B", 4), ...(["1", "2", "3", "4", "5"] as Card[]).flatMap((c) => many(c, n > 4 ? 5 : 4))], rnd), hand: Card[][] = Array.from({ length: n }, () => ["L", ...d.splice(0, 5)]); for (const h of hand) while (rich(h) || new Set(h.filter(isGold)).size > 2) { const i = h.findIndex(isGold), [x] = h.splice(i, 1); d.push(x); const j = d.findIndex((c) => !isGold(c)); h.push(d.splice(j, 1)[0]); } return { n, out: Array(n).fill(false), hand, pile: shuffle([...d, ...many("D", n - 1), ...many("L", n > 3 ? 2 : 1)], rnd), used: [], t: Math.floor(rnd() * n), left: 1, seen: Array(n).fill(null), k: 1 }; },
  turn: (s) => [s.t],
  list(s, seat) {
    if (seat !== s.t || s.won !== undefined) return []; if (s.wake) return Array.from({ length: s.pile.length + 1 }, (_, i) => ({ put: i })); const h = s.hand[seat] as Card[], others = alive(s).filter((i) => i !== seat && s.hand[i].length);
    return ["draw", ...(["P", "T", "M", "W", "B"] as Card[]).filter((c) => h.includes(c)).map((c) => ({ c })), ...(h.includes("G") ? others.map((to) => ({ c: "G" as Card, to })) : []), ...(["1", "2", "3", "4", "5"] as Card[]).filter((c) => h.filter((x) => x === c).length > 1).flatMap((c) => others.map((to) => ({ c, to })))];
  },
  play(s, seat, m, rnd) {
    if (seat !== s.t || s.won !== undefined || alive(s).length < 2) return bad(); const k = s.k + 1;
    if (s.wake) { const i = typeof m === "object" && m && "put" in m ? m.put : NaN; if (!Number.isInteger(i) || i < 0 || i > s.pile.length) return bad(); const pile = [...s.pile]; pile.splice(i, 0, "D"); const seen = s.seen.map((x, j): typeof x => (j === seat ? [...Array(i).fill(null).map((_, y) => x?.[y] ?? null), "D" as Card] : x && i < x.length ? null : x)); return { ...turn({ ...s, pile, seen, wake: false }), l: { s: seat, a: "put" }, k }; }
    if (m === "draw") return { ...draw(s, false), k }; const c = typeof m === "object" && m && "c" in m ? m.c : ("" as Card), h = s.hand[seat] as Card[], gold = isGold(c), need = gold ? 2 : 1; if (!Object.hasOwn(CARDS, c) || c === "D" || c === "L" || h.filter((x) => x === c).length < need) return bad();
    const q: Dragon = { ...s, hand: put(s.hand, seat, drop(h, c, need)), used: [...s.used, ...many(c, need)], l: { s: seat, a: gold ? "pair" : c }, k };
    if (c === "P") return { ...q, seen: put(s.seen, seat, s.pile.slice(0, 3)) }; if (c === "M") return { ...q, pile: shuffle(s.pile as Card[], rnd), seen: none(s) }; if (c === "T") return turn(q); if (c === "W") return turn(q, 0, s.left + 1); if (c === "B") return { ...draw(q, true), k };
    const to = (m as { to?: number }).to!; if (!Number.isInteger(to) || to === seat || s.out[to] !== false || !s.hand[to].length) return bad(); const got = Math.floor(rnd() * s.hand[to].length), x = s.hand[to][got] as Card, hand = put(put(q.hand, to, s.hand[to].filter((_, i) => i !== got)), seat, [...q.hand[seat], x]); return { ...q, hand, l: { ...q.l!, to }, ...(rich(hand[seat]) ? { won: seat } : {}) };
  },
  over(s) { if (s.won !== undefined) return { win: [s.won], why: "treasure" }; const a = alive(s); return a.length === 1 ? { win: a, why: "awake" } : null; },
  view: (s, seat) => ({ ...s, pile: s.pile.map(() => null), hand: s.hand.map((h, i) => (i === seat || s.won === i ? h : h.map(() => null))), seen: s.seen.map((x, i) => (i === seat ? x : null)) }),
  quit(s, seat) { const q = gone(s, seat), a = alive(q), i = q.pile.indexOf("D"), pile = s.wake && s.t === seat ? q.pile : q.pile.filter((_, j) => j !== i), r: Dragon = { ...q, pile, seen: none(s), k: s.k + 1 }; return a.length > 1 && s.t === seat ? { ...r, t: after(r, seat), left: 1 } : r; },
  bot(s, seat, level, rnd) {
    const h = s.hand[seat] as Card[], l = this.list(s, seat), has = (c: Card) => h.includes(c), foes = alive(s).filter((i) => i !== seat && s.hand[i].length), most = [...foes].sort((a, b) => s.hand[b].length - s.hand[a].length)[0]; if (s.wake) { const n = s.pile.length; return { put: level === 1 ? Math.floor(rnd() * (n + 1)) : alive(s).length === 2 || rnd() < 0.5 ? 0 : Math.min(n, Math.floor(rnd() * 4)) }; }
    const know = s.seen[seat], top = know?.[0] ?? null, risk = top ? (top === "D" ? 1 : 0) : know && know.includes("D") && know[0] === null ? 0.25 : (alive(s).length - 1) / s.pile.length, kinds = new Set(h.filter(isGold)).size; if (level === 1) return rnd() < 0.62 ? "draw" : pick(l, rnd);
    const pair = (["1", "2", "3", "4", "5"] as Card[]).find((c) => h.filter((x) => x === c).length > 1); if (kinds >= 3 && most !== undefined && (has("G") || (pair && h.filter((x) => x === pair).length > 2))) return { c: has("G") ? "G" : pair!, to: most };
    if (risk > 0.34) { if (top === "D" && has("B") && s.pile.length > 1 && rnd() < 0.4) return { c: "B" }; if (has("W")) return { c: "W" }; if (has("T")) return { c: "T" }; if (top === null && has("P")) return { c: "P" }; if (has("M") && top === "D") return { c: "M" }; if (has("B") && top === "D") return { c: "B" }; if (!has("L") && most !== undefined && has("G")) return { c: "G", to: most }; if (!has("L") && most !== undefined && pair) return { c: pair, to: most }; }
    if (level === 3 && !know && risk > 0.13 && has("P") && (!has("L") || rnd() < 0.4)) return { c: "P" }; return "draw";
  },
};
