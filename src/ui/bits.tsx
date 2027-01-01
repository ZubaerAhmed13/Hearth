import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { AddressBook, ArrowBendUpLeft, ArrowBendUpRight, Bell, BellSlash, CalendarBlank, Camera, CameraRotate, CaretDown, CaretLeft, CaretRight, ChatCircleText, ChatsCircle, Check, CircleHalf, Copy, DotsThree, DotsThreeVertical, DownloadSimple, FileText, FolderSimple, GearSix, ChartBar, HandPalm, HardDrives, type Icon as PI, type IconWeight, ImageSquare, Info, Key, LinkSimple, MagnifyingGlass, MapPin, Microphone, MicrophoneSlash, Minus, MonitorArrowUp, MoonStars, NotePencil, PaperPlaneRight, PaintRoller, Paperclip, Pause, PencilSimple, Phone, PhoneDisconnect, PhoneSlash, SpeakerHigh, Waveform, ArrowsInSimple, Play, Plus, PushPin, QrCode, ShareNetwork, SignOut, Smiley, SunDim, Trash, UserCircle, UserPlus, UsersThree, VideoCamera, VideoCameraSlash, X } from "@phosphor-icons/react";
import { fileUrl } from "../lib/files";

const I: Record<string, PI> = {
  back: CaretLeft, close: X, plus: Plus, minus: Minus, send: PaperPlaneRight, mic: Microphone, micoff: MicrophoneSlash, video: VideoCamera, videooff: VideoCameraSlash, search: MagnifyingGlass, gear: GearSix, link: LinkSimple, smile: Smiley, reply: ArrowBendUpLeft, fwd: ArrowBendUpRight, copy: Copy, edit: PencilSimple, write: NotePencil, trash: Trash, info: Info, down: CaretDown, right: CaretRight,
  file: FileText, image: ImageSquare, camera: Camera, get: DownloadSimple, play: Play, pause: Pause, people: UsersThree, person: UserCircle, invite: UserPlus, mute: BellSlash, pin: PushPin, check: Check, dots: DotsThree, more: DotsThreeVertical, bell: Bell, out: SignOut, box: HardDrives, share: ShareNetwork, screen: MonitorArrowUp, flip: CameraRotate, hang: PhoneDisconnect, bubble: ChatCircleText, chats: ChatsCircle, folder: FolderSimple, half: CircleHalf, sun: SunDim, moon: MoonStars, qr: QrCode, hand: HandPalm, clip: Paperclip, phone: Phone, phoneoff: PhoneSlash, map: MapPin, book: AddressBook, poll: ChartBar, cal: CalendarBlank, wall: PaintRoller, sound: SpeakerHigh, wave: Waveform, shrink: ArrowsInSimple, key: Key,
};
export const Icon = ({ n, s = 22, w = "regular" }: { n: string; s?: number; w?: IconWeight }) => { const C = I[n] ?? Info; return <C size={s} weight={["play", "pause", "send"].includes(n) ? "fill" : w} aria-hidden="true" />; };
export const IconBtn = ({ n, label, onClick, className = "", w, ...r }: { n: string; label: string; onClick?: () => void; className?: string; disabled?: boolean; w?: IconWeight }) => (
  <button type="button" className={`ib ${className}`} aria-label={label} title={label} onClick={onClick} {...r}><Icon n={n} w={w} /></button>
);

/** Everyone keeps one colour everywhere: picture, name, chat background and meeting tile. */
const TINTS = [["#ffc4b8", "#8c2a14"], ["#bcdcff", "#134a8c"], ["#c3e9b8", "#26591c"], ["#ffc7e2", "#8b1a58"], ["#a9e8dc", "#0b5a50"], ["#d6ccff", "#47309a"], ["#ffcf9c", "#7a4200"], ["#efc4f5", "#6d1f7c"], ["#b3e6f5", "#0d5468"], ["#d9e39a", "#4d5709"]];
const mix = (id: string) => { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return (h ^ (h >>> 13)) >>> 0; };
const taken = new Map<string, number>();
/** Hands out colours so that two people only share one when there are more people than colours. */
export function colourPeople(ids: string[]) {
  taken.clear(); const n = TINTS.length;
  [...ids].sort().forEach((id, i) => { const used = new Set([...taken.values()].slice(Math.floor(i / n) * n)); let k = mix(id) % n; while (used.has(k)) k = (k + 1) % n; taken.set(id, k); });
}
export const tint = (id: string) => { const [a, b] = TINTS[taken.get(id) ?? mix(id) % TINTS.length]; return { "--pc": a, "--pi": b } as CSSProperties; };
export const Avatar = ({ id, name, src, size = 46, group }: { id: string; name: string; src?: string | null; size?: number; group?: boolean }) => {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return (
    <span className="av" style={{ ...tint(id), width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">
      {src && !bad ? <img src={fileUrl({ id: src })} alt="" onError={() => setBad(true)} /> : group ? <Icon n="people" s={size * 0.52} w="fill" /> : [...name.trim()][0]?.toUpperCase() ?? "?"}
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
