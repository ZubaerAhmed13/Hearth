import { type ReactNode, useEffect, useRef, useState } from "react";
import { fileUrl } from "../lib/files";

const P: Record<string, string> = {
  video: "M3 7.500h12v9H3zM15 11l6-3.500v9L15 13", videooff: "M6.500 7.500H15v9H3v-9M15 11l6-3.500v9L15 13M4 4l16 16", micoff: "M9 9v3a3 3 0 0 0 5 2.200M15 11V7a3 3 0 0 0-5.700-1.300M6 11.500a6 6 0 0 0 9.500 4.900M18 11.500a6 6 0 0 1-.5 2.400M12 17.500V21M4 4l16 16", flip: "M4 9a8 8 0 0 1 14-2l2 2M20 4.500V9h-4.500M20 15a8 8 0 0 1-14 2l-2-2M4 19.500V15h4.500", hang: "M4 14.500c0-4 3.600-6 8-6s8 2 8 6l-4.500 1-1-3a9 9 0 0 0-5 0l-1 3z", bubble: "M4 5h16v11H11l-4 4v-4H4z",
  back: "M15 5l-7 7 7 7", close: "M6 6l12 12M18 6L6 18", plus: "M12 5v14M5 12h14", send: "M4 12l16-8-6 17-3-7z", mic: "M12 4a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3zM6 11.5a6 6 0 0 0 12 0M12 17.5V21",
  search: "M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM20 20l-4.6-4.6", gear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5", link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.700l1-1",
  smile: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9 10v.5M15 10v.5M8.500 14a4.500 4.500 0 0 0 7 0", reply: "M9 7l-5 5 5 5M4 12h9a6 6 0 0 1 6 6", fwd: "M15 7l5 5-5 5M20 12h-9a6 6 0 0 0-6 6", copy: "M9 9h10v11H9zM5 15V4h10", edit: "M5 19h3.500L19 8.500 15.500 5 5 15.500z",
  trash: "M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13", info: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 11v5M12 8v.2", down: "M6 9l6 6 6-6", file: "M7 3h7l4 4v14H7zM14 3v4h4", image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 4M15 9v.1", camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 10.500a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  get: "M12 4v11M7 11l5 5 5-5M5 20h14", play: "M8 5l11 7-11 7z", pause: "M8 5v14M16 5v14", people: "M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 19c0-3 2.700-5 6-5s6 2 6 5M16 5.500a3 3 0 0 1 0 5.500M18 14.500c1.900.7 3 2.300 3 4.500", mute: "M18 15V10a6 6 0 0 0-9-5.200M6 10v5l-2 2h13M10 20h4M4 4l16 16", pin: "M9 4h6l-1 6 3 3H7l3-3zM12 13v7", check: "M5 12.500l4.500 4.500L19 7", dots: "M12 6v.1M12 12v.1M12 18v.1", bell: "M6 10a6 6 0 0 1 12 0v5l2 2H4l2-2zM10 20h4", out: "M10 5H5v14h5M14 8l4 4-4 4M18 12H9", box: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8", share: "M12 15V4M8 7.500L12 4l4 3.500M6 11H5v9h14v-9h-1", sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400", screen: "M4 5h16v11H4zM9 20h6M12 16v4",
};
export const Icon = ({ n, s = 22 }: { n: string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill={n === "play" || n === "send" ? "currentColor" : "none"} stroke="currentColor" strokeWidth={n === "dots" ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
);
export const IconBtn = ({ n, label, onClick, className = "", ...r }: { n: string; label: string; onClick?: () => void; className?: string; disabled?: boolean }) => (
  <button type="button" className={`ib ${className}`} aria-label={label} title={label} onClick={onClick} {...r}><Icon n={n} /></button>
);

const HUES = ["#a83f2a", "#8a5a00", "#3d7036", "#17706e", "#2f5f9e", "#6a4aa5", "#a13a72", "#5f5a50"];
export const hue = (s: string) => HUES[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
export const Avatar = ({ id, name, src, size = 46, group }: { id: string; name: string; src?: string | null; size?: number; group?: boolean }) => {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return (
    <span className="av" style={{ width: size, height: size, fontSize: size * 0.4, background: hue(id) }} aria-hidden="true">
      {src && !bad ? <img src={fileUrl({ id: src })} alt="" onError={() => setBad(true)} /> : group ? <Icon n="people" s={size * 0.5} /> : [...name.trim()][0]?.toUpperCase() ?? "?"}
    </span>
  );
};

export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className={`sheet ${wide ? "wide" : ""}`} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => e.target === ref.current && onClose()}>
      <div className="sheet-in"><header><h2>{title}</h2><IconBtn n="close" label="Close" onClick={onClose} /></header><div className="sheet-body">{children}</div></div>
    </dialog>
  );
}
export function Confirm({ title, text, yes, onYes, onClose, calm }: { title: string; text: string; yes: string; onYes: () => void; onClose: () => void; calm?: boolean }) {
  return <Sheet title={title} onClose={onClose}><p>{text}</p><div className="row end"><button className="btn ghost" onClick={onClose}>Cancel</button><button className={`btn ${calm ? "" : "danger"}`} onClick={() => { onClose(); onYes(); }}>{yes}</button></div></Sheet>;
}

const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export function day(t: number) {
  const d = new Date(t), n = new Date(), y = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
  return same(d, n) ? "Today" : same(d, y) ? "Yesterday" : n.getTime() - t < 6 * 864e5 ? d.toLocaleDateString([], { weekday: "long" }) : d.toLocaleDateString([], { day: "numeric", month: "long", year: d.getFullYear() === n.getFullYear() ? undefined : "numeric" });
}
export const when = (t: number) => (same(new Date(t), new Date()) ? hhmm(t) : day(t) === "Yesterday" || Date.now() - t < 6 * 864e5 ? day(t) : new Date(t).toLocaleDateString([], { day: "2-digit", month: "2-digit", year: "2-digit" }));
export const until = (t: number) => { const h = (t - Date.now()) / 36e5; return h <= 0 ? "expired" : h < 1 ? "less than an hour left" : h < 48 ? `${Math.round(h)} hours left` : `${Math.round(h / 24)} days left`; };
export async function copy(t: string) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } }
