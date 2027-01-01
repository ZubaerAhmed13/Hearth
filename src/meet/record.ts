// Records a meeting on this device. Only people who agreed are in it, and nothing is sent anywhere.
import { beat } from "./back";
import { type Call, type Person, near } from "./call";

export type Recorder = { stop: () => Promise<{ file: Blob; name: string } | null>; bytes: () => number };
const kind = () => ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
export const canRecord = () => typeof MediaRecorder !== "undefined" && !!kind();

export async function record(call: Call, title: string, full: () => void): Promise<Recorder> {
  const W = 1280, H = 720, can = document.createElement("canvas"); can.width = W; can.height = H; const c = can.getContext("2d")!, x = new AudioContext(), mix = x.createMediaStreamDestination(), type = kind();
  const ears = new Map<string, { t: MediaStreamTrack; n: MediaStreamAudioSourceNode }>(), eyes = new Map<string, { t: MediaStreamTrack; v: HTMLVideoElement }>();
  const hear = (id: string, t: MediaStreamTrack | null | undefined) => { const o = ears.get(id); if (o && o.t !== t) { o.n.disconnect(); ears.delete(id); } if (t && !ears.has(id)) { const n = x.createMediaStreamSource(new MediaStream([t])); n.connect(mix); ears.set(id, { t, n }); } };
  const see = (id: string, t: MediaStreamTrack | null | undefined) => { const o = eyes.get(id); if (o && o.t !== t) { o.v.srcObject = null; eyes.delete(id); } if (t && !eyes.has(id)) { const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.srcObject = new MediaStream([t]); v.play().catch(() => {}); eyes.set(id, { t, v }); } return eyes.get(id)?.v; };
  const box = (v: HTMLVideoElement, bx: number, by: number, w: number, h: number, all: boolean) => { const r = v.videoWidth / v.videoHeight; if (!r) return; const fit = all === r > w / h, dw = fit ? w : h * r, dh = fit ? w / r : h; c.save(); c.beginPath(); c.roundRect(bx, by, w, h, 14); c.clip(); c.drawImage(v, bx + (w - dw) / 2, by + (h - dh) / 2, dw, dh); c.restore(); };
  const tile = (p: Person, bx: number, by: number, w: number, h: number) => {
    const me = p.id === call.view.me, t = me ? call.own().video : p.video ? call.view.media[`${p.id}:v`]?.getVideoTracks()[0] : null, v = p.rok ? see(`${p.id}:v`, t) : (see(`${p.id}:v`, null), undefined);
    c.fillStyle = "#2a2840"; c.beginPath(); c.roundRect(bx, by, w, h, 14); c.fill(); if (v?.videoWidth) box(v, bx, by, w, h, false); else { c.fillStyle = "#e9e7f6"; c.font = `700 ${Math.min(w, h) * 0.3}px system-ui`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(p.rok ? [...p.name][0]?.toUpperCase() ?? "?" : "–", bx + w / 2, by + h / 2); }
    const s = p.rok ? p.name : "Not recorded"; c.font = "600 17px system-ui"; c.textAlign = "left"; c.textBaseline = "alphabetic"; const tw = Math.min(w - 20, c.measureText(s).width + 20); c.fillStyle = "rgb(19 17 31 / .75)"; c.beginPath(); c.roundRect(bx + 8, by + h - 36, tw, 28, 8); c.fill(); c.fillStyle = "#fff"; c.fillText(s, bx + 18, by + h - 16, tw - 20);
    if (p.talk) { c.strokeStyle = "#ffd23f"; c.lineWidth = 4; c.beginPath(); c.roundRect(bx + 2, by + 2, w - 4, h - 4, 13); c.stroke(); }
  };
  const draw = () => {
    const v = call.view, all = near(v), ids = new Set(all.map((p) => p.id)); c.fillStyle = "#13111f"; c.fillRect(0, 0, W, H);
    for (const p of all) hear(p.id, !p.rok ? null : p.id === v.me ? call.own().audio : v.media[`${p.id}:a`]?.getAudioTracks()[0]); for (const k of ears.keys()) if (!ids.has(k)) hear(k, null); for (const k of eyes.keys()) if (!ids.has(k.split(":")[0])) see(k, null);
    const s = all.find((p) => p.screen && p.rok && (p.id === v.me || v.media[`${p.id}:s`])), st = s && see(`${s.id}:s`, (s.id === v.me ? v.screenStream : v.media[`${s.id}:s`])?.getVideoTracks()[0]), g = 8;
    if (st) { box(st, g, g, W - 236, H - 2 * g, true); const h = Math.min(160, (H - g) / all.length - g); all.forEach((p, i) => tile(p, W - 220, g + i * (h + g), 212, h)); }
    else { const k = Math.ceil(Math.sqrt(all.length)), rows = Math.ceil(all.length / k), w = (W - g) / k - g, h = (H - g) / rows - g; all.forEach((p, i) => { const row = Math.floor(i / k), left = all.length - row * k, off = left < k ? ((k - left) * (w + g)) / 2 : 0; tile(p, g + off + (i % k) * (w + g), g + row * (h + g), w, h); }); }
  };
  draw(); const stop = beat(66, draw), out = can.captureStream(15), rec = new MediaRecorder(new MediaStream([...out.getVideoTracks(), ...mix.stream.getAudioTracks()]), { mimeType: type, videoBitsPerSecond: 1_800_000, audioBitsPerSecond: 96_000 });
  // Long recordings go to this browser's own file store, so that they don't fill the memory.
  const parts: Blob[] = []; let n = 0, disk: any = null, file: any = null, queue: Promise<unknown> = Promise.resolve();
  try { const dir = await navigator.storage.getDirectory(); for await (const k of (dir as any).keys()) if (String(k).startsWith("rec-")) await dir.removeEntry(k).catch(() => {}); file = await dir.getFileHandle(`rec-${Date.now()}`, { create: true }); disk = await file.createWritable(); } catch { disk = file = null; }
  rec.ondataavailable = (e) => { if (!e.data.size) return; n += e.data.size; if (disk) queue = queue.then(() => disk.write(e.data)).catch((err) => { console.warn("recording", err); full(); }); else { parts.push(e.data); if (n > 900e6) full(); } };
  rec.start(2000);
  return { bytes: () => n, stop: async () => {
    if (rec.state !== "inactive") await new Promise<void>((ok) => { rec.onstop = () => ok(); rec.stop(); }); stop(); out.getTracks().forEach((t) => t.stop()); x.close().catch(() => {}); eyes.forEach((e) => (e.v.srcObject = null)); await queue;
    let blob: Blob; if (disk) { await disk.close(); const f = await file.getFile(); blob = f.slice(0, f.size, type.split(";")[0]); } else blob = new Blob(parts, { type: type.split(";")[0] });
    const d = new Date(), p = (q: number) => String(q).padStart(2, "0"); return blob.size ? { file: blob, name: `${title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Meeting"} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${/mp4/.test(type) ? "mp4" : "webm"}` } : null;
  } };
}
