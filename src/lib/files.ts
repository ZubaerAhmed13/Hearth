import { inApp, saveFile } from "./app";
import { ApiError, filesApi, token } from "./api";

export type FileInfo = { id: string; name: string; size: number; mime: string; w?: number; h?: number; dur?: number; thumb?: string; wave?: number[]; exp?: number; once?: boolean; link?: LinkInfo };
export type LinkInfo = { u: string; t: string; d?: string; s?: string; th?: string };
export const CHAT_MAX = 100 * 1024 * 1024;
export const LINK_MAX = 3 * 1024 ** 3;
export const fileUrl = (f: { id: string }, dl = false) => `/f/${f.id}${dl ? "?dl=1" : ""}`;

type Ticket = { id: string; token: string; part: number; parts: number; expires: number | null };
export type Upload = { promise: Promise<{ id: string; expires: number | null }>; cancel: () => void };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const load = (k: string): Ticket | null => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };

function put(url: string, blob: Blob, onBytes: (n: number) => void, signal: AbortSignal) {
  return new Promise<void>((ok, bad) => {
    const x = new XMLHttpRequest();
    const stop = () => x.abort();
    signal.addEventListener("abort", stop);
    const end = (f: () => void) => { signal.removeEventListener("abort", stop); f(); };
    x.open("PUT", url);
    x.timeout = 300_000;
    x.upload.onprogress = (e) => onBytes(e.loaded);
    x.onload = () => end(() => {
      if (x.status < 300) return ok();
      let code = "server_error"; try { code = JSON.parse(x.responseText).error; } catch { /* not json */ }
      bad(new ApiError(code, x.status >= 500 && x.status !== 507 || x.status === 408 || x.status === 429));
    });
    x.onerror = x.ontimeout = () => end(() => bad(new ApiError("offline", true)));
    x.onabort = () => end(() => bad(new ApiError("cancelled")));
    x.send(blob);
  });
}

/** Sends a file in pieces, three at a time. Each piece is retried, and a link upload can continue after the page is reloaded. */
export function upload(file: Blob, name: string, pool: "chat" | "link", onProgress: (p: number) => void, days = 3, { guest, ...life }: { keep?: number; once?: boolean; /** Somebody without an account, who has a link from a member. */ guest?: { code: string; pin: string; from: string } } = {}): Upload {
  const ctl = new AbortController();
  let ticket: Ticket | null = null;
  const memo = pool === "link" && file instanceof File ? `up:${guest ? guest.code.slice(0, 12) : ""}${file.name}:${file.size}:${file.lastModified}` : null;

  const patient = async <T,>(f: () => Promise<T>): Promise<T> => {
    for (let i = 0; ; i++) {
      if (ctl.signal.aborted) throw new ApiError("cancelled");
      try { return await f(); } catch (e) {
        if (!(e as ApiError).retry || i >= 40) throw e;
        await wait(Math.min(1000 * 2 ** i, 15_000));
      }
    }
  };

  const run = async () => {
    const lock = await (navigator as any).wakeLock?.request("screen").catch(() => null);
    try {
      let done = new Set<number>();
      if (memo) {
        const old = load(memo);
        if (old) try {
          const s = await filesApi(`files/${old.id}/status?k=${old.token}`, {}, false);
          if (s.state === "up") { ticket = old; done = new Set(s.done); } else localStorage.removeItem(memo);
        } catch (e) { if ((e as ApiError).retry) throw e; localStorage.removeItem(memo); }
      }
      if (!ticket) {
        ticket = await patient(() => guest ? filesApi<Ticket>("drop", { method: "POST", headers: { "x-code": guest.code }, body: { pin: guest.pin, from: guest.from, name, size: file.size, mime: file.type || "application/octet-stream" } }, false) : filesApi<Ticket>("files", { method: "POST", body: { pool, name, size: file.size, mime: file.type || "application/octet-stream", days, ...life } }));
        if (memo) localStorage.setItem(memo, JSON.stringify(ticket));
      }
      const t = ticket!, live = new Map<number, number>();
      const sizeOf = (n: number) => (n === t.parts ? file.size - t.part * (t.parts - 1) : t.part);
      const report = () => { let b = 0; done.forEach((n) => (b += sizeOf(n))); live.forEach((v) => (b += v)); onProgress(Math.min(b / file.size, 0.995)); };
      const queue = Array.from({ length: t.parts }, (_, i) => i + 1).filter((n) => !done.has(n));
      report();
      const worker = async () => {
        for (let n = queue.shift(); n; n = queue.shift()) {
          const part = n, from = t.part * (part - 1);
          await patient(() => put(`/api/files/${t.id}/${part}?k=${t.token}`, file.slice(from, from + sizeOf(part)), (b) => { live.set(part, Math.min(b, sizeOf(part))); report(); }, ctl.signal));
          live.delete(part); done.add(part); report();
        }
      };
      await Promise.all(Array.from({ length: 3 }, worker));
      const r = await patient(() => filesApi<{ id: string; expires: number | null }>(`files/${t.id}/done?k=${t.token}`, { method: "POST" }, false));
      if (memo) localStorage.removeItem(memo);
      onProgress(1);
      return { id: r.id, expires: r.expires };
    } catch (e) {
      const c = e as ApiError;
      if (!c.retry && !ctl.signal.aborted) ctl.abort();
      // A lost connection keeps its place so the upload can continue. Anything else frees the space.
      if (ticket && !(memo && c.retry)) { if (memo) localStorage.removeItem(memo); filesApi(`files/${ticket.id}?k=${ticket.token}`, { method: "DELETE" }, false).catch(() => {}); }
      throw e;
    } finally { lock?.release?.(); }
  };
  return { promise: run(), cancel: () => ctl.abort() };
}

