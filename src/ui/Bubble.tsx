import { memo, useEffect, useRef, useState } from "react";
import { lazy, Suspense } from "react";
import { DARE, noLink, type CallInfo, type Chat, type Msg, type Pending, discard, get, mine, nameOf, retry, set, ticks, useStore } from "../lib/store";
import { type FileInfo, clock, fileUrl, size } from "../lib/files";
import type { LinkInfo } from "../lib/files";
import { stays, Avatar, hhmm, Icon, tint, until } from "./bits";
import { CallCard, ContactCard, EventCard, PlaceCard, PollCard } from "./Cards";

const ChatGame = lazy(() => import("../games/ChatGame"));
const LINK = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;
const MEET = new RegExp(`^${location.origin.replace(/[.]/g, "\\.")}/m/[A-Za-z0-9_-]{16,40}(?:#[0-9a-f]{24})?$`);
const PLAY = new RegExp(`^${location.origin.replace(/[.]/g, "\\.")}/g/([A-Za-z0-9_-]{22})$`);
export const Rich = ({ t }: { t: string }) => <>{t.split(LINK).map((x, i) => (i % 2 && MEET.test(x) ? <a key={i} className="mlink" href={x} target="_blank" rel="noopener"><Icon n="video" s={20} />Join meeting</a> : i % 2 && PLAY.test(x) ? <a key={i} className="mlink" href={x} onClick={(e) => { if (get().phase === "in") { e.preventDefault(); set({ game: { id: PLAY.exec(x)![1] } }); } }}><Icon n="game" s={20} />Play with me</a> : i % 2 ? <a key={i} href={x} target="_blank" rel="noopener noreferrer">{x}</a> : x))}</>;
export const kindWord = (k: string, name?: string) => ({ image: "Photo", video: "Video", audio: "Voice message", file: name || "File", location: "Location", contact: "Contact", poll: "Poll", event: "Event", call: "Call" })[k] ?? "";
export const kindIcon: Record<string, string> = { image: "image", video: "video", audio: "mic", file: "file", location: "map", contact: "person", poll: "poll", event: "cal", call: "phone" };
export const quoteText = (r: { kind: string; body: string; fname?: string; dur?: number | null }) => (r.kind === "audio" ? `Voice message${r.dur ? ` (${clock(r.dur)})` : ""}` : noLink(r.body) || kindWord(r.kind, r.fname));
export function callText(m: Pick<Msg, "sender" | "file">) {
  const f = m.file as unknown as CallInfo | null, own = m.sender === get().me, sort = f?.video ? "Video call" : "Voice call"; if (!f) return [sort, ""];
  const no = { ringing: own ? "Calling…" : "Ringing…", live: "Going on now", ended: f.dur ? clock(f.dur) : "Ended", missed: own ? "No answer" : "", declined: own ? "Declined" : "You declined" }[f.state];
  return [f.state === "missed" && !own ? `Missed ${sort.toLowerCase()}` : sort, no];
}
export const ttlWord = (s: number) => ({ 86400: "24 hours", 604800: "7 days", 7776000: "90 days" })[s] ?? "";
export function sysText(m: { body: string; sender: string }) {
  const [k, ...r] = m.body.split(":"), v = r.join(":"), who = nameOf(m.sender);
  return ({ created: `${who} created the group`, renamed: `${who} named the group “${v}”`, photo: `${who} changed the group photo`, added: `${who} added ${v === get().me ? "you" : nameOf(v)}`, removed: `${who} removed ${v === get().me ? "you" : nameOf(v)}`, left: `${who} left`, pinned: `${who} pinned a message`, announce: `${who} changed the group: only admins can write`, open: `${who} changed the group: everyone can write`, about: `${who} changed the group description`, ttl: v === "0" ? `${who} turned off disappearing messages` : `${who} turned on disappearing messages. New ones disappear after ${ttlWord(+v)}.`, deleted: `${v}’s account was deleted` } as Record<string, string>)[k] ?? "";
}
export const preview = (m: Msg | Pending) => ("deleted" in m && m.deleted ? "Message deleted" : m.kind === "system" ? sysText(m as Msg) : m.kind === "text" ? noLink(m.body) : m.kind === "call" ? callText(m as Msg).filter(Boolean).join(", ") : [kindWord(m.kind, m.file?.name), m.body].filter(Boolean).join(": "));

export const Ticks = ({ s }: { s: 0 | 1 | 2 | -1 }) => (
  <svg className={`ticks t${s}`} width="18" height="12" viewBox="0 0 18 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={["Sending", "Sent", "Delivered", "Read"][s + 1]}>
    {s === -1 ? <path d="M9 2.500v3.700l2.300 1.500M9 1a5 5 0 1 0 0 10A5 5 0 0 0 9 1z" /> : <><path d="M1.500 6.500l3.200 3.200L11 2.500" />{s > 0 && <path d="M8.500 9.300l.4.4L15.500 2.500" />}</>}
  </svg>
);

