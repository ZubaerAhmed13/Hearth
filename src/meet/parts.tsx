// What calls and meetings share: pictures, sound, and how they are laid out. Everything else is separate.
import { type Route, ask, callOn, inApp, on, send } from "../lib/app";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { supa } from "../lib/api";
import { Avatar, Icon, tint } from "../ui/bits";
import { paint } from "../lib/look";
import { clock } from "../lib/files";
import type { Call, Person, View } from "./call";

export const token = async () => (await supa.auth.getSession()).data.session?.access_token ?? null;
export function Video({ s, mirror, fit, onShape, className = "" }: { s: MediaStream | null | undefined; mirror?: boolean; fit?: boolean; onShape?: (r: number) => void; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null), tell = () => { const v = ref.current; if (v?.videoWidth) onShape?.(v.videoWidth / v.videoHeight); };
  useEffect(() => { const v = ref.current!; if (v.srcObject !== (s ?? null)) v.srcObject = s ?? null; if (s) v.play().catch(() => {}); }, [s]);
  return <video ref={ref} autoPlay playsInline muted onLoadedMetadata={tell} onResize={tell} className={`${className} ${mirror ? "mirror" : ""} ${fit ? "fit" : ""}`} />;
}

// ---- where the sound comes out
let sink = ""; const sinks = new Set<() => void>();
export const canSink = () => "setSinkId" in HTMLMediaElement.prototype;
export const Sound = ({ s, off }: { s: MediaStream; off?: boolean }) => {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => { const a = ref.current!; a.srcObject = s; a.play().catch(() => {}); const f = () => { if (canSink()) (a as any).setSinkId(sink).catch(() => {}); }; f(); sinks.add(f); return () => { sinks.delete(f); }; }, [s]);
  return <audio ref={ref} autoPlay muted={off} data-call />;
};
export type Out = { id: string; name: string; on: boolean; use: () => void };
/** The places sound can come from. Computers list them as outputs; phones switch them together with the microphone. */
export async function outputs(call: Call): Promise<Out[]> {
  if (inApp) { const r = await ask("audio", {}, "audio", 1500), names = { ear: "Phone", speaker: "Speaker", wired: "Headset", blue: "Bluetooth" }; return ((r?.list ?? []) as Route[]).map((d) => ({ id: String(d.id), name: d.name || names[d.kind], on: d.id === r.now, use: () => send("route", { id: d.id }) })); }
  const l = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? [], outs = canSink() ? l.filter((d) => d.kind === "audiooutput" && d.deviceId && d.deviceId !== "communications") : [], ins = l.filter((d) => d.kind === "audioinput" && d.deviceId && !["communications", "default"].includes(d.deviceId));
  const word = (t: string, i: number) => (/speakerphone/i.test(t) ? "Speaker" : /earpiece/i.test(t) ? "Phone" : t.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/, "") || `Device ${i + 1}`);
  if (outs.length > 1) return outs.map((d, i) => ({ id: d.deviceId, name: d.deviceId === "default" ? "Automatic" : word(d.label, i), on: (sink || "default") === d.deviceId, use: () => { sink = d.deviceId === "default" ? "" : d.deviceId; sinks.forEach((f) => f()); } }));
  if (ins.length > 1 && matchMedia("(pointer: coarse)").matches) return ins.map((d, i) => ({ id: d.deviceId, name: word(d.label, i), on: call.micId() === d.deviceId, use: () => void call.useMic(d.deviceId) }));
  return [];
}
/** True when the browser wants a touch before it plays sound. */
export function useBlocked() { const [b, set] = useState(false); useEffect(() => { const t = setInterval(() => set([...document.querySelectorAll<HTMLAudioElement>("audio[data-call]")].some((a) => a.srcObject && a.paused)), 1500); return () => clearInterval(t); }, []); return b; }
export const unblock = () => document.querySelectorAll<HTMLAudioElement>("audio[data-call]").forEach((a) => a.play().catch(() => {}));