const canvasOf = (src: CanvasImageSource, w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d")!.drawImage(src, 0, 0, w, h); return c; };
const fit = (w: number, h: number, max: number) => { const s = Math.min(1, max / Math.max(w, h)); return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))] as const; };
const tiny = (src: CanvasImageSource, w: number, h: number, max = 32) => { const [a, b] = fit(w, h, max); return canvasOf(src, a, b).toDataURL("image/jpeg", 0.5); };

export type Prepared = { kind: "image" | "video" | "audio" | "file"; blob: Blob; name: string; meta: Partial<FileInfo>; preview?: string };

/** Shrinks photos, and reads the size and a tiny preview so chats don't jump while loading. */
export async function prepare(f: File, asFile = false): Promise<Prepared> {
  if (!asFile && /^image\/(jpeg|png|webp|heic|heif|avif|bmp)$/.test(f.type)) {
    try {
      const b = await createImageBitmap(f, { imageOrientation: "from-image" });
      const [w, h] = fit(b.width, b.height, 1920);
      const c = canvasOf(b, w, h);
      const shot = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.82));
      const keep = shot && (shot.size < f.size || !/jpeg|png|webp/.test(f.type)) ? shot : f;
      const meta = { w: keep === f ? b.width : w, h: keep === f ? b.height : h, thumb: tiny(b, b.width, b.height) };
      b.close();
      return { kind: "image", blob: keep, name: keep === f ? f.name : f.name.replace(/\.[^.]+$/, "") + ".jpg", meta, preview: URL.createObjectURL(keep) };
    } catch { /* the browser can't read it: send as a normal file */ }
  }
  if (!asFile && f.type === "image/gif") {
    const b = await createImageBitmap(f).catch(() => null);
    if (b) return { kind: "image", blob: f, name: f.name, meta: { w: b.width, h: b.height, thumb: tiny(b, b.width, b.height) }, preview: URL.createObjectURL(f) };
  }
  if (!asFile && /^video\/(mp4|webm|quicktime)$/.test(f.type) && f.size <= CHAT_MAX) {
    const url = URL.createObjectURL(f);
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    const ok = await new Promise<boolean>((r) => { v.onloadeddata = () => r(v.videoWidth > 0); v.onerror = () => r(false); setTimeout(() => r(false), 8000); });
    if (ok) {
      const at = Math.min(0.5, (Number.isFinite(v.duration) ? v.duration : 0) / 2);
      if (at) await new Promise<void>((r) => { v.onseeked = () => r(); v.currentTime = at; setTimeout(r, 2000); });
      const [w, h] = fit(v.videoWidth, v.videoHeight, 1280);
      return { kind: "video", blob: f, name: f.name, meta: { w, h, dur: Number.isFinite(v.duration) ? v.duration : undefined, thumb: tiny(v, v.videoWidth, v.videoHeight, 180) }, preview: url };
    }
    URL.revokeObjectURL(url);
  }
  return { kind: "file", blob: f, name: f.name, meta: {} };
}

