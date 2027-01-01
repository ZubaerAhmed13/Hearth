// Sea battle: hide five ships on ten by ten squares and find those of the other side.
import { type Rules, type Rnd, bad, pick } from "./types";
export type Ship = { i: number; /** down instead of across */ v: boolean; n: number };
export type Sea = { ships: [Ship[] | null, Ship[] | null]; /** shots at the sea of this seat: 1 water, 2 hit */ at: [string, string]; t: 0 | 1; again: number; l?: { s: number; i: number }; ready: [boolean, boolean]; end?: boolean };
export type SeaMove = { ships: Ship[] } | { i: number };
export const FLEET = [5, 4, 3, 3, 2];
export const cells = (s: Ship) => Array.from({ length: s.n }, (_, k) => s.i + k * (s.v ? 10 : 1));
const fits = (s: Ship) => Number.isInteger(s.i) && s.i >= 0 && s.i < 100 && (s.v ? Math.floor(s.i / 10) + s.n <= 10 : (s.i % 10) + s.n <= 10);
export const goodFleet = (l: Ship[]) => l.length === 5 && l.map((s) => s.n).sort().join() === [...FLEET].sort().join() && l.every(fits) && new Set(l.flatMap(cells)).size === 17;
export function anyFleet(rnd: Rnd): Ship[] { for (;;) { const out: Ship[] = [], used = new Set<number>(); for (const n of FLEET) for (let k = 0; k < 200; k++) { const s = { i: Math.floor(rnd() * 100), v: rnd() < 0.5, n }; if (!fits(s) || cells(s).some((c) => used.has(c))) continue; cells(s).forEach((c) => { used.add(c); }); out.push(s); break; } if (goodFleet(out)) return out; } }
export const sunk = (s: Ship, at: string) => cells(s).every((c) => at[c] === "2");
export const sea: Rules<Sea, SeaMove> = {
  id: "sea", min: 2, max: 2, hidden: true, opts: [{ key: "again", name: "After a hit", values: [[1, "Shoot again"], [0, "Other side's turn"]] }],
  start: (_n, o) => ({ ships: [null, null], at: ["0".repeat(100), "0".repeat(100)], t: 0, again: o.again ?? 1, ready: [false, false] }),
  turn: (s) => (s.ready[0] && s.ready[1] ? [s.t] : [0, 1].filter((i) => !s.ready[i])),
  list: (s, seat) => (s.ready[0] && s.ready[1] && seat === s.t ? [...s.at[1 - seat]].flatMap((c, i) => (c === "0" ? [{ i }] : [])) : []),
  play(s, seat, m, rnd) {
    if (!(s.ready[0] && s.ready[1])) { if (s.ready[seat] || !("ships" in m) || !Array.isArray(m.ships) || !goodFleet(m.ships)) return bad(); const ships = [...s.ships] as Sea["ships"], ready: [boolean, boolean] = [...s.ready]; ships[seat] = m.ships.map(({ i, v, n }) => ({ i, v: !!v, n })); ready[seat] = true; return { ...s, ships, ready, t: ready[0] && ready[1] ? (rnd() < 0.5 ? 0 : 1) : s.t }; }
    if (seat !== s.t || !("i" in m) || s.at[1 - seat][m.i] !== "0") return bad(); const hit = s.ships[1 - seat]!.some((x) => cells(x).includes(m.i)), at = [...s.at] as [string, string], a = at[1 - seat]; at[1 - seat] = a.slice(0, m.i) + (hit ? 2 : 1) + a.slice(m.i + 1);
    const end = s.ships[1 - seat]!.every((x) => sunk(x, at[1 - seat])); return { ...s, at, l: { s: 1 - seat, i: m.i }, t: end || (hit && s.again) ? s.t : ((1 - s.t) as 0 | 1), end };
  },
  over: (s) => (s.end ? { win: [s.t], why: "fleet" } : null),
  view(s, seat) { if (s.end) return s; return { ...s, ships: s.ships.map((l, i) => (i === seat || !l ? l : l.filter((x) => sunk(x, s.at[i])))) as Sea["ships"] }; },
  bot(s, seat, level, rnd) {
    if (!s.ready[seat]) return { ships: anyFleet(rnd) }; const at = s.at[1 - seat], free = [...at].flatMap((c, i) => (c === "0" ? [i] : [])); if (level === 1 && rnd() < 0.5) return { i: pick(free, rnd) };
    // Only what a person could know too: shots, and which ships have sunk.
    const down = s.ships[1 - seat]!.filter((x) => sunk(x, at)), gone = new Set(down.flatMap(cells)), left = FLEET.slice(); down.forEach((x) => left.splice(left.indexOf(x.n), 1)); const w = Array(100).fill(0), open = [...at].some((c, i) => c === "2" && !gone.has(i));
    for (const n of left) for (let i = 0; i < 100; i++) for (const v of [false, true]) { const q = { i, v, n }; if (!fits(q)) continue; const c = cells(q); if (c.some((x) => at[x] === "1" || gone.has(x))) continue; const h = c.filter((x) => at[x] === "2").length; if (open && !h) continue; for (const x of c) if (at[x] === "0") w[x] += open ? 10 ** h : 1; }
    const top = Math.max(...free.map((i) => w[i])); return { i: pick(free.filter((i) => w[i] >= top * (level === 3 ? 1 : 0.7)), rnd) };
  },
};