let playing: HTMLAudioElement | null = null;
function Voice({ f, src, who }: { f: Partial<FileInfo>; src: string; who: string }) {
  const a = useRef<HTMLAudioElement>(null), [on, setOn] = useState(false), [at, setAt] = useState(0), [rate, setRate] = useState(1), [bad, setBad] = useState(false);
  const pass = useStore((s) => s.pass); useEffect(() => { if (bad) { setBad(false); a.current?.load(); } }, [pass]);
  const dur = f.dur || 0, wave = f.wave ?? Array(40).fill(20);
  const toggle = () => { const x = a.current!; if (on) return x.pause(); if (playing && playing !== x) playing.pause(); playing = x; x.playbackRate = rate; x.play().catch(() => setBad(true)); };
  const seek = (e: React.PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); const t = ((e.clientX - r.left) / r.width) * dur; if (a.current && dur) { a.current.currentTime = t; setAt(t); } };
  return (
    <div className="voice">
      <span className="vface"><Avatar id={who} name={get().members[who]?.name ?? "?"} src={get().members[who]?.avatar} size={42} /><i><Icon n="mic" s={13} w="fill" /></i></span>
      <audio ref={a} src={src} preload="none" onPlay={() => setOn(true)} onPause={() => setOn(false)} onEnded={() => { setOn(false); setAt(0); }} onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} onError={() => setBad(true)} />
      <button className="play" onClick={toggle} aria-label={on ? "Pause" : "Play voice message"} disabled={bad}><Icon n={on ? "pause" : "play"} s={20} /></button>
      <div className="wave" onPointerDown={seek} aria-hidden="true">{wave.map((h, i) => <i key={i} className={dur && at / dur > i / wave.length ? "on" : ""} style={{ height: `${Math.max(12, h)}%` }} />)}</div>
      <button className="rate" onClick={() => { const r = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(r); if (a.current) a.current.playbackRate = r; }} aria-label="Playback speed">{bad ? "Not available" : on || at ? `${rate}×` : clock(dur)}</button>
    </div>
  );
}

function Media({ m, onView }: { m: Msg | Pending; onView?: (m: Msg) => void }) {
  const f = m.file!, pend = "state" in m ? m : null, [gone, setGone] = useState(false), pass = useStore((s) => s.pass), [seen, setSeen] = useState(false);
  const src = pend ? pend.preview! : fileUrl(f as FileInfo);
  useEffect(() => setGone(false), [pass]); // the pass for photos was renewed: try again
  const w = f.w || 4, h = f.h || 3, ratio = Math.min(Math.max(w / h, 0.6), 1.9);
  if (gone) return <div className="gone"><Icon n={m.kind} s={20} />This {m.kind === "image" ? "photo" : "video"} is no longer available</div>;
  return (
    <button className="media" style={{ aspectRatio: ratio, backgroundImage: f.thumb ? `url(${f.thumb})` : undefined }} onClick={() => !pend && onView?.(m as Msg)} aria-label={m.kind === "image" ? "Open photo" : "Play video"}>
      {m.kind === "image" ? <img src={src} alt={m.body || "Photo"} loading="lazy" className={seen ? "in" : ""} onLoad={() => setSeen(true)} onError={() => setGone(true)} />
        : <><span className="playbig"><Icon n="play" s={26} /></span>{f.dur ? <span className="dur">{clock(f.dur)}</span> : null}</>}
    </button>
  );
}

function FileCard({ f, pend }: { f: Partial<FileInfo>; pend: boolean }) {
  const dead = !!f.exp && f.exp < Date.now();
  const body = <><span className="fi"><Icon n="file" /></span><span className="ft"><b>{f.name}</b><small>{size(f.size || 0)}{f.exp ? `, ${until(f.exp)}` : ""}</small></span>{!pend && !dead && <Icon n="get" />}</>;
  return pend || dead ? <div className="fcard">{body}</div> : <a className="fcard" href={fileUrl(f as FileInfo, true)} download={f.name}>{body}</a>;
}

