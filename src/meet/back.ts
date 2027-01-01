// Backgrounds for the camera. A small network that runs on this device finds the person; the picture never leaves it for that.
export type Effect = { track: MediaStreamTrack; set: (name: string) => void; stop: () => void };
export const BACKS: [key: string, name: string][] = [["", "None"], ["blur", "Blur"], ["blur2", "Strong blur"], ["dusk", "Evening hills"], ["room", "Study"], ["leaf", "Garden"], ["wave", "Sea"], ["plain", "Warm wall"]];
/** Steady beat for drawing, also in the background. */
export function beat(ms: number, f: () => void): () => void { const w = new Worker("/tick.js"); w.onmessage = f; w.postMessage(ms); return () => w.terminate(); }

const grad = (c: CanvasRenderingContext2D, h: number, ...s: string[]) => { const g = c.createLinearGradient(0, 0, 0, h); s.forEach((x, i) => g.addColorStop(i / (s.length - 1), x)); return g; };
const hill = (c: CanvasRenderingContext2D, w: number, h: number, y: number, a: number, p: number, col: string) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w; x += 8) c.lineTo(x, y + Math.sin(x / w * 5 + p) * a + Math.sin(x / w * 11 + p * 2) * a * 0.3); c.lineTo(w, h); c.fill(); };
/** Our own scenes, drawn here. */
export function scene(c: CanvasRenderingContext2D, w: number, h: number, k: string) {
  if (k === "dusk") { c.fillStyle = grad(c, h * 0.8, "#2b2a63", "#8d4f8c", "#f08a6b", "#ffd08a"); c.fillRect(0, 0, w, h); c.fillStyle = "#ffe7b0"; c.beginPath(); c.arc(w * 0.74, h * 0.5, h * 0.09, 0, 7); c.fill(); hill(c, w, h, h * 0.62, h * 0.05, 1, "#6d4a82"); hill(c, w, h, h * 0.72, h * 0.06, 3, "#473769"); hill(c, w, h, h * 0.85, h * 0.05, 5, "#2b2550"); }
  else if (k === "room") { c.fillStyle = grad(c, h, "#35586a", "#294756"); c.fillRect(0, 0, w, h); const cols = ["#e8b04a", "#d9694f", "#f1e3c6", "#7fb3a6", "#b65a77", "#4f7fae"]; for (const y of [0.3, 0.56]) { c.fillStyle = "#8a5f3c"; c.fillRect(w * 0.55, h * y, w * 0.4, h * 0.022); let x = w * 0.57; for (let i = 0; x < w * 0.9; i++) { const bw = w * (0.011 + ((i * 7) % 5) * 0.003), bh = h * (0.12 + ((i * 5) % 4) * 0.014); c.fillStyle = cols[(i * 3 + (y > 0.4 ? 2 : 0)) % cols.length]; c.fillRect(x, h * y - bh, bw, bh); x += bw + 2; if (i % 7 === 6) x += w * 0.03; } } c.fillStyle = "#f6e6c0"; c.fillRect(w * 0.1, h * 0.14, w * 0.2, h * 0.34); c.fillStyle = "#35586a"; c.fillRect(w * 0.115, h * 0.166, w * 0.17, h * 0.288); c.fillStyle = "#e8b04a"; c.beginPath(); c.arc(w * 0.2, h * 0.31, h * 0.07, 0, 7); c.fill(); }
  else if (k === "leaf") { c.fillStyle = grad(c, h, "#dff0cf", "#a9d39a"); c.fillRect(0, 0, w, h); for (let i = 0; i < 46; i++) { const x = ((i * 137.5) % 100) / 100 * w, y = ((i * 61.8) % 100) / 100 * h, r = h * (0.06 + (i % 5) * 0.02); c.save(); c.translate(x, y); c.rotate(i * 0.9); c.fillStyle = ["#4f9a5b", "#6fb36a", "#2f7d50", "#8cc67a"][i % 4]; c.beginPath(); c.ellipse(0, 0, r, r * 0.42, 0, 0, 7); c.fill(); c.strokeStyle = "rgb(255 255 255 / .25)"; c.lineWidth = 2; c.beginPath(); c.moveTo(-r, 0); c.lineTo(r, 0); c.stroke(); c.restore(); } }
  else if (k === "wave") { c.fillStyle = grad(c, h * 0.55, "#bfe6f5", "#f3fbff"); c.fillRect(0, 0, w, h); ["#4fb0c9", "#3595b5", "#257a9e", "#1b6187"].forEach((x, i) => hill(c, w, h, h * (0.5 + i * 0.11), h * 0.018, i * 2, x)); }
  else { const g = c.createRadialGradient(w * 0.3, h * 0.25, 0, w * 0.3, h * 0.25, w * 0.9); g.addColorStop(0, "#ffe2ac"); g.addColorStop(1, "#c98a5a"); c.fillStyle = g; c.fillRect(0, 0, w, h); }
}

