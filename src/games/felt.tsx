// What pool and carrom share: a sharp canvas, the film of a shot, and where a ball would touch something first.
import { type PointerEvent, useEffect, useRef, useState } from "react";
import type { Clip } from "./physics";
import { sfx } from "./sound";
export type V = [number, number]; export const TAU = Math.PI * 2;
/** Where a touch is on this thing, also when the whole game is turned on its side (see turn.ts). */
export const local = (e: PointerEvent, el: Element = e.currentTarget): V => { const b = el.getBoundingClientRect(); return el.closest(".sideways") ? [e.clientY - b.top, b.right - e.clientX] : [e.clientX - b.left, e.clientY - b.top]; };
/** A canvas that is as sharp as the screen and knows how big it is. */
export function useCanvas(draw: (x: CanvasRenderingContext2D, w: number, h: number, k: number) => void, deps: unknown[]) {
  const box = useRef<HTMLDivElement>(null), ref = useRef<HTMLCanvasElement>(null), [size, setSize] = useState<[number, number]>([0, 0]), f = useRef(draw); f.current = draw;
  useEffect(() => { const e = box.current; if (!e) return; const go = () => setSize([e.clientWidth, e.clientHeight]); go(); const o = new ResizeObserver(go); o.observe(e); return () => o.disconnect(); }, []);
  const redraw = () => { const c = ref.current, [w, h] = size; if (!c || !w || !h) return; const k = Math.min(3, window.devicePixelRatio || 1); if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); } const x = c.getContext("2d")!; x.setTransform(k, 0, 0, k, 0, 0); x.clearRect(0, 0, w, h); f.current(x, w, h, k); };
  const again = useRef(redraw); again.current = redraw; useEffect(() => { redraw(); }, [...deps, size]); return { box, ref, size, redraw: again };
}
const SAY = { pool: { ball: "clack", wall: "cush", hole: "pocket" }, carrom: { ball: "wood", wall: "frame", hole: "net" } } as const;
/** Plays a film, 60 pictures a second, however fast the screen is. */
export function useFilm(of: "pool" | "carrom", k: number, make: () => { clip: Clip; lead: number } | null, each: (f: number, clip: Clip | null) => void, still: () => void) {
  const was = useRef<number | null>(null), [on, setOn] = useState(false); useEffect(() => { const first = was.current === null || was.current === k; was.current = k; if (first) return still(); const m = make(); if (!m) return still(); let id = 0, done = -1; const t0 = performance.now(), { clip, lead } = m; setOn(true);
    const go = (t: number) => { const f = ((t - t0 - lead) / 1000) * 60; for (const h of clip.hits) if (h.f > done && h.f <= f) { const q = Math.min(1, h.v / 300); if (q > 0.02) { const x = clip.at[Math.min(h.f, clip.at.length - 1)][h.i * 2], pan = of === "pool" && x >= 0 && innerWidth > innerHeight ? (x / 254 - 0.5) * 0.9 : 0; sfx(SAY[of][h.kind], h.kind === "hole" ? 1 : Math.min(1, 0.06 + q * 1.15) * (h.kind === "wall" ? 0.8 : 0.99), pan); } } done = Math.max(done, f); if (f >= clip.at.length - 1) { setOn(false); still(); return; } each(f, clip); id = requestAnimationFrame(go); }; id = requestAnimationFrame(go); return () => { cancelAnimationFrame(id); setOn(false); }; }, [k]); return on;
}
export const mix = (a: Float32Array, b: Float32Array, i: number, t: number): V | null => (a[i * 2] === -1 && a[i * 2 + 1] === -1 ? null : b[i * 2] === -1 && b[i * 2 + 1] === -1 ? [a[i * 2], a[i * 2 + 1]] : [a[i * 2] + (b[i * 2] - a[i * 2]) * t, a[i * 2 + 1] + (b[i * 2 + 1] - a[i * 2 + 1]) * t]);
/** Where a ball going this way touches something first. */
export function ray(from: V, d: V, list: (V | null)[], R: number, lo: V, hi: V): { at: V; i: number; n?: V } { let far = Infinity, hit = -1, n: V | undefined; list.forEach((p, i) => { if (!p) return; const x = p[0] - from[0], y = p[1] - from[1], t = x * d[0] + y * d[1]; if (t <= 0) return; const q = x * x + y * y - t * t; if (q >= R * R) return; const s = t - Math.sqrt(R * R - q); if (s > 0 && s < far) { far = s; hit = i; } }); for (const k of [0, 1] as const) if (d[k]) { const s = ((d[k] > 0 ? hi[k] : lo[k]) - from[k]) / d[k]; if (s < far) { far = s; hit = -1; } } const at: V = [from[0] + d[0] * far, from[1] + d[1] * far]; if (hit >= 0) { const p = list[hit]!; n = [(p[0] - at[0]) / R, (p[1] - at[1]) / R]; } return { at, i: hit, n }; }
export const dash = (x: CanvasRenderingContext2D, a: V, b: V, w = 1.6, l = [6, 5]) => { x.setLineDash(l); x.lineWidth = w; x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.stroke(); x.setLineDash([]); };
export const turned = (d: V, deg: number): V => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [d[0] * c - d[1] * s, d[0] * s + d[1] * c]; };
