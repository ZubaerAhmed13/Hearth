// Bowling with ten pins, for two to six. Strikes and spares count as everywhere.
import { fix, inside } from "./physics";
import { type Rnd, type Rules, bad } from "./types";
/** In centimetres: the lane is 105 wide, and the first pin stands 1830 away from the line. */
export const WIDE = 105, FAR = 1830, BALL = 10.9, PIN = 6.05;
export type Throw = { /** where the ball starts, from the middle */ x: number; /** how far it goes to the side on its way, without the curve */ a: number; /** 1 to 1000 */ p: number; /** the curve, -1 to 1 */ h: number };
export type Bowling = { n: number; out: boolean[]; rolls: number[][][]; frames: number; f: number; t: number; /** which pins still stand */ up: boolean[]; l?: { s: number; f: number; shot: Throw; was: boolean[]; down: number; gutter: boolean; ms: number }; k: number };
export const PINS: [number, number][] = [[0, 0], [-15.25, 26.4], [15.25, 26.4], [-30.5, 52.8], [0, 52.8], [30.5, 52.8], [-45.75, 79.2], [-15.25, 79.2], [15.25, 79.2], [45.75, 79.2]];
export type Reel = { /** x, y of the ball and then x, y and how far it fell, 0 to 1, of each pin */ at: Float32Array[]; hits: { f: number; v: number }[]; gutter: number };
/** Lets a ball go. The same numbers always bring the same result. */
export function bowl(m: Throw, was: boolean[], film = false): { up: boolean[]; gutter: boolean; ms: number; reel?: Reel } {
  const DT = 1 / 480, v = 560 + (m.p / 1000) * 420, pin = PINS.map(([x, y], i) => ({ x, y: FAR + y, vx: 0, vy: 0, on: was[i], hit: false, fall: 0 })), ball = { x: m.x, y: 0, vx: (m.a * v) / FAR, vy: v }, reel: Reel | undefined = film ? { at: [], hits: [], gutter: -1 } : undefined; let gutter = false, step = 0, end = -1;
  const shoot = () => { const a = new Float32Array(32); a[0] = ball.x; a[1] = ball.y; pin.forEach((p, i) => { a[2 + i * 3] = p.on ? p.x : 999; a[3 + i * 3] = p.y; a[4 + i * 3] = p.fall; }); reel!.at.push(a); }, touch = (p: number) => { if (reel) reel.hits.push({ f: reel.at.length, v: p }); }; if (reel) shoot();
  for (; step < 480 * 9; step++) {
    if (!gutter && ball.y > FAR * 0.42 && ball.y < FAR) ball.vx -= m.h * 46 * DT * (v / 700); ball.x += ball.vx * DT; ball.y += ball.vy * DT; if (!gutter && ball.y < FAR + 70 && (ball.x < -WIDE / 2 || ball.x > WIDE / 2)) { gutter = true; ball.vx = 0; ball.x = ball.x < 0 ? -WIDE / 2 - 12 : WIDE / 2 + 12; if (reel) reel.gutter = reel.at.length; }
    if (ball.y > FAR + 190 && end < 0) end = step; if (end >= 0 && (step > end + 480 * 1.1 || ball.y > FAR + 900)) break;
    if (ball.y > FAR - 60) {
      if (!gutter) for (const p of pin) { if (!p.on) continue; const R = BALL + PIN, dx = p.x - ball.x, dy = p.y - ball.y, q = dx * dx + dy * dy; if (q >= R * R || q === 0) continue; const l = Math.sqrt(q), nx = dx / l, ny = dy / l, rel = (ball.vx - p.vx) * nx + (ball.vy - p.vy) * ny; p.x = ball.x + nx * R; p.y = ball.y + ny * R; if (rel <= 0) continue; const J = (1.5 * rel) / (1 / 6.6 + 1 / 1.55); ball.vx -= (J / 6.6) * nx; ball.vy -= (J / 6.6) * ny; p.vx += (J / 1.55) * nx; p.vy += (J / 1.55) * ny; p.hit = true; touch(rel); }
      for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) { const a = pin[i], b = pin[j]; if (!a.on || !b.on || (!a.hit && !b.hit)) continue; /* a falling pin sweeps more room than a standing one */ const R = PIN * 2 + (a.hit && b.hit ? 0 : 2 * Math.min(1, (a.hit ? a.fall : b.fall) * 3)), dx = b.x - a.x, dy = b.y - a.y, q = dx * dx + dy * dy; if (q >= R * R || q === 0) continue; const l = Math.sqrt(q), nx = dx / l, ny = dy / l, rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny; if (rel <= 0) continue; const p = 0.75 * rel; a.vx -= p * nx; a.vy -= p * ny; b.vx += p * nx; b.vy += p * ny; if (rel > 28) { if (!a.hit || !b.hit) touch(rel); a.hit = b.hit = true; } }
      for (const p of pin) { if (!p.on || !p.hit) continue; const s = Math.sqrt(p.vx * p.vx + p.vy * p.vy), less = 260 * DT; if (s > less) { const k = (s - less) / s; p.vx *= k; p.vy *= k; p.x += p.vx * DT; p.y += p.vy * DT; } else p.vx = p.vy = 0; p.fall = Math.min(1, p.fall + DT * (2.2 + s / 130)); if (p.x < -WIDE / 2 - 20 || p.x > WIDE / 2 + 20) { p.vx *= -0.35; p.x = p.x < 0 ? -WIDE / 2 - 20 : WIDE / 2 + 20; } }
    }
    if (reel && step % 8 === 7) shoot();
  }
  if (reel) shoot(); return { up: pin.map((p) => p.on && !p.hit), gutter, ms: Math.round((step / 480) * 1000), reel };
}
/** The points after each frame, or null while they can't be known yet. */
export function tally(r: number[][], frames: number): (number | null)[] { const all = r.flat(), out: (number | null)[] = []; let i = 0, sum = 0; for (let f = 0; f < frames; f++) { const x = r[f]; if (!x?.length) { out.push(null); continue; } const need = x[0] === 10 ? 3 : (x[0] ?? 0) + (x[1] ?? 0) === 10 ? 3 : 2, got = f === frames - 1 ? x.slice(0, 3) : all.slice(i, i + need), full = f === frames - 1 ? x.length >= need || (x.length === 2 && need === 2) : got.length === need && (x.length === 2 || x[0] === 10); i += x.length; if (!full || out.includes(null)) { out.push(null); continue; } sum += got.reduce((a, b) => a + b, 0); out.push(sum); } return out; }
export const total = (r: number[][], frames: number) => { let t = 0; for (const x of tally(r, frames)) if (x !== null) t = x; return t; };
/** The points up to now, with what the open frames have for sure. */
export const sofar = (r: number[][], frames: number) => { const all = r.flat(); let i = 0, t = 0; r.forEach((x, f) => { const need = f === frames - 1 ? x.length : x[0] === 10 || (x[0] ?? 0) + (x[1] ?? 0) === 10 ? 3 : 2; for (const v of (f === frames - 1 ? x : all.slice(i, i + Math.max(need, x.length)))) t += v; i += x.length; }); return t; };
/** Every pin that fell, for a picture of who leads while bonuses are still open. */
const done = (x: number[] | undefined, last: boolean) => !!x && (last ? (x[0] === 10 || x[0] + x[1] === 10 ? x.length === 3 : x.length === 2) : x[0] === 10 || x.length === 2), ALL = Array(10).fill(true) as boolean[];
const advance = (s: Bowling): Bowling => { let t = s.t, f = s.f; do { t++; if (t === s.n) { t = 0; f++; } } while (s.out[t] && f < s.frames); return { ...s, t, f, up: ALL }; };
export const bowling: Rules<Bowling, Throw> = {
  id: "bowling", min: 2, max: 6, luck: true, opts: [{ key: "frames", name: "Frames", values: [[10, "10 frames"], [5, "5 frames"], [3, "3 frames"]] }], lasts: (s) => s.l?.ms ?? 0,
  start: (n, o) => ({ n, out: Array(n).fill(false), rolls: Array.from({ length: n }, () => []), frames: o.frames ?? 10, f: 0, t: 0, up: ALL, k: 0 }), turn: (s) => [s.t], list: (s, seat) => (seat === s.t && s.f < s.frames ? [{ x: 0, a: 0, p: 600, h: 0 }] : []),
  play(s, seat, m, rnd) {
    if (seat !== s.t || s.f >= s.frames || !m || typeof m !== "object") return bad(); const shaky = (by: number) => (rnd() + rnd() - 1) * by, shot: Throw = { x: fix(inside(m.x, -WIDE / 2 + BALL, WIDE / 2 - BALL)), a: fix(inside(m.a, -90, 90) + shaky(2.4)), p: Math.round(inside(m.p, 1, 1000)), h: fix(inside(m.h, -1, 1) + shaky(0.03)) };
    const r = bowl(shot, s.up), down = s.up.filter(Boolean).length - r.up.filter(Boolean).length, rolls = s.rolls.map((x, i) => (i === seat ? [...x.slice(0, s.f), [...(x[s.f] ?? []), down]] : x)), q: Bowling = { ...s, rolls, up: r.up, l: { s: seat, f: s.f, shot, was: s.up, down, gutter: r.gutter, ms: r.ms }, k: s.k + 1 }, last = s.f === s.frames - 1;
    if (done(rolls[seat][s.f], last)) return advance(q); return r.up.some(Boolean) ? q : { ...q, up: ALL };
  },
  over(s) { const a = s.out.flatMap((o, i) => (o ? [] : [i])); if (a.length === 1) return { win: a, why: "left" }; if (s.f < s.frames) return null; const v = s.rolls.map((r, i) => (s.out[i] ? -1 : total(r, s.frames))), top = Math.max(...v); return { win: v.flatMap((x, i) => (x === top ? [i] : [])), why: "pins" }; },
  quit(s, seat) { const q = { ...s, out: s.out.map((o, i) => o || i === seat), k: s.k + 1 }; delete q.l; return s.t === seat && q.out.some((o) => !o) ? advance(q) : q; },
  bot(s, _seat, level, rnd: Rnd) {
    const wide = [0, 30, 15, 6][level], err = (by: number) => (rnd() + rnd() - 1) * by, full = s.up.every(Boolean); if (level === 1 && full) return { x: 0, a: Math.max(-90, Math.min(90, err(46))), p: 500 + Math.floor(rnd() * 300), h: 0 };
    let best: Throw = { x: 20, a: -14, p: 700, h: 0 }, top = -1; for (let k = 0; k < [0, 5, 16, 34][level]; k++) { const m: Throw = { x: fix((rnd() - 0.5) * 80), a: 0, p: 550 + Math.floor(rnd() * 350), h: fix((rnd() - 0.5) * 1.6) }, left = PINS.filter((_, i) => s.up[i]), aim = left.length ? left[Math.floor(rnd() * left.length)][0] + (rnd() - 0.5) * 16 : 0; const t = (FAR * 0.58) / (560 + m.p * 0.42), curve = 0.5 * 46 * ((560 + m.p * 0.42) / 700) * t * t * m.h; m.a = fix(Math.max(-90, Math.min(90, aim - m.x + curve))); const d = s.up.filter(Boolean).length - bowl(m, s.up).up.filter(Boolean).length; if (d > top) { top = d; best = m; } } return { ...best, a: fix(Math.max(-90, Math.min(90, best.a + err(wide)))) };
  },
};
