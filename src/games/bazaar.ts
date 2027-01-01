// Bazaar: our own trading game for two to five. Walk around the market, buy stalls, make them bigger, and deal with the others. Nobody is thrown out.
import { type Rnd, type Rules, bad, die, pick } from "./types";
export type Note = { s: number; a: "throw" | "pass" | "buy" | "rent" | "toll" | "well" | "letter" | "up" | "down" | "sold" | "ferry" | "ask" | "yes" | "no" | "double"; at?: number; n?: number; to?: number; i?: number };
export type Bazaar = { n: number; out: boolean[]; coins: number[]; at: number[]; own: (number | null)[]; lv: number[]; t: number; round: number; rounds: number; ph: "throw" | "go" | "buy"; d: number[]; well: number; offer?: { f: number; to: number; at: number; n: number }; asked: number; log: Note[]; k: number };
export type BazaarMove = "throw" | "buy" | "skip" | "yes" | "no" | { go: number } | { up: number } | { down: number } | { ask: number; n: number };
export const GATE = 0, WELL = 6, FERRY = 12, WATCH = 18, PAY = 150, TOLL = 80, BEGIN = 1000, DOUBLE = 50, TOP = 3;
export const STREETS = ["Spice Lane", "Clay Row", "Weavers' Yard", "Fish Steps", "Lantern Street", "Copper Court", "Glass Arcade", "Gold Square"];
const WARES = ["Pepper", "Saffron", "Pots", "Tiles", "Wool", "Silk", "Herrings", "Oysters", "Candles", "Lanterns", "Kettles", "Bells", "Mirrors", "Lenses", "Rings", "Crowns"];
/** Which street a place belongs to, or -1. Two stalls make a street, and something else lies between two streets. */
export const street = (at: number) => (at % 3 ? Math.floor(at / 3) : -1);
export const nameOf = (at: number) => (at === GATE ? "The Gate" : at === WELL ? "The Well" : at === FERRY ? "The Ferry" : at === WATCH ? "The Watchman" : at % 3 ? WARES[street(at) * 2 + (at % 3) - 1] : "A Letter");
export const twin = (at: number) => (at % 3 === 1 ? at + 1 : at - 1);
export const price = (at: number) => 80 + street(at) * 40 + (at % 3 === 2 ? 20 : 0);
export const cost = (at: number) => Math.round((price(at) * 0.6) / 10) * 10;
const both = (s: Bazaar, at: number) => s.own[at] !== null && s.own[at] === s.own[twin(at)], five = (x: number) => Math.round(x / 5) * 5;
export const rentAt = (at: number, lv: number, pair: boolean) => five(price(at) * (lv ? [0, 0.8, 1.5, 2.4][lv] : pair ? 0.4 : 0.2));
export const rent = (s: Bazaar, at: number) => rentAt(at, s.lv[at], both(s, at));
export const LETTERS = ["A cousin pays you back", "Your stall wins a prize", "You need new shoes", "Time to repair your stalls", "It is your birthday: everyone gives you something", "Somebody waits for you at the Gate", "You are thirsty: walk to the Well", "Feast day: every stall of yours sells well"];
export const spots = (s: Bazaar) => (s.d.length ? [s.d[0], s.d[1], s.d[0] + s.d[1]].map((x) => (s.at[s.t] + x) % 24) : []);
export const worth = (s: Bazaar, i: number) => s.coins[i] + s.own.reduce<number>((n, o, at) => n + (o === i ? price(at) + s.lv[at] * cost(at) : 0), 0);
const note = (s: Bazaar, x: Note): Bazaar => ({ ...s, log: [...s.log, x].slice(-6) }), set = <T,>(l: T[], i: number, x: T) => l.map((y, j) => (j === i ? x : y)), give = (s: Bazaar, i: number, n: number): Bazaar => ({ ...s, coins: set(s.coins, i, s.coins[i] + n) });
/** Pays what is due. Whoever is short sells to the town for half the price; a debt that is left is forgiven. */
function pay(s: Bazaar, i: number, n: number, to: number): Bazaar {
  while (s.coins[i] < n) { const mine = s.own.flatMap((o, at) => (o === i ? [at] : [])); if (!mine.length) break; const big = mine.filter((at) => s.lv[at]).sort((a, b) => cost(a) - cost(b))[0], at = big ?? mine.sort((a, b) => +both(s, a) - +both(s, b) || price(a) - price(b))[0], got = (big !== undefined ? cost(at) : price(at)) / 2; s = note(give(big !== undefined ? { ...s, lv: set(s.lv, at, s.lv[at] - 1) } : { ...s, own: set(s.own, at, null) }, i, got), { s: i, a: big !== undefined ? "down" : "sold", at, n: got }); }
  const x = Math.min(n, s.coins[i]); s = give(s, i, -x); return to >= 0 ? give(s, to, x) : to === -1 ? { ...s, well: s.well + x } : s;
}
const end = (s: Bazaar): Bazaar => { let t = s.t, round = s.round; do { t = (t + 1) % s.n; if (!t) round++; } while (s.out[t]); return { ...s, t, round, ph: "throw", d: [], asked: 0 }; };
function walk(s: Bazaar, i: number, to: number): Bazaar { const over = to < s.at[i]; s = { ...s, at: set(s.at, i, to) }; return over ? note(give(s, i, PAY), { s: i, a: "pass", n: PAY }) : s; }
function land(s: Bazaar, i: number, rnd: Rnd): Bazaar {
  const at = s.at[i]; if (at === GATE) return end(s); if (at === WELL) { const n = s.well; return end(note(give({ ...s, well: 0 }, i, n), { s: i, a: "well", n })); } if (at === FERRY) return note({ ...s, ph: "throw", d: [] }, { s: i, a: "ferry" }); if (at === WATCH) return end(note(pay(s, i, TOLL, -1), { s: i, a: "toll", n: TOLL }));
  if (at % 3 === 0) { const k = Math.floor(rnd() * LETTERS.length), mine = s.own.flatMap((o, x) => (o === i ? [x] : [])), tell = (q: Bazaar, n: number) => end(note(q, { s: i, a: "letter", i: k, n }));
    if (k < 2) return tell(give(s, i, k ? 60 : 100), k ? 60 : 100); if (k === 2) return tell(pay(s, i, 60, -1), -60); if (k === 3) { const n = mine.reduce((a, x) => a + 10 + s.lv[x] * 20, 0); return tell(pay(s, i, n, -1), -n); } if (k === 4) { let q = s, n = 0; for (let j = 0; j < s.n; j++) if (j !== i && !s.out[j]) { const x = Math.min(25, q.coins[j]); q = give(give(q, j, -x), i, x); n += x; } return tell(q, n); }
    if (k === 5) return tell(walk(s, i, GATE), 0); if (k === 6) { const q = walk(s, i, WELL), n = q.well; return tell(give({ ...q, well: 0 }, i, n), n); } return tell(give(s, i, mine.length * 20), mine.length * 20); }
  const o = s.own[at]; if (o === null) return s.coins[i] >= price(at) ? { ...s, ph: "buy" } : end(s); if (o === i) return end(s); const n = rent(s, at); return end(note(pay(s, i, n, o), { s: i, a: "rent", at, n, to: o }));
}
const ups = (s: Bazaar, i: number) => s.own.flatMap((o, at) => (o === i && both(s, at) && s.lv[at] < TOP && s.lv[at] <= s.lv[twin(at)] && s.coins[i] >= cost(at) ? [at] : []));
export const bazaar: Rules<Bazaar, BazaarMove> = {
  id: "bazaar", min: 2, max: 5, luck: true, opts: [{ key: "rounds", name: "Play", values: [[12, "12 rounds"], [18, "18 rounds"], [25, "25 rounds"]] }],
  start: (n, o) => ({ n, out: Array(n).fill(false), coins: Array(n).fill(BEGIN), at: Array(n).fill(0), own: Array(24).fill(null), lv: Array(24).fill(0), t: 0, round: 1, rounds: o.rounds ?? 12, ph: "throw", d: [], well: 100, asked: 0, log: [], k: 0 }),
  turn: (s) => [s.offer ? s.offer.to : s.t],
  list(s, seat) {
    if (s.offer) return seat === s.offer.to ? ["yes", "no"] : []; if (seat !== s.t) return []; if (s.ph === "buy") return ["buy", "skip"]; if (s.ph === "go") return spots(s).flatMap((x, i, l) => (l.indexOf(x) === i ? [{ go: i }] : []));
    return ["throw", ...ups(s, seat).map((up) => ({ up })), ...s.own.flatMap((o, at) => (o === seat && s.lv[at] && s.lv[at] >= s.lv[twin(at)] ? [{ down: at }] : []))];
  },
  play(s, seat, m, rnd) {
    const k = s.k + 1; if (s.offer) { const { f, to, at, n } = s.offer, { offer: _, ...q } = s; if (seat !== to || (m !== "yes" && m !== "no")) return bad(); if (m === "no") return note({ ...q, k }, { s: to, a: "no", at, to: f }); return note({ ...give(give({ ...q, own: set(s.own, at, f) }, f, -n), to, n), k }, { s: to, a: "yes", at, n, to: f }); }
    if (seat !== s.t) return bad(); const q = { ...s, k };
    if (s.ph === "buy") { const at = s.at[seat]; if (m === "skip") return end(q); if (m !== "buy") return bad(); return end(note({ ...give(q, seat, -price(at)), own: set(s.own, at, seat) }, { s: seat, a: "buy", at, n: price(at) })); }
    if (s.ph === "go") { const i = typeof m === "object" && m && "go" in m ? m.go : -1; if (![0, 1, 2].includes(i)) return bad(); return land(walk(q, seat, spots(s)[i]), seat, rnd); }
    if (m === "throw") { const d = [die(rnd), die(rnd)], r = { ...q, d, ph: "go" as const }; return d[0] === d[1] ? note(give(r, seat, DOUBLE), { s: seat, a: "double", n: DOUBLE }) : r; } if (!m || typeof m !== "object") return bad();
    if ("up" in m) { if (!ups(s, seat).includes(m.up)) return bad(); return note({ ...give(q, seat, -cost(m.up)), lv: set(s.lv, m.up, s.lv[m.up] + 1) }, { s: seat, a: "up", at: m.up, n: cost(m.up) }); }
    if ("down" in m) { if (!this.list(s, seat).some((x) => typeof x === "object" && "down" in x && x.down === m.down)) return bad(); return note({ ...give(q, seat, cost(m.down) / 2), lv: set(s.lv, m.down, s.lv[m.down] - 1) }, { s: seat, a: "down", at: m.down, n: cost(m.down) / 2 }); }
    if ("ask" in m) { const to = s.own[m.ask]; if (to === null || to === undefined || to === seat || s.asked > 1 || s.lv[m.ask] || s.lv[twin(m.ask)] || !Number.isInteger(m.n) || m.n < 10 || m.n > s.coins[seat]) return bad(); return note({ ...q, asked: s.asked + 1, offer: { f: seat, to, at: m.ask, n: m.n } }, { s: seat, a: "ask", at: m.ask, n: m.n, to }); } return bad();
  },
  over(s) { const a = s.out.flatMap((o, i) => (o ? [] : [i])); if (a.length === 1) return { win: a, why: "left" }; if (s.round <= s.rounds) return null; const v = a.map((i) => worth(s, i)), top = Math.max(...v); return { win: a.filter((_, j) => v[j] === top), why: "rich" }; },
  quit(s, seat) { const { offer, ...r } = s, q: Bazaar = { ...r, out: set(s.out, seat, true), coins: set(s.coins, seat, 0), own: s.own.map((o) => (o === seat ? null : o)), lv: s.lv.map((l, at) => (s.own[at] === seat ? 0 : l)), k: s.k + 1, ...(offer && offer.f !== seat && offer.to !== seat ? { offer } : {}) }; return s.t === seat && q.out.some((x) => !x) ? end(q) : q; },
  bot(s, seat, level, rnd) {
    if (s.offer) { const { at, n, f } = s.offer, fair = price(at) * (s.own[twin(at)] === seat ? 2.3 : s.own[twin(at)] === f ? [0, 1.3, 1.5, 1.6][level] : 1.3); return n >= fair ? "yes" : "no"; }
    const left = s.rounds - s.round, me = s.coins[seat], fear = Math.max(0, ...s.own.map((o, at) => (o !== null && o !== seat ? rent(s, at) : 0))), keep = level === 1 ? 0 : Math.min(fear, 450) * (level === 3 ? (left < 3 ? 0.1 : 0.3) : 0.9);
    if (s.ph === "buy") { const at = s.at[seat], gain = s.own[twin(at)] !== null; return me - price(at) >= (gain || level === 3 ? 0 : keep) || (level === 1 && rnd() < 0.7) ? "buy" : "skip"; }
    if (s.ph === "go") { const v = spots(s).map((at) => { const o = s.own[at]; const go = (at - s.at[seat] + 24) % 24; let x = left ? (go * PAY) / 24 : at < s.at[seat] ? PAY : 0; if (at === WELL) x += s.well; else if (at === WATCH) x -= TOLL; else if (at === FERRY) x += 40; else if (at % 3 === 0) x += 20; else if (o === null) x += me >= price(at) ? (rentAt(at, 1, true) * left * (s.n - 1)) / 90 + (s.own[twin(at)] === seat ? price(at) * 0.1 * left : s.own[twin(at)] !== null ? price(at) * 0.03 * left : 10) : 0; else if (o !== seat) x -= rent(s, at); return x + rnd() * (level === 1 ? 260 : 8); }); return { go: v.indexOf(Math.max(...v)) }; }
    const up = ups(s, seat).sort((a, b) => price(b) - price(a))[0]; if (up !== undefined && left > 0 && me - cost(up) >= keep && (level > 1 || rnd() < 0.4)) return { up };
    if (level > 1 && !s.asked && left > 5 && rnd() < 0.35) { const at = pick([...s.own.keys()].filter((x) => x % 3 && s.own[x] === seat && s.own[twin(x)] !== null && s.own[twin(x)] !== seat && !s.lv[twin(x)]).map(twin), rnd); if (at !== undefined) { const n = five(price(at) * 1.6); if (me - n >= keep) return { ask: at, n }; } } return "throw";
  },
};