/** The phone's own bars take the colour of the call instead of staying white. */
export function useDark(on = true) { useEffect(() => { if (!on) return; const m = document.querySelector("meta[name=theme-color]"); m?.setAttribute("content", "#13111f"); document.body.style.background = "#13111f"; return () => { document.body.style.background = ""; paint(); }; }, [on]); }
/** The screen stays on, leaving the page hangs up, and short notices go away by themselves. */
export function useLive(call: Call) {
  const [note, setNote] = useState("");
  useEffect(() => { let t = 0; call.notice = (x) => { clearTimeout(t); setNote(x); t = window.setTimeout(() => setNote(""), Math.max(4000, x.length * 75)); }; const bye = () => call.leave(); addEventListener("pagehide", bye); return () => { clearTimeout(t); removeEventListener("pagehide", bye); }; }, [call]);
  useEffect(() => { let l: any; const f = () => document.visibilityState === "visible" && (navigator as any).wakeLock?.request("screen").then((x: any) => (l = x)).catch(() => {}); f(); document.addEventListener("visibilitychange", f); return () => { document.removeEventListener("visibilitychange", f); l?.release(); }; }, []);
  return note;
}
/** Buttons in the phone's notification and on a headset. */
export function useMediaKeys(call: Call, v: View, title: string, end: () => void, pip: () => void) {
  const now = useRef({ v, end, pip }); now.current = { v, end, pip };
  const seen = v.cam || Object.keys(v.media).some((k) => k.endsWith(":v")), live = v.step !== "ended";
  useEffect(() => { callOn(call, live ? { name: title, video: seen } : null); }, [call, title, seen, live]); useEffect(() => { const off = on("hang", () => now.current.end()); return () => { off(); callOn(call, null); }; }, [call]);
  useEffect(() => {
    const ms: any = navigator.mediaSession; if (!ms) return; try { ms.metadata = new MediaMetadata({ title, artist: "Hearth", artwork: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] }); ms.playbackState = "playing"; } catch { /* older browser */ }
    const h: Record<string, () => void> = { hangup: () => now.current.end(), togglemicrophone: () => void call.setMic(!now.current.v.mic), togglecamera: () => void call.setCam(!now.current.v.cam), enterpictureinpicture: () => now.current.pip() };
    for (const k in h) try { ms.setActionHandler(k, h[k]); } catch { /* not known here */ }
    return () => { for (const k in h) try { ms.setActionHandler(k, null); } catch { /* not known here */ } try { ms.metadata = null; ms.playbackState = "none"; } catch { /* older browser */ } };
  }, [call, title]);
  useEffect(() => { const ms: any = navigator.mediaSession; try { ms?.setMicrophoneActive?.(v.mic); ms?.setCameraActive?.(v.cam); } catch { /* older browser */ } }, [v.mic, v.cam]);
}
/** A small window that stays on top of other apps. It always shows the person who matters most. */
export function usePip(s: MediaStream | null | undefined, name: string): { can: boolean; on: boolean; go: () => void; el: ReactNode } {
  const ref = useRef<HTMLVideoElement>(null), [on, setOn] = useState(false), can = inApp || (!!document.pictureInPictureEnabled && "requestPictureInPicture" in HTMLVideoElement.prototype), card = useRef<MediaStream | null>(null);
  useEffect(() => {
    const e = ref.current; if (!e || !can) return; if (s) { e.srcObject = s; e.play().catch(() => {}); return; }
    const k = document.createElement("canvas"); k.width = 480; k.height = 360; const c = k.getContext("2d")!, draw = () => { c.fillStyle = "#1e1b33"; c.fillRect(0, 0, 480, 360); c.fillStyle = "#ffd23f"; c.beginPath(); c.arc(240, 150, 74, 0, 7); c.fill(); c.fillStyle = "#1d1b33"; c.font = "700 74px system-ui"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText([...name.trim()][0]?.toUpperCase() ?? "?", 240, 156); c.fillStyle = "#fff"; c.font = "600 30px system-ui"; c.fillText(name.slice(0, 24), 240, 284); };
    draw(); const cs = k.captureStream(2), t = setInterval(draw, 700); card.current = cs; e.srcObject = cs; e.play().catch(() => {}); return () => { clearInterval(t); cs.getTracks().forEach((x) => x.stop()); };
  }, [s, name, can]);
  useEffect(() => { const e = ref.current; if (!e) return; const a = () => setOn(true), b = () => setOn(false); e.addEventListener("enterpictureinpicture", a); e.addEventListener("leavepictureinpicture", b); return () => { e.removeEventListener("enterpictureinpicture", a); e.removeEventListener("leavepictureinpicture", b); if (document.pictureInPictureElement === e) document.exitPictureInPicture().catch(() => {}); }; }, []);
  // In the app the small window opens by itself when you leave a video call.
  useEffect(() => { if (!inApp || !s) return; const e = ref.current!, f = () => send("pip", { on: true, w: e.videoWidth || 9, h: e.videoHeight || 16 }); f(); e.addEventListener("resize", f); return () => { e.removeEventListener("resize", f); send("pip", { on: false }); }; }, [s]);
  const go = useCallback(() => { const e = ref.current; if (!e) return; if (inApp) return send("pip", { on: true, now: true, w: e.videoWidth || 9, h: e.videoHeight || 16 }); if (document.pictureInPictureElement === e) document.exitPictureInPicture().catch(() => {}); else e.requestPictureInPicture().catch(() => {}); }, []);
  return { can, on, go, el: can ? <video ref={ref} className="pipv" muted autoPlay playsInline aria-hidden="true" tabIndex={-1} data-pip /> : null };
}

/** People count as shown when enough of the picture is visible. */
const SHOWN = 0.7;
/** How much of a picture is left when it fills a box of another shape. */
const keeps = (pic: number, box: number) => Math.min(pic / box, box / pic);