/** Something that can be opened one time. The address is not even known here until you open it. */
function OnceCard({ m, chat, onOnce }: { m: Msg | Pending; chat: Chat; onOnce?: (m: Msg) => void }) {
  const pend = "state" in m, me = get().me, own = pend || m.sender === me, o = (pend ? [] : m.opened ?? []), n = chat.members.length - 1, seen = o.includes(me), word = kindWord(m.kind);
  const t = own ? (pend ? "View once" : n > 1 ? (o.length ? `Opened by ${o.length} of ${n}` : "Not opened yet") : o.length ? "Opened" : "Not opened yet") : seen ? "Opened" : m.kind === "audio" ? "Tap to listen once" : "Tap to open once";
  return <button className={`once ${seen || (own && o.length >= n) ? "used" : ""}`} disabled={own || seen} onClick={() => onOnce?.(m as Msg)}><i><Icon n="one" s={26} /></i><span><b>{word}</b><small>{t}</small></span></button>;
}
const LinkCard = ({ l }: { l: LinkInfo }) => <a className={`lk ${l.th ? "" : "bare"}`} href={l.u} target="_blank" rel="noopener noreferrer">{l.th && <img src={l.th} alt="" />}<span><b>{l.t}</b>{l.d && <span>{l.d}</span>}<small>{l.s}</small></span></a>;

