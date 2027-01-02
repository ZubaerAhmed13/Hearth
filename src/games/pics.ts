// Pictures of the pieces, boards and things. All of them are our own 3D models (see art/), rendered once.
const all = import.meta.glob<string>("./art/*.webp", { eager: true, query: "?url", import: "default" });
export const PIC: Record<string, string> = Object.fromEntries(Object.entries(all).map(([k, v]) => [k.slice(6, -5), v]));
const ready = new Map<string, HTMLImageElement>();
/** A picture for a canvas. Until it is there you get null, and `then` is called once it is. */
export function pic(n: string, then: () => void): HTMLImageElement | null { let i = ready.get(n); if (!i) { i = new Image(); i.decoding = "async"; i.src = PIC[n]; ready.set(n, i); } if (i.complete && i.naturalWidth) return i; i.addEventListener("load", then, { once: true }); return null; }