/** A wallpaper: large enough for a phone or laptop, small enough to load at once. */
export async function shrinkWall(f: File): Promise<Blob> {
  const b = await createImageBitmap(f, { imageOrientation: "from-image" }), [w, h] = fit(b.width, b.height, 1800);
  return new Promise((ok, bad) => canvasOf(b, w, h).toBlob((x) => (x ? ok(x) : bad(new ApiError("server_error"))), "image/jpeg", 0.78));
}
/** Looks up the title and picture of a link, for the person who sends it. */
export async function linkInfo(u: string): Promise<LinkInfo | null> {
  const p = await filesApi<{ title?: string; text?: string; site?: string; image?: string }>(`preview?u=${encodeURIComponent(u)}`); if (!p.title) return null;
  let th: string | undefined;
  if (p.image) try {
    const r = await fetch(`/api/preview/img?u=${encodeURIComponent(p.image)}`, { headers: { authorization: `Bearer ${await token()}` } });
    if (r.ok) { const b = await createImageBitmap(await r.blob()); if (b.width >= 60 && b.height >= 60) for (const [max, q] of [[280, 0.7], [220, 0.6], [140, 0.5]]) { const [w, h] = fit(b.width, b.height, max); const d = canvasOf(b, w, h).toDataURL("image/jpeg", q); if (d.length <= 12000) { th = d; break; } } }
  } catch { /* without a picture */ }
  return { u, t: p.title, ...(p.text ? { d: p.text } : {}), ...(p.site ? { s: p.site } : {}), ...(th ? { th } : {}) };
}

export async function squareAvatar(f: File): Promise<Blob> {
  const b = await createImageBitmap(f, { imageOrientation: "from-image" });
  const s = Math.min(b.width, b.height), c = document.createElement("canvas");
  c.width = c.height = 320;
  c.getContext("2d")!.drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, 320, 320);
  return new Promise((ok, bad) => c.toBlob((x) => (x ? ok(x) : bad(new ApiError("server_error"))), "image/jpeg", 0.85));
}

export class Recorder {
  private rec!: MediaRecorder; private stream!: MediaStream; private ctx!: AudioContext; private chunks: Blob[] = []; private timer = 0;
  levels: number[] = []; started = 0;
  static supported = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  async start(onLevel: () => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const type = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    this.rec = new MediaRecorder(this.stream, { mimeType: type, audioBitsPerSecond: 32000 });
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.ctx = new AudioContext();
    const an = this.ctx.createAnalyser(); an.fftSize = 512;
    this.ctx.createMediaStreamSource(this.stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    this.timer = window.setInterval(() => { an.getByteTimeDomainData(buf); let p = 0; for (const x of buf) p = Math.max(p, Math.abs(x - 128)); this.levels.push(Math.min(1, p / 90)); onLevel(); }, 100);
    this.rec.start(500); this.started = Date.now();
  }
  private close() { clearInterval(this.timer); this.stream?.getTracks().forEach((t) => t.stop()); this.ctx?.close().catch(() => {}); }
  cancel() { try { this.rec?.stop(); } catch { /* already stopped */ } this.close(); }
  async stop(): Promise<Prepared> {
    const dur = (Date.now() - this.started) / 1000;
    await new Promise<void>((r) => { this.rec.onstop = () => r(); this.rec.stop(); });
    this.close();
    const type = (this.rec.mimeType || "audio/webm").split(";")[0], n = 40;
    const wave = Array.from({ length: n }, (_, i) => { const s = this.levels.slice(Math.floor((i * this.levels.length) / n), Math.floor(((i + 1) * this.levels.length) / n) || 1); return Math.round(100 * Math.max(0.06, ...s)); });
    const blob = new Blob(this.chunks, { type });
    return { kind: "audio", blob, name: `voice.${type.includes("mp4") ? "m4a" : type.split("/")[1]}`, meta: { dur, wave }, preview: URL.createObjectURL(blob) };
  }
}

export const size = (n: number) => (n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1e3)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(2).replace(/\.?0+$/, "")} GB`);
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Saves something that was made here to this device. */
export function download(b: Blob, name: string) { if (inApp) return void saveFile(b, name).then((ok) => dispatchEvent(new CustomEvent("say", { detail: ok ? "Saved to Downloads" : "The file could not be saved" }))); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 120_000); }