type Props = { /** names and pictures, so that a new name shows everywhere */ people: unknown; m: Msg | Pending; chat: Chat; first: boolean; last: boolean; flash: boolean; onMenu: (m: Msg, x: number, y: number) => void; onReply: (m: Msg) => void; onJump: (id: number) => void; onView: (m: Msg) => void; onOnce: (m: Msg) => void; onPick: (m: Msg, at: { x: number; y: number }) => void; tick: number; star: boolean; pinned: boolean; picking: boolean; picked: boolean };
export const Bubble = memo(function Bubble({ m, chat, first, last, flash, onMenu, onReply, onJump, onView, onOnce, onPick, tick, star, pinned, picking, picked }: Props) {
  const pend = "state" in m ? m : null, msg = pend ? null : (m as Msg), me = get().me, own = pend ? true : msg!.sender === me;
  const el = useRef<HTMLDivElement>(null), hold = useRef(0), held = useRef(0), drag = useRef<{ x: number; y: number; dx: number; on: boolean } | null>(null);
  useEffect(() => () => clearTimeout(hold.current), []);
  const slide = (n: number) => { if (el.current) { el.current.style.transform = n ? `translateX(${n}px)` : ""; el.current.classList.toggle("ready", n > 55); } };
  const dead = msg?.deleted, dare = m.kind === "text" && m.body.includes("#dare=") ? DARE.exec(m.body) : null, big = !dead && m.kind === "text" && !m.reply && /^(\p{Extended_Pictographic}|\p{Emoji_Component}){1,8}$/u.test(m.body) && /\p{Extended_Pictographic}/u.test(m.body) && [...new Intl.Segmenter().segment(m.body)].length <= 3;
  const groups = new Map<string, string[]>(); msg?.reactions.forEach((r) => groups.set(r.e, [...(groups.get(r.e) ?? []), r.u]));
  return (
    <div className={`line ${own ? "own" : ""} ${first ? "first" : ""} ${last ? "last" : ""} ${flash ? "flash" : ""} ${chat.kind === "group" && !own ? "grp" : ""} ${groups.size ? "hasr" : ""} ${picked ? "picked" : ""}`} id={msg ? `m${msg.id}` : undefined} {...(picking && msg ? { onClickCapture: (e: React.MouseEvent) => { e.stopPropagation(); e.preventDefault(); onPick(msg, { x: e.clientX, y: e.clientY }); }, role: "checkbox", "aria-checked": picked } : {})}>
      {picking && msg && <span className="pk" aria-hidden="true">{picked && <Icon n="check" s={15} w="bold" />}</span>}
      {chat.kind === "group" && !own && last && <span className="lav"><Avatar id={msg!.sender} name={nameOf(msg!.sender)} src={get().members[msg!.sender]?.avatar} size={30} /></span>}
      <div ref={el} className={`bub ${big ? "big" : ""} ${dead ? "dead" : ""} k-${m.kind}`}
        onContextMenu={(e) => { if (!msg) return; if ((e.nativeEvent as PointerEvent).pointerType === "touch") { e.preventDefault(); return; } if (picking || (e.target as Element).closest("a")) return; e.preventDefault(); onMenu(msg, e.clientX, e.clientY); }}
        onTouchStart={(e) => { held.current = 0; if (!msg || picking) return; const t = e.touches[0]; drag.current = { x: t.clientX, y: t.clientY, dx: 0, on: false }; const still = stays(e.currentTarget); hold.current = window.setTimeout(() => { if (!still()) return; drag.current = null; slide(0); held.current = 1; navigator.vibrate?.(12); onPick(msg, { x: t.clientX, y: t.clientY }); }, 430); }}
        onTouchMove={(e) => { const d = drag.current; if (!d) return; const t = e.touches[0], dx = t.clientX - d.x, dy = t.clientY - d.y; if (Math.abs(dx) > 8 || Math.abs(dy) > 8) clearTimeout(hold.current); if (!d.on && Math.abs(dy) > 12) { drag.current = null; return; } if (dx > 14 && !dead) { d.on = true; d.dx = Math.min(80, dx - 14); slide(d.dx); } }}
        onTouchEnd={(e) => { clearTimeout(hold.current); if (held.current) { held.current = 0; e.preventDefault(); return; } const d = drag.current; drag.current = null; slide(0); if (d?.on) { e.preventDefault(); if (d.dx > 55 && msg) onReply(msg); } }} onPointerCancel={() => clearTimeout(hold.current)} onTouchCancel={() => { clearTimeout(hold.current); drag.current = null; slide(0); }}>
        {chat.kind === "group" && !own && first && <div className="who" style={tint(msg!.sender)}>{nameOf(msg!.sender)}</div>}
        {!dead && m.fwd && <div className="fwd"><Icon n="fwd" s={14} />Forwarded</div>}
        {!dead && m.reply && <button className="quote" style={tint(m.reply.sender)} onClick={() => onJump(m.reply!.id)}><b>{nameOf(m.reply.sender)}</b><span>{!m.reply.deleted && kindIcon[m.reply.kind] && <Icon n={kindIcon[m.reply.kind]} s={15} />}{m.reply.deleted ? "Message deleted" : quoteText(m.reply)}</span></button>}
        {dead ? <span className="txt">{own ? "You deleted this message" : "This message was deleted"}</span> : <>
          {m.file?.once && <OnceCard m={m} chat={chat} onOnce={onOnce} />}
          {!m.file?.once && (m.kind === "image" || m.kind === "video") && <Media m={m} onView={onView} />}
          {!m.file?.once && m.kind === "audio" && <Voice who={pend ? me : msg!.sender} f={m.file!} src={pend ? pend.preview! : fileUrl(m.file as FileInfo)} />}
          {m.kind === "file" && <FileCard f={m.file!} pend={!!pend} />}
          {m.kind === "call" && <CallCard m={m as Msg} group={chat.kind === "group"} />}{m.kind === "location" && <PlaceCard m={m} />}{m.kind === "contact" && <ContactCard m={m} />}{m.kind === "poll" && <PollCard m={m} />}{m.kind === "event" && <EventCard m={m} />}
          {m.kind === "text" && m.file?.link && m.body.includes(m.file.link.u) && <LinkCard l={m.file.link} />}
          {m.body && !["contact", "poll", "event"].includes(m.kind) && (dare ? <Suspense fallback={<span className="txt">{dare[1]}</span>}><ChatGame id={dare[3]} game={dare[4]} cup={!!dare[5]} words={dare[1]} own={own} at={m.at} /></Suspense> : <span className="txt"><Rich t={m.body} /></span>)}</>}
        {pend?.state === "sending" && pend.progress !== undefined && <div className="prog"><progress value={pend.progress} max={1} aria-label="Upload progress" /><span>{Math.round(pend.progress * 100)}%</span><button onClick={() => discard(pend.cid)}>Cancel</button></div>}
        {pend?.state === "failed" && <div className="fail" role="alert">{pend.error}<span><button onClick={() => retry(pend.cid)}>Try again</button><button onClick={() => discard(pend.cid)}>Delete</button></span></div>}
        <span className="meta">{msg?.exp && !m.file?.once ? <Icon n="timer" s={13} /> : null}{pinned && <Icon n="pin" s={13} w="fill" />}{star && <Icon n="star" s={13} w="fill" />}{msg?.edited && !dead ? "edited " : ""}{hhmm(m.at)}{own && !dead && <Ticks s={pend ? -1 : (tick as 0 | 1 | 2)} />}</span>
        {msg && !dead && <button className="more" aria-label="Message options" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu(msg, r.left, r.bottom); }}><Icon n="down" s={18} /></button>}
      </div>
      {groups.size > 0 && <button className="reacts" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu(msg!, r.left, r.bottom); }} title={[...groups].map(([e, u]) => `${e} ${u.map(nameOf).join(", ")}`).join("\n")} aria-label="Reactions">{[...groups.keys()].join("")}{msg!.reactions.length > 1 && <small>{msg!.reactions.length}</small>}</button>}
    </div>
  );
}, (a, b) => (Object.keys({ ...a, ...b }) as (keyof Props)[]).every((k) => k === "chat" ? a.chat.id === b.chat.id && a.chat.kind === b.chat.kind && a.chat.members.length === b.chat.members.length : a[k] === b[k])); // a new message changes the chat, but not the other messages
export const tickOf = (c: Chat, m: Msg | Pending) => ("state" in m || m.sender !== get().me ? 0 : ticks(c, m));
export const readOf = (c: Chat) => mine(c)?.read ?? 0;
