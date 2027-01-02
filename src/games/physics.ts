// Round things that slide, hit each other, bounce and fall into holes. Uses only + - * / and square roots, so that every browser and the server get exactly the same result.
export type Disc = { x: number; y: number; vx: number; vy: number; r: number; /** one divided by the mass */ w: number; on: boolean };
export type Field = { W: number; H: number; /** holes: where, and how close the middle has to come */ holes: [number, number, number][]; /** corners next to a hole that can be hit */ jaws: [number, number][]; /** true where a side is open */ gap?: (x: number, y: number) => boolean; slow: number; drag: number; e: number; wall: number; rub: number };
export type Clip = { /** positions, 60 times a second: x, y for each disc, and -1 when it is gone */ at: Float32Array[]; hits: { f: number; v: number; kind: "ball" | "wall" | "hole"; i: number }[] };
export type Hit = { pots: number[]; first: number; /** something touched a side after the first hit */ rail: boolean; ms: number; clip?: Clip };
export type Twist = { /** -1 pulls back, 1 follows */ follow: number; /** to the side, at the cushions */ side: number };
const DT = 1 / 480, sqrt = Math.sqrt;
/** Lets everything roll until it lies still. Changes the discs. */
export function roll(d: Disc[], f: Field, twist?: Twist, film = false): Hit {
  const n = d.length, pots: number[] = [], clip: Clip | undefined = film ? { at: [], hits: [] } : undefined; let first = -1, rail = false, step = 0, side = twist?.side ?? 0; const shoot = () => { const a = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a[i * 2] = d[i].on ? d[i].x : -1; a[i * 2 + 1] = d[i].on ? d[i].y : -1; } clip!.at.push(a); }, heard = (kind: "ball" | "wall" | "hole", v: number, i: number) => { if (clip && v > 4) clip.hits.push({ f: clip.at.length, v, kind, i }); };
  if (clip) shoot();
  for (; step < 480 * 22; step++) {
    let busy = false;
    for (let i = 0; i < n; i++) { const a = d[i]; if (!a.on || (a.vx === 0 && a.vy === 0)) continue; const v = sqrt(a.vx * a.vx + a.vy * a.vy), less = (f.slow + f.drag * v) * DT; if (v <= less || v < 0.6) { a.vx = a.vy = 0; continue; } busy = true; const k = (v - less) / v; a.vx *= k; a.vy *= k; a.x += a.vx * DT; a.y += a.vy * DT; }
    if (!busy) break;
    for (let i = 0; i < n; i++) { const a = d[i]; if (!a.on) continue; for (let j = i + 1; j < n; j++) { const b = d[j]; if (!b.on) continue; const dx = b.x - a.x, R = a.r + b.r; if (dx > R || dx < -R) continue; const dy = b.y - a.y; if (dy > R || dy < -R) continue; const q = dx * dx + dy * dy; if (q >= R * R || q === 0) continue;
        const l = sqrt(q), nx = dx / l, ny = dy / l, over = (R - l) / (a.w + b.w); a.x -= nx * over * a.w; a.y -= ny * over * a.w; b.x += nx * over * b.w; b.y += ny * over * b.w; const v = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny; if (v <= 0) continue; const px = a.vx, py = a.vy, p = ((1 + f.e) * v) / (a.w + b.w); a.vx -= p * a.w * nx; a.vy -= p * a.w * ny; b.vx += p * b.w * nx; b.vy += p * b.w * ny; heard("ball", v, j);
        if (i === 0 && first < 0) { first = j; if (twist?.follow) { const k = twist.follow * 0.5; a.vx += px * k * (nx * nx * 0.5 + 0.5); a.vy += py * k * (ny * ny * 0.5 + 0.5); } } } }
    for (let i = 0; i < n; i++) { const a = d[i]; if (!a.on) continue; let hole = false; for (const h of f.holes) { const dx = a.x - h[0], dy = a.y - h[1]; if (dx * dx + dy * dy < h[2] * h[2]) { hole = true; break; } } if (!hole && (a.x < -a.r || a.y < -a.r || a.x > f.W + a.r || a.y > f.H + a.r)) hole = true;
      if (hole) { heard("hole", sqrt(a.vx * a.vx + a.vy * a.vy) + 5, i); a.on = false; a.vx = a.vy = 0; pots.push(i); continue; } if (f.gap?.(a.x, a.y)) { for (const [x, y] of f.jaws) { const dx = a.x - x, dy = a.y - y, q = dx * dx + dy * dy; if (q >= a.r * a.r || q === 0) continue; const l = sqrt(q), nx = dx / l, ny = dy / l, v = a.vx * nx + a.vy * ny; a.x = x + nx * a.r; a.y = y + ny * a.r; if (v < 0) { a.vx -= (1 + f.wall) * v * nx; a.vy -= (1 + f.wall) * v * ny; heard("wall", -v, i); if (first >= 0) rail = true; } } continue; }
      const turnX = a.x < a.r ? 1 : a.x > f.W - a.r ? -1 : 0, turnY = a.y < a.r ? 1 : a.y > f.H - a.r ? -1 : 0;
      if (turnX) { a.x = turnX > 0 ? a.r : f.W - a.r; if (a.vx * turnX < 0) { const v = -a.vx * turnX; heard("wall", v, i); a.vx = turnX * v * f.wall; a.vy *= f.rub; if (i === 0 && side) { a.vy += turnX * side * v * 0.45; side *= 0.5; } if (first >= 0) rail = true; } }
      if (turnY) { a.y = turnY > 0 ? a.r : f.H - a.r; if (a.vy * turnY < 0) { const v = -a.vy * turnY; heard("wall", v, i); a.vy = turnY * v * f.wall; a.vx *= f.rub; if (i === 0 && side) { a.vx -= turnY * side * v * 0.45; side *= 0.5; } if (first >= 0) rail = true; } } }
    if (clip && step % 8 === 7) shoot();
  }
  if (clip) shoot(); return { pots, first, rail, ms: Math.round((step / 480) * 1000), clip };
}
export const fix = (x: number) => Math.round(x * 1000) / 1000;
/** A direction as sent by a player, made exactly one long. */
export function dir(d: unknown): [number, number] { const [x, y] = Array.isArray(d) ? d : [], l = typeof x === "number" && typeof y === "number" ? sqrt(x * x + y * y) : NaN; if (!(l > 1e-6 && l < 1e6)) throw new Error("not_allowed"); return [x / l, y / l]; }
export const inside = (x: unknown, a: number, b: number): number => { if (typeof x !== "number" || !(x >= a && x <= b)) throw new Error("not_allowed"); return x; };