let lib: Promise<any> | null = null;
const load = () => (lib ??= new Promise((ok, bad) => { const s = document.createElement("script"); s.src = "/seg/selfie_segmentation.js"; s.onload = () => ok((window as any).SelfieSegmentation); s.onerror = () => { lib = null; bad(new Error("load")); }; document.head.append(s); }));

export async function effect(lens: MediaStreamTrack, name: string, slow: () => void): Promise<Effect> {
  const Seg = await load(), seg = new Seg({ locateFile: (f: string) => `/seg/${f}` }); seg.setOptions({ modelSelection: 1, selfieMode: false });
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.srcObject = new MediaStream([lens]); await v.play().catch(() => {});
  const small = matchMedia("(pointer: coarse)").matches ? 640 : 960, can = document.createElement("canvas"), c = can.getContext("2d")!, wall = document.createElement("canvas"), soft = document.createElement("canvas");
  let key = name, drawn = "", busy = false, over = false, good = 0, cost = 0, free = 0; const filters = "filter" in c;
  const size = () => { const r = v.videoWidth / v.videoHeight || 16 / 9, w = Math.min(small, v.videoWidth || small) & ~1, h = Math.round(w / r) & ~1; if (can.width !== w || can.height !== h) { can.width = w; can.height = h; drawn = ""; } };
  const paint = (r: any) => {
    const w = can.width, h = can.height; c.save(); c.clearRect(0, 0, w, h); if (filters) c.filter = "blur(3px)"; c.drawImage(r.segmentationMask, 0, 0, w, h); if (filters) c.filter = "none";
    c.globalCompositeOperation = "source-in"; c.drawImage(r.image, 0, 0, w, h); c.globalCompositeOperation = "destination-over";
    if (key.startsWith("blur")) { const q = key === "blur2" ? 24 : 12; soft.width = Math.max(8, Math.round(w / q)); soft.height = Math.max(8, Math.round(h / q)); const sc = soft.getContext("2d")!; sc.imageSmoothingQuality = "high"; sc.drawImage(r.image, 0, 0, soft.width, soft.height); if (filters) c.filter = `blur(${q / 2}px)`; c.imageSmoothingQuality = "high"; c.drawImage(soft, -q, -q, w + 2 * q, h + 2 * q); }
    else { if (drawn !== key) { wall.width = w; wall.height = h; scene(wall.getContext("2d")!, w, h, key); drawn = key; } c.drawImage(wall, 0, 0); }
    c.restore(); good++;
  };
  seg.onResults(paint); size();
  // On a slow device it works less often, so that the meeting itself stays smooth. If that isn't enough, it gives up.
  const once = async () => {
    const t = performance.now(); if (busy || over || v.readyState < 2 || t < free) return; busy = true;
    try { size(); await seg.send({ image: v }); } finally { busy = false; const e = performance.now(), d = e - t; cost = cost ? cost * 0.85 + d * 0.15 : d; free = e + Math.max(0, d * 0.7 - 12); if (good > 12 && cost > 400 && !over) slow(); }
  };
  const end = () => { if (over) return; over = true; stop(); setTimeout(() => seg.close?.(), 300); v.srcObject = null; out.getTracks().forEach((t) => t.stop()); };
  const out = can.captureStream(24); let stop = () => {};
  // The first picture takes a moment. If none comes, the device can't do it.
  const t0 = Date.now(); while (!good && Date.now() - t0 < 15_000) { await once(); await new Promise((r) => setTimeout(r, 50)); }
  if (!good) { end(); throw new Error("no picture"); }
  stop = beat(42, () => void once().catch(() => {}));
  return { track: out.getVideoTracks()[0], set: (k) => { key = k; }, stop: end };
}
