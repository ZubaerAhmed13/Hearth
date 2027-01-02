// Who plays whom in a tournament, and who is ahead. Only arithmetic, so it can be tested on its own.
import type { Rnd } from "./types";
import { shuffle } from "./types";
export type Kind = "ko" | "all" | "swiss";
/** a and b are numbers of people; null while not known yet. */
export type Duel = { r: number; a: number | null; b: number | null; /** nobody on the other side: goes through without playing */ free?: boolean; state: "wait" | "play" | "done"; /** 0 for a, 1 for b, null for a draw */ win?: 0 | 1 | null; why?: string; table?: string; /** where the winner goes on: which duel, and on which side */ to?: [number, 0 | 1]; /** the loser of a semi-final plays for the third place */ lost?: [number, 0 | 1]; third?: boolean; at?: number };
export const KINDS: Record<Kind, [name: string, text: string]> = { ko: ["Knockout", "Whoever loses is out. Two are left for the final."], all: ["Everyone meets everyone", "Every pair plays once. Most points win."], swiss: ["Short league", "A few rounds against people who are as far as you. Nobody is out."] };
export const roundsOf = (kind: Kind, n: number) => (kind === "ko" ? Math.ceil(Math.log2(Math.max(2, n))) : kind === "all" ? (n % 2 ? n : n - 1) : Math.min(n - 1, Math.max(3, Math.ceil(Math.log2(n)))));
const seeds = (n: number): number[] => { let l = [0]; while (l.length < n) { const m = l.length * 2; l = l.flatMap((x) => [x, m - 1 - x]); } return l; };
/** The first plan. In a knockout all duels are there from the start; otherwise the rounds are added one by one. */
export function draw(kind: Kind, n: number, rnd: Rnd): Duel[] {
  const who = shuffle([...Array(n).keys()], rnd); if (kind === "all") { const l: (number | null)[] = n % 2 ? [...who, null] : who, m = l.length, out: Duel[] = []; for (let r = 0; r < m - 1; r++) { for (let i = 0; i < m / 2; i++) { const x = l[i], y = l[m - 1 - i], [a, b] = r % 2 ? [y, x] : [x, y]; if (a !== null && b !== null) out.push({ r, a, b, state: "wait" }); } l.splice(1, 0, l.pop()!); } return out; }
  if (kind === "swiss") return pair(n, [], 0, rnd); const size = 2 ** Math.ceil(Math.log2(Math.max(2, n))), order = seeds(size), out: Duel[] = [], R = Math.log2(size); let first = 0;
  for (let r = 0; r < R; r++) { const many = size / 2 ** (r + 1); for (let i = 0; i < many; i++) out.push({ r, a: null, b: null, state: "wait", ...(r < R - 1 ? { to: [first + many + Math.floor(i / 2), (i % 2) as 0 | 1] as [number, 0 | 1] } : {}) }); first += many; }
  for (let i = 0; i < size / 2; i++) { const a = who[order[i * 2]] ?? null, b = who[order[i * 2 + 1]] ?? null; out[i].a = a; out[i].b = b; if (a === null || b === null) Object.assign(out[i], { free: true, state: "done", win: a === null ? 1 : 0 }); } if (n > 3 && R > 1) { const third = out.length, semi = third - 3; out.push({ r: R - 1, a: null, b: null, state: "wait", third: true }); out[semi].lost = [third, 0]; out[semi + 1].lost = [third, 1]; }
  return out.filter(() => true).reduce((l, d, i) => (d.free ? forward(l, i) : l), out);
}
const won = (d: Duel) => (d.win === 0 ? d.a : d.win === 1 ? d.b : null), lostBy = (d: Duel) => (d.win === 0 ? d.b : d.win === 1 ? d.a : null);
function forward(l: Duel[], i: number): Duel[] { const d = l[i], out = l.map((x) => ({ ...x })), put = (to: [number, 0 | 1] | undefined, who: number | null) => { if (to && who !== null) out[to[0]][to[1] ? "b" : "a"] = who; }; put(d.to, won(d)); put(d.lost, lostBy(d)); return out; }
/** Writes down a result and moves people on. */
export function settle(l: Duel[], i: number, win: 0 | 1 | null, why: string): Duel[] { const out = l.map((d, j) => (j === i ? { ...d, state: "done" as const, win, why } : d)); return forward(out, i); }
export type Line = { i: number; played: number; won: number; drawn: number; lost: number; pts: number; /** the points of everyone who was beaten, and half of those who were held: this decides when points are equal */ foes: number; place: number };
/** The table. Two points for a win and one for a draw. */
export function table(kind: Kind, n: number, l: Duel[]): Line[] {
  const t: Line[] = Array.from({ length: n }, (_, i) => ({ i, played: 0, won: 0, drawn: 0, lost: 0, pts: 0, foes: 0, place: 0 })), met: [number, number, number | null][] = []; for (const d of l) { if (d.state !== "done") continue; if (d.free) { const w = won(d); if (kind !== "ko" && w !== null) { t[w].won++; t[w].pts += 2; } continue; } if (d.a === null || d.b === null) continue; const A = t[d.a], B = t[d.b]; met.push([d.a, d.b, d.win ?? null]); A.played++; B.played++; if (d.win === null || d.win === undefined) { A.drawn++; B.drawn++; A.pts++; B.pts++; } else { const [w, x] = d.win ? [B, A] : [A, B]; w.won++; w.pts += 2; x.lost++; } } for (const [a, b, w] of met) { if (w === 0) t[a].foes += t[b].pts; else if (w === 1) t[b].foes += t[a].pts; else { t[a].foes += t[b].pts / 2; t[b].foes += t[a].pts / 2; } }
  if (kind === "ko") { const R = Math.max(...l.map((d) => d.r)), far = new Map<number, number>(); for (const d of l) { if (d.third) { if (d.state === "done") { const w = won(d), x = lostBy(d); if (w !== null) far.set(w, R + 0.4); if (x !== null) far.set(x, R + 0.2); } continue; } for (const w of [d.a, d.b]) if (w !== null) far.set(w, Math.max(far.get(w) ?? 0, d.r)); if (d.r === R && d.state === "done" && won(d) !== null) { far.set(won(d)!, R + 2); far.set(lostBy(d)!, R + 1); } } return place(t.sort((x, y) => (far.get(y.i) ?? -1) - (far.get(x.i) ?? -1)), (x, y) => far.get(x.i) === far.get(y.i)); }
  const duel = (x: Line, y: Line) => { let s = 0; for (const d of l) if (d.state === "done" && !d.free) { if (d.a === x.i && d.b === y.i) s += d.win === 0 ? 1 : d.win === 1 ? -1 : 0; if (d.b === x.i && d.a === y.i) s += d.win === 1 ? 1 : d.win === 0 ? -1 : 0; } return s; };
  const cmp = (x: Line, y: Line) => y.pts - x.pts || y.won - x.won || -duel(x, y) || y.foes - x.foes; return place(t.sort((x, y) => cmp(x, y) || x.i - y.i), (x, y) => cmp(x, y) === 0);
}
const place = (t: Line[], same: (a: Line, b: Line) => boolean) => t.map((x, i) => x).reduce<Line[]>((o, x, i) => [...o, { ...x, place: i && same(t[i - 1], x) ? o[i - 1].place : i + 1 }], []);
/** The next round of a short league: people with about the same points, who have not met yet. */
export function pair(n: number, l: Duel[], r: number, rnd: Rnd): Duel[] {
  const met = new Set(l.flatMap((d) => (d.a !== null && d.b !== null ? [`${d.a}.${d.b}`, `${d.b}.${d.a}`] : []))), rested = new Set(l.filter((d) => d.free).map((d) => d.a)), t = r ? table("swiss", n, l).map((x) => x.i) : shuffle([...Array(n).keys()], rnd), out: Duel[] = []; let left = [...t];
  if (n % 2) { const i = [...left].reverse().find((x) => !rested.has(x)) ?? left[left.length - 1]; left = left.filter((x) => x !== i); out.push({ r, a: i, b: null, free: true, state: "done", win: 0 }); }
  const first = new Map<number, number>(); for (const d of l) if (d.a !== null) first.set(d.a, (first.get(d.a) ?? 0) + 1); const go = (rest: number[], strict: boolean): [number, number][] | null => { if (!rest.length) return []; const [x, ...o] = rest; for (const y of o) { if (strict && met.has(`${x}.${y}`)) continue; const q = go(o.filter((z) => z !== y), strict); if (q) return [[x, y], ...q]; } return null; };
  for (const [x, y] of go(left, true) ?? go(left, false)!) { const [a, b] = (first.get(x) ?? 0) > (first.get(y) ?? 0) ? [y, x] : [x, y]; out.push({ r, a, b, state: "wait" }); } return out;
}
/** What to do next: which duels can start, whether a round has to be added, or whether it is over. */
export function step(kind: Kind, n: number, l: Duel[]): { start: number[]; more: boolean; over: boolean } {
  const open = l.filter((d) => d.state !== "done"); if (!open.length) { const last = Math.max(-1, ...l.map((d) => d.r)); return kind === "swiss" && last + 1 < roundsOf("swiss", n) ? { start: [], more: true, over: false } : { start: [], more: false, over: true }; }
  const now = Math.min(...open.map((d) => d.r)); return { start: l.flatMap((d, i) => (d.state === "wait" && d.a !== null && d.b !== null && (kind === "ko" || d.r === now) ? [i] : [])), more: false, over: false };
}
export const roundName = (kind: Kind, r: number, all: number, third?: boolean) => (third ? "For third place" : kind !== "ko" ? `Round ${r + 1}` : ["Final", "Semi-finals", "Quarter-finals", "Last 16", "Last 32"][all - 1 - r] ?? `Round ${r + 1}`);