export type TileProps = { p: Person; v: View; call: Call; me: boolean; box?: number; shape?: number; onShape?: (r: number) => void; onClick?: () => void; face?: number; quiet?: boolean; children?: ReactNode };
export function Tile({ p, v, call, me, box, shape, onShape, onClick, face = 76, quiet, children }: TileProps) {
  const ref = useRef<HTMLDivElement>(null), stream = me ? v.camStream : p.video ? v.media[`${p.id}:v`] : null, on = me ? v.cam : !!stream;
  useEffect(() => { if (me) return; const o = new IntersectionObserver(([e]) => call.see(p.id, e.isIntersecting)); o.observe(ref.current!); return () => { o.disconnect(); call.see(p.id, true); }; }, [p.id, me, call]);
  // A picture is only cropped a little. If its shape doesn't suit the box, all of it is shown.
  const fit = !!box && !!shape && keeps(shape, box) < SHOWN;
  return <div ref={ref} style={{ ...tint(p.id), ...(shape && on ? { "--r": Math.min(1.5, Math.max(0.6, shape)) } : {}) } as any} className={`tile ${p.talk ? "talk" : ""} ${on && stream ? "vid" : ""}`} data-name={p.name} onClick={onClick}>{on && stream ? <Video s={stream} mirror={me && call.front()} fit={fit} onShape={onShape} /> : <Avatar id={p.id} name={p.name} src={p.avatar} size={face} />}{!quiet && <span className="tn">{!(me ? v.mic : p.audio) && <Icon n="micoff" s={15} w="fill" />}<span>{me ? "You" : p.name}</span></span>}{p.hold && <span className="onhold"><Icon n="pause" s={18} />On hold</span>}{!me && p.net > 0 && !quiet && <span className="wk" role="img" aria-label="Weak connection"><Icon n="weak" s={16} w="bold" /></span>}{!!p.hand && <span className="th" role="img" aria-label="Hand raised">✋</span>}{children}</div>;
}

/** Measures the space and chooses the columns that show the most of every picture, using the real shape of each camera. */
export function useGrid(shapes: (number | undefined)[], on: boolean) {
  const ref = useRef<HTMLDivElement>(null), [c, setC] = useState({ k: 1, box: 1 }), n = shapes.length, key = shapes.map((x) => x?.toFixed(2)).join();
  useLayoutEffect(() => {
    const el = ref.current; if (!el || !on) return;
    const f = () => {
      const W = el.clientWidth, H = el.clientHeight; if (!W || !H) return;
      let best = 1, top = -1;
      for (let k = 1; k <= Math.min(n, 5); k++) { const w = W / k, h = H / Math.ceil(n / k); let a = 0; for (const s of shapes) { const q = s ? keeps(s, w / h) : 1; a += Math.sqrt(s ? w * h * (q < SHOWN ? q : 0.85 + q * 0.15) : Math.min(w, h * 1.6) * Math.min(h, w * 1.6)); /* the root makes one tiny picture count more than one huge one */ } if (a > top * 1.02) { top = a; best = k; } }
      setC({ k: best, box: W / best / (H / Math.ceil(n / best)) });
    };
    f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect();
  }, [n, key, on]);
  return [ref, c] as const;
}
/** The shape of the big picture's space. */
export function useBox() { const ref = useRef<HTMLDivElement>(null), [r, setR] = useState(1); useLayoutEffect(() => { const el = ref.current; if (!el) return; const f = () => el.clientHeight && setR(el.clientWidth / el.clientHeight); f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect(); }); return [ref, r] as const; }

/** The small picture in a call of two. Drag it to any corner, tap it to swap. */
export function Small({ children, onTap, shape = 0.75 }: { children: ReactNode; onTap: () => void; shape?: number }) {
  const ref = useRef<HTMLDivElement>(null), from = useRef<{ x: number; y: number; moved: boolean } | null>(null), [at, setAt] = useState("tr");
  return <div ref={ref} className={`mini ${at}`} style={{ "--r": Math.min(1.5, Math.max(0.6, shape)) } as any} role="button" tabIndex={0} aria-label="Swap the two pictures" onKeyDown={(e) => e.key === "Enter" && onTap()}
    onPointerDown={(e) => { from.current = { x: e.clientX, y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={(e) => { const f = from.current; if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; if (Math.hypot(dx, dy) > 8) f.moved = true; if (f.moved) ref.current!.style.transform = `translate(${dx}px, ${dy}px)`; }}
    onPointerUp={() => { const f = from.current, el = ref.current!; from.current = null; if (!f) return; if (!f.moved) return onTap(); const r = el.getBoundingClientRect(), b = el.parentElement!.getBoundingClientRect(); el.style.transform = ""; setAt(`${r.top + r.height / 2 < b.top + b.height / 2 ? "t" : "b"}${r.left + r.width / 2 < b.left + b.width / 2 ? "l" : "r"}`); }}
    onPointerCancel={() => { from.current = null; ref.current!.style.transform = ""; }}>{children}</div>;
}
export function Timer({ since }: { since: number }) { const [, t] = useState(0); useEffect(() => { const i = setInterval(() => t((x) => x + 1), 1000); return () => clearInterval(i); }, []); const s = Math.max(0, Math.floor((Date.now() - since) / 1000)); return <>{s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : clock(s)}</>; }

