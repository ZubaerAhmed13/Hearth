import { type ClipboardEvent, type DragEvent, Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Chat, type Msg, type Pending, type Reply, arrived, burn, colourOf, mine, openOnce, pick, pickDone, pinMsg, setAt, setChats, star, unpick, edit, forward, get, guard, loadMore, isSelf, loadUntil, markRead, nameOf, openChat, other, photo, react, remove, sayTyping, sendFile, sendText, startCall, title, toast, useStore } from "../lib/store";
import { type LinkInfo, linkInfo, type Prepared, CHAT_MAX, LINK_MAX, Recorder, clock, fileUrl, prepare, size } from "../lib/files";
import { rpc } from "../lib/api";
import { Bubble, kindWord, preview, quoteText, readOf, sysText, tickOf } from "./Bubble";
import { NewEvent, NewPoll, PickContact, PickPlace } from "./Cards";
import { Act, Actions, Avatar, Confirm, Icon, IconBtn, Item, Pop, Sheet, copy, day, hhmm, tint, when } from "./bits";
import { accentVars, mode, paper } from "../lib/look";
import { ChatLook } from "./Personal";
import { DeleteChats } from "./ChatList";
import { ChatInfo } from "./Info";
import { newMeeting } from "./Settings";

const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const EMOJI = "😀 😃 😄 😁 😆 😅 😂 🤣 🙂 🙃 😉 😊 😇 🥰 😍 😘 😋 😜 🤪 🤗 🤭 🤫 🤔 😐 😏 🙄 😬 😌 😔 😴 🤒 🤧 🥳 😎 🤓 😕 😮 😳 🥺 😢 😭 😱 😤 😡 🤯 💩 👻 🤖 👍 👎 👌 ✌️ 🤞 🤝 👏 🙌 🙏 💪 👋 🤲 🫶 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 ✨ ⭐ 🔥 🎉 🎂 🎁 🎈 ☕ 🍵 🍕 🍔 🍜 🍛 🍎 🍰 ⚽ 🏀 🎮 🎵 📷 ✈️ 🚗 🚲 🏠 🏔️ 🌧️ ☀️ 🌙 🌸 🐱 🐶 ✅ ❌ ❓ ❗ 💯 ⏰ 📍 💡".split(" ");

function usePresence(c: Chat) {
  const [p, setP] = useState<Record<string, number>>({});
  useEffect(() => { let on = true; setP({}); const go = () => document.visibilityState === "visible" && rpc("presence", { p_chat: c.id }).then((x) => on && setP(x)).catch(() => {}); go(); const t = setInterval(go, 20_000); return () => { on = false; clearInterval(t); }; }, [c.id]);
  return p;
}
function Status({ c }: { c: Chat }) {
  const typing = useStore((s) => s.typing[c.id]), live = useStore((s) => s.live), p = usePresence(c);
  if (!live) return <span className="st">Connecting…</span>;
  const t = Object.entries(typing ?? {}).filter(([, v]) => v.until > Date.now());
  if (t.length) return <span className="st hot">{c.kind === "group" ? `${nameOf(t[0][0])} is ` : ""}{t[0][1].what === "voice" ? "recording…" : "typing…"}</span>;
  if (c.kind === "group") return <span className="st">{c.members.map((m) => nameOf(m.u)).join(", ")}</span>;
  const o = other(c), at = o && p[o.id];
  return <span className="st">{!at || o.id === get().me ? "" : p.now - at < 50_000 ? "online" : `seen ${when(at) === hhmm(at) ? "" : `${when(at)} `}${hhmm(at)}`}</span>;
}

export function ChatView({ id }: { id: string }) {
  const c = useStore((s) => s.chats[id]), list = useStore((s) => s.msgs[id]), pendAll = useStore((s) => s.pending), end = useStore((s) => s.end[id]), members = useStore((s) => s.members), ready = useStore((s) => s.ready), plus = useStore((s) => s.plus), stars = useStore((s) => s.stars), sel = useStore((s) => (s.sel?.kind === "msg" ? s.sel : null)), appWall = useStore((s) => s.prefs.wall), goto = useStore((s) => s.goto);
  void useStore((s) => s.prefs.lists);
  const pend = useMemo(() => pendAll.filter((p) => p.chat === id), [pendAll, id]);
  const box = useRef<HTMLDivElement>(null), stick = useRef(true), top = useRef(0), keep = useRef<{ h: number; t: number; first: number } | null>(null);
  const [down, setDown] = useState(false), [menu, setMenu] = useState<{ m: Msg; x: number; y: number } | null>(null), [reply, setReply] = useState<Reply | null>(null), [editing, setEditing] = useState<Msg | null>(null);
  const [flash, setFlash] = useState(0), [info, setInfo] = useState(false), [fwd, setFwd] = useState<Msg[] | null>(null), [del, setDel] = useState<Msg[] | null>(null), [oncem, setOnce] = useState<Msg | null>(null), [delc, setDelc] = useState(false), [clr, setClr] = useState(false), [look, setLook] = useState(false), [pinAt, setPinAt] = useState(0), [more, setMore] = useState<{ x: number; y: number } | null>(null), [seen, setSeen] = useState<Msg | null>(null), [view, setView] = useState<Msg | null>(null), [find, setFind] = useState(false), [meet, setMeet] = useState(false), [drop, setDrop] = useState<File[] | null>(null), [over, setOver] = useState(false);
  const [newFrom] = useState(() => { const s = get().chats[id]; return s?.unread ? readOf(s) : Infinity; });
  const placed = useRef(false), [dots, setDots] = useState(false), alone = c?.kind === "direct" && !isSelf(c) && !other(c);

  const bottom = useCallback((smooth = false) => { const b = box.current; if (b) b.scrollTo({ top: b.scrollHeight, behavior: smooth ? "smooth" : "instant" as ScrollBehavior }); }, []);
  const lastKey = pend.length ? pend[pend.length - 1].cid : list?.length ? list[list.length - 1].cid : "";
  const ownLast = pend.length > 0 || list?.[list.length - 1]?.sender === get().me;
  useLayoutEffect(() => {
    const b = box.current; if (!b || !list) return;
    if (!placed.current) { placed.current = true; const u = b.querySelector(".newline"); if (u) { b.scrollTop = (u as HTMLElement).offsetTop - 90; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; } else bottom(); return; }
    if (keep.current && list[0]?.id !== keep.current.first) { b.scrollTop = keep.current.t + (b.scrollHeight - keep.current.h); keep.current = null; }
    else if (stick.current) bottom();
  }, [list, pend, bottom]);
  useLayoutEffect(() => { if (placed.current && ownLast) { stick.current = true; bottom(); } }, [lastKey]);
  useEffect(() => { const b = box.current; if (!b) return; const o = new ResizeObserver(() => stick.current && bottom()); o.observe(b); if (b.firstElementChild) o.observe(b.firstElementChild); return () => o.disconnect(); }, [bottom, !!list]);
  useEffect(() => { const f = () => { if (stick.current) markRead(id); }; f(); document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, [id, c?.last?.id, down, !!list]);

  const onScroll = () => {
    if (get().sel?.at) pickDone();
    const b = box.current!; const away = b.scrollHeight - b.scrollTop - b.clientHeight;
    // Only scrolling up lets go of the newest message. A picture that loads late does not.
    if (away < 80) stick.current = true; else if (b.scrollTop < top.current - 1) stick.current = false; top.current = b.scrollTop;
    if (away > 300 !== down) setDown(away > 300); else if (stick.current) markRead(id);
    if (b.scrollTop < 400 && list?.length && !end && !keep.current) { keep.current = { h: b.scrollHeight, t: b.scrollTop, first: list[0].id }; const k = keep.current; guard(loadMore(id)).then(() => setTimeout(() => { if (keep.current === k) keep.current = null; }, 200)); }
  };
  const jump = useCallback(async (mid: number) => {
    setFind(false); stick.current = false;
    if (!(await loadUntil(id, mid).catch(() => false))) return toast("That message is no longer here.");
    keep.current = null;
    requestAnimationFrame(() => { document.getElementById(`m${mid}`)?.scrollIntoView({ block: "center" }); stick.current = false; setFlash(mid); setTimeout(() => setFlash(0), 1600); });
  }, [id]);
  const onMenu = useCallback((m: Msg, x: number, y: number) => { if (!m.deleted || m.id) setMenu({ m, x, y }); }, []);
  const onPick = useCallback((m: Msg, at: { x: number; y: number }) => { if (m.kind === "call" && !get().plus) return setMenu({ m, ...at }); pick("msg", String(m.id), at); }, []);
  const startReply = useCallback((m: Msg) => { setEditing(null); setReply({ id: m.id, sender: m.sender, kind: m.kind, body: m.body.slice(0, 160), deleted: false, fname: m.file?.name, dur: m.file?.dur }); }, []);
  const onView = useCallback((m: Msg) => setView(m), []), onOnce = useCallback((m: Msg) => setOnce(m), []);
  useEffect(() => { if (goto && list) { arrived(); jump(goto); } }, [goto, !!list]);
  useEffect(() => () => unpick(), []);
  if (!c) return null;

  const chosen = sel ? (list ?? []).filter((m) => sel.ids.includes(String(m.id))) : [], one = chosen.length === 1 ? chosen[0] : null, tintC = colourOf(c), bg = paper(c.look?.w ?? appWall, mode.dark());
  const canWrite = !c.shut && (!c.announce || mine(c)?.role === "admin"), pins = c.pins ?? [], pinned = pins[pinAt % (pins.length || 1)];
  const starred = (l: Msg[]) => l.length > 0 && l.every((m) => stars[m.id]), copyAll = (l: Msg[]) => copy(l.map((m) => m.body).filter(Boolean).join("\n")).then((ok) => toast(ok ? "Copied" : "Copying is not allowed here"));
  const act = (a: string, l: Msg[]) => {
    const m = l[0]; setMenu(null); setMore(null); if (a !== "del" && a !== "fwd") unpick();
    if (a === "reply") startReply(m); else if (a === "edit") { setReply(null); setEditing(m); } else if (a === "copy") copyAll(l); else if (a === "fwd") setFwd(l); else if (a === "del") setDel(l); else if (a === "info") setSeen(m);
    else if (a === "star") { const on = !starred(l); star(l.map((x) => x.id), on); toast(on ? "Starred. Find it under You." : "Star removed"); } else if (a === "pin") pinMsg(m, !pins.some((x) => x.id === m.id)); else if (a === "select") setTimeout(() => pick("msg", String(m.id)), 0);
  };
  const rows: (Msg | Pending)[] = [...(list ?? []), ...pend];
  const files = (l: FileList | null | undefined) => { const f = [...(l ?? [])]; if (f.length) setDrop(f); };
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  let newShown = false;
  return (
    <section className={`chat paper ${bg.cls} ${tintC ? "tinted" : ""} ${sel ? "picking" : ""}`} style={{ ...tint(c.kind === "group" ? c.id : other(c)?.id ?? c.id), ...(tintC ? accentVars(tintC) : {}), ...bg.style }} aria-label={`Chat with ${title(c)}`} onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={(e) => { if (hasFiles(e)) { e.preventDefault(); setOver(false); files(e.dataTransfer.files); } }}>
      {sel ? <header className="bar pickb"><IconBtn n="close" label="Cancel" onClick={unpick} /><b role="status">{sel.ids.length} selected</b></header> : <header className="bar">
        <IconBtn n="back" label="Back to chats" className="onlyphone" onClick={() => history.state?.chat ? history.back() : openChat(null)} />
        <button className="peer" onClick={() => setInfo(true)}><Avatar id={c.kind === "group" ? c.id : other(c)?.id ?? c.id} name={title(c)} src={photo(c)} size={42} group={c.kind === "group"} /><span><b>{title(c)}{!!c.ttl && <Icon n="timer" s={16} />}</b><Status c={c} /></span></button>
        {ready && c.members.length > 1 && !c.shut && <><IconBtn n="video" label="Video call" onClick={() => startCall(id, true)} /><IconBtn n="phone" label="Voice call" onClick={() => startCall(id, false)} /></>}
        <IconBtn n="more" w="bold" label="Chat menu" onClick={() => setDots(true)} />
      </header>}
      {pinned && !sel && <div className="pinbar"><button onClick={() => { jump(pinned.id); if (pins.length > 1) setPinAt((pinAt + 1) % pins.length); }}><Icon n="pin" s={18} w="fill" /><span><b>{pins.length > 1 ? `Pinned message ${(pinAt % pins.length) + 1} of ${pins.length}` : "Pinned message"}</b><small>{preview(pinned)}</small></span></button>{canWrite && <IconBtn n="close" label="Unpin this message" onClick={() => pinMsg(pinned, false)} />}</div>}
      <div className="msgs" ref={box} onScroll={onScroll} role="log" aria-label="Messages">
        <div className="col">
          {!list && <p className="note">Loading messages…</p>}
          {list && !end && <p className="note">Loading older messages…</p>}
          {list && end && !rows.length && <div className="hello"><Avatar id={c.kind === "group" ? c.id : other(c)?.id ?? c.id} name={title(c)} src={photo(c)} size={104} group={c.kind === "group"} /><h2>{title(c)}</h2><p>No messages yet.</p><button className="btn" onClick={() => sendText(id, "👋", null)}>Send a wave 👋</button></div>}
          {rows.map((m, i) => {
            const p = rows[i - 1], n = rows[i + 1], who = (x?: Msg | Pending) => (!x ? "" : x.kind === "system" ? "~" : "state" in x ? get().me : x.sender);
            const nd = !p || new Date(p.at).toDateString() !== new Date(m.at).toDateString(), near = (a?: Msg | Pending, b?: Msg | Pending) => !!a && !!b && who(a) === who(b) && Math.abs(a.at - b.at) < 300_000;
            const isNew = !newShown && !("state" in m) && m.id > newFrom && m.sender !== get().me && m.kind !== "system"; if (isNew) newShown = true;
            return (
              <Fragment key={"state" in m ? m.cid : m.cid || m.id}>
                {nd && <div className="day"><span>{day(m.at)}</span></div>}
                {isNew && <div className="newline"><span>New messages</span></div>}
                {m.kind === "system" ? <div className="sys">{sysText(m as Msg)}</div>
                  : <Bubble m={m} chat={c} first={nd || isNew || !near(p, m)} last={!near(m, n)} flash={"id" in m && m.id === flash} onMenu={onMenu} onReply={startReply} onJump={jump} onView={onView} onOnce={onOnce} onPick={onPick} star={"id" in m && !!stars[m.id]} pinned={"id" in m && pins.some((x) => x.id === (m as Msg).id)} picking={!!sel} picked={"id" in m && !!sel?.ids.includes(String(m.id))} tick={tickOf(c, m)} />}
              </Fragment>
            );
          })}
        </div>
      </div>
      {down && <button className="tobottom" onClick={() => { stick.current = true; bottom(true); }} aria-label="Go to newest message"><Icon n="down" />{c.unread > 0 && <span className="badge">{c.unread}</span>}</button>}
      {sel ? <Actions label="What to do with these messages">{one && canWrite && !one.deleted && <Act n="reply" t="Reply" go={() => act("reply", chosen)} />}{chosen.some((m) => m.body && m.kind !== "call") && <Act n="copy" t="Copy" go={() => act("copy", chosen)} />}{chosen.length > 0 && chosen.every(canFwd) && <Act n="fwd" t="Forward" go={() => act("fwd", chosen)} />}{plus && chosen.every((m) => !m.deleted && !m.file?.once) && <Act n="star" w={starred(chosen) ? "fill" : "regular"} t={starred(chosen) ? "Unstar" : "Star"} go={() => act("star", chosen)} />}<Act n="trash" t="Delete" red go={() => act("del", chosen)} />{one && !one.deleted && <Act n="dots" w="bold" t="More" go={setMore} />}</Actions>
        : alone ? <footer className="closed">This account was deleted. You can still read the messages.</footer> : c.shut ? <footer className="closed">You are no longer in the same circle. You can still read the messages.</footer> : !canWrite ? <footer className="closed">Only admins can write here.</footer> : <Composer key={id} c={c} reply={reply} editing={editing} clear={() => { setReply(null); setEditing(null); }} onFiles={files} />}
      {over && <div className="dropzone">Drop files to send them here</div>}

      {menu && <Menu {...menu} c={c} plus={plus} star={starred([menu.m])} pin={pins.some((x) => x.id === menu.m.id)} write={canWrite} close={() => setMenu(null)} act={(a) => act(a, [menu.m])} />}
      {one && sel?.at && !one.deleted && !c.shut && <Quick m={one} at={sel.at} />}
      {more && one && <Pop x={more.x} y={more.y - 180} close={() => setMore(null)} label="More options">{canEdit(one) && <Item n="edit" t="Edit" go={() => act("edit", chosen)} />}{plus && canWrite && <Item n={pins.some((x) => x.id === one.id) ? "unpin" : "pin"} t={pins.some((x) => x.id === one.id) ? "Unpin" : "Pin in this chat"} go={() => act("pin", chosen)} />}{one.sender === get().me && c.members.length > 1 && <Item n="info" t="Info" go={() => act("info", chosen)} />}{!c.shut && <Item n="smile" t="React" go={() => { setMore(null); reactAt(more); }} />}</Pop>}
      {dots && <div className="veil clear" onClick={() => setDots(false)}><div className="menu top" role="menu"><Item n="info" t={c.kind === "group" ? "Group info" : "Contact info"} go={() => setInfo(true)} /><Item n="search" t="Search in this chat" go={() => setFind(true)} /><Item n={c.muted ? "bell" : "mute"} t={c.muted ? "Unmute" : "Mute"} go={() => (plus ? setChats([id], { muted: !c.muted }) : guard(rpc("chat_prefs", { p_chat: id, p_muted: !c.muted, p_pinned: c.pinned })))} />{plus && <Item n="palette" t="Theme and wallpaper" go={() => setLook(true)} />}{c.members.length > 1 && !c.shut && <Item n="link" t="Send a meeting link" go={() => setMeet(true)} />}<Item n="broom" t="Clear chat" go={() => setClr(true)} /><Item n="trash" t="Delete chat" red go={() => setDelc(true)} /></div></div>}
      {look && <ChatLook c={c} onClose={() => setLook(false)} />}{delc && <DeleteChats ids={[id]} onClose={() => setDelc(false)} />}{clr && <Confirm title="Clear this chat?" text="All messages disappear for you. Other people keep them." yes="Clear chat" onClose={() => setClr(false)} onYes={() => guard(rpc("clear_chat", { p_chat: id }))} />}
      {oncem && <OnceView m={oncem} onClose={() => setOnce(null)} />}
      {meet && <Confirm title="Start a meeting?" text={`A link to join is sent to ${c.kind === "group" ? `everyone in ${title(c)}` : title(c)}.`} yes="Start meeting" calm onClose={() => setMeet(false)} onYes={() => { const w = window.open("", "_blank"); guard(newMeeting(c.kind === "group" ? title(c) : "").then((x) => { sendText(id, `Join my meeting: ${x.url}`, null); if (w) w.location.href = x.url; else location.href = x.url; }, (e) => { w?.close(); throw e; })); }} />}
      {info && <ChatInfo c={c} onClose={() => setInfo(false)} />}
      {fwd && <Forward l={fwd} onClose={() => { setFwd(null); unpick(); }} />}
      {del && <Delete l={del} c={c} onClose={() => { setDel(null); unpick(); }} />}
      {seen && <Sheet title="Message info" onClose={() => setSeen(null)}><ul className="plain">{c.members.filter((x) => x.u !== seen.sender).map((x) => <li key={x.u} className="person"><Avatar id={x.u} name={members[x.u]?.name ?? "?"} src={members[x.u]?.avatar} size={38} /><span><b>{nameOf(x.u)}</b><small>{x.read >= seen.id ? "Read" : x.got >= seen.id ? "Delivered" : "Not delivered yet"}</small></span></li>)}</ul></Sheet>}
      {view && <Viewer m={view} onClose={() => setView(null)} />}
      {find && <Find chat={c} onClose={() => setFind(false)} onPick={(m) => jump(m.id)} />}
      {drop && <SendFiles files={drop} name={title(c)} onClose={() => setDrop(null)} once={plus && c.members.length > 1} onSend={(p, cap) => { p.forEach((x, i) => sendFile(id, x, i === p.length - 1 ? cap : "", i === 0 ? reply : null)); setReply(null); setDrop(null); }} />}
    </section>
  );
}

const canEdit = (m: Msg) => !m.deleted && m.sender === get().me && !m.file?.once && ["text", "image", "video", "file", "audio"].includes(m.kind) && Date.now() - m.at < 3.6e6;
const canFwd = (m: Msg) => !m.deleted && m.kind !== "call" && !m.file?.once;
const reactAt = (at: { x: number; y: number }) => setAt(at);
/** Reactions next to a picked message. */
function Quick({ m, at }: { m: Msg; at: { x: number; y: number } }) {
  const [all, setAll] = useState(false), ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ left: -999, top: 0 }), mineR = m.reactions.find((r) => r.u === get().me)?.e;
  useEffect(() => { const id = requestAnimationFrame(() => { // after the bars at the top and bottom have changed
    const b = document.querySelector(`#m${m.id} .bub`)?.getBoundingClientRect(), e = ref.current; if (!e) return; const w = e.offsetWidth, h = e.offsetHeight, up = b ? b.top - h - 8 : at.y - h;
    setPos({ left: Math.max(8, Math.min(b ? (m.sender === get().me ? b.right - w : b.left) : at.x, innerWidth - w - 8)), top: Math.max(70, up > 70 || !b ? up : Math.min(b.bottom + 8, innerHeight - h - 110)) }); }); return () => cancelAnimationFrame(id); }, [all, m.id]);
  return <div className={`quickbar ${all ? "all" : ""}`} ref={ref} style={pos} role="group" aria-label="React">{(all ? EMOJI : QUICK).map((e) => <button key={e} className={mineR === e ? "on" : ""} aria-label={`React with ${e}`} onClick={() => { unpick(); guard(react(m, e)); }}>{e}</button>)}{!all && <button onClick={() => setAll(true)} aria-label="More reactions"><Icon n="plus" s={20} /></button>}</div>;
}
function Menu({ m, x, y, c, close, act, plus, star: st, pin, write }: { m: Msg; x: number; y: number; c: Chat; close: () => void; act: (a: string) => void; plus: boolean; star: boolean; pin: boolean; write: boolean }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ left: -999, top: -999 }), [all, setAll] = useState(false);
  const me = get().me, own = m.sender === me, mineR = m.reactions.find((r) => r.u === me)?.e;
  useLayoutEffect(() => { const e = ref.current!; setPos({ left: Math.max(8, Math.min(x, innerWidth - e.offsetWidth - 8)), top: Math.max(8, Math.min(y, innerHeight - e.offsetHeight - 8)) }); }, [x, y, all]);
  useEffect(() => { ref.current?.focus(); const k = (e: KeyboardEvent) => e.key === "Escape" && close(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const pick = (e: string) => { close(); guard(react(m, e)); };
  const It = ({ a, n, t, red }: { a: string; n: string; t: string; red?: boolean }) => <button className={red ? "red" : ""} onClick={() => act(a)}><Icon n={n} s={20} />{t}</button>;
  return (
    <div className="veil" onClick={(e) => e.target === e.currentTarget && close()} onContextMenu={(e) => { e.preventDefault(); close(); }}>
      <div className="menu" ref={ref} tabIndex={-1} style={pos}>
        {!m.deleted && !c.shut && <div className={`quick ${all ? "all" : ""}`}>{(all ? EMOJI : QUICK).map((e) => <button key={e} className={mineR === e ? "on" : ""} onClick={() => pick(e)} aria-label={`React with ${e}`}>{e}</button>)}{!all && <button onClick={() => setAll(true)} aria-label="More reactions"><Icon n="plus" s={20} /></button>}</div>}
        {!all && <>
          {!m.deleted && write && <It a="reply" n="reply" t="Reply" />}
          {!m.deleted && m.body && m.kind !== "call" && <It a="copy" n="copy" t="Copy text" />}
          {canFwd(m) && <It a="fwd" n="fwd" t="Forward" />}
          {plus && !m.deleted && !m.file?.once && <It a="star" n="star" t={st ? "Remove star" : "Star"} />}
          {plus && !m.deleted && write && <It a="pin" n={pin ? "unpin" : "pin"} t={pin ? "Unpin" : "Pin in this chat"} />}
          {canEdit(m) && <It a="edit" n="edit" t="Edit" />}
          {own && !m.deleted && c.members.length > 1 && <It a="info" n="info" t="Info" />}
          {plus && <It a="select" n="select" t="Select" />}
          <It a="del" n="trash" t="Delete" red /></>}
      </div>
    </div>
  );
}
function Delete({ l, c, onClose }: { l: Msg[]; c: Chat; onClose: () => void }) {
  const me = get().me, admin = c.kind === "group" && c.members.some((x) => x.u === me && x.role === "admin"), can = l.length > 0 && l.every((m) => !m.deleted && (m.sender === me || admin)) && c.members.length > 1;
  const go = (all: boolean) => { onClose(); guard((async () => { for (const m of l) await remove(m, all); })()); };
  return <Sheet title={l.length === 1 ? "Delete message?" : `Delete ${l.length} messages?`} onClose={onClose}><div className="stack">{can && <button className="btn danger" onClick={() => go(true)}>Delete for everyone</button>}<button className={`btn ${can ? "ghost" : "danger"}`} onClick={() => go(false)}>Delete for me</button><button className="btn ghost" onClick={onClose}>Cancel</button></div></Sheet>;
}
/** Shows a view-once photo, video or voice message. It is loaded in one go, and closing it is final. */
function OnceView({ m, onClose }: { m: Msg; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), got = useRef<{ file: { id: string }; last: boolean } | null>(null), [src, setSrc] = useState(""), [err, setErr] = useState(""), busy = useRef(false);
  const load = async () => {
    if (busy.current) return; busy.current = true; setErr("");
    try { got.current ??= await openOnce(m); const r = await fetch(fileUrl(got.current.file), { cache: "no-store" }); if (!r.ok) throw new Error(r.status === 404 ? "gone" : "net"); setSrc(URL.createObjectURL(await r.blob())); if (got.current.last) burn(got.current.file.id); }
    catch (e: any) { setErr(got.current && e.message !== "gone" ? "The connection dropped. Try again before you close this." : e.code === "already_opened" ? "You have already opened this." : "This is no longer available."); } busy.current = false;
  };
  useEffect(() => { ref.current!.showModal(); load(); }, []);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  return <dialog className="viewer" ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label="View once"><header><span><b>{nameOf(m.sender)}</b><small>You can open this one time</small></span><IconBtn n="close" label="Close" onClick={onClose} /></header><div className="stage" onContextMenu={(e) => e.preventDefault()}>{err ? <div className="stack"><p role="alert">{err}</p>{got.current && <button className="btn sun" onClick={load}>Try again</button>}</div> : !src ? <p role="status">Opening…</p> : m.kind === "image" ? <img src={src} alt="View once photo" draggable={false} /> : m.kind === "video" ? <video src={src} controls controlsList="nodownload noremoteplayback" disablePictureInPicture autoPlay playsInline /> : <audio src={src} controls controlsList="nodownload" autoPlay />}</div>{m.body && <p>{m.body}</p>}</dialog>;
}
export function Pick({ onDone, label }: { onDone: (ids: string[]) => void; label: string }) {
  const chats = useStore((s) => s.chats), open = useStore((s) => s.unlocked), [sel, setSel] = useState<string[]>([]), [q, setQ] = useState("");
  const l = Object.values(chats).filter((c) => (!c.locked || open) && !c.shut && (!c.announce || mine(c)?.role === "admin") && title(c).toLowerCase().includes(q.toLowerCase())).sort((a, b) => (b.last?.id ?? 0) - (a.last?.id ?? 0));
  return <><input className="field" placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search chats" /><ul className="plain scroll">{l.map((c) => <li key={c.id}><label className="person"><Avatar id={other(c)?.id ?? c.id} name={title(c)} src={photo(c)} size={38} group={c.kind === "group"} /><span><b>{title(c)}</b></span><input type="checkbox" checked={sel.includes(c.id)} onChange={(e) => setSel(e.target.checked ? [...sel, c.id] : sel.filter((x) => x !== c.id))} /></label></li>)}</ul><button className="btn" disabled={!sel.length} onClick={() => onDone(sel)}>{label}</button></>;
}
const Forward = ({ l, onClose }: { l: Msg[]; onClose: () => void }) => <Sheet title="Forward to" onClose={onClose}><Pick label="Forward" onDone={(ids) => { onClose(); guard((async () => { for (const m of l) await forward(m, ids); })().then(() => toast(ids.length === 1 ? "Forwarded" : `Forwarded to ${ids.length} chats`))); }} /></Sheet>;

function Viewer({ m, onClose }: { m: Msg; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), [zoom, setZoom] = useState(false);
  useEffect(() => ref.current!.showModal(), []);
  return (
    <dialog className="viewer" ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={m.kind === "image" ? "Photo" : "Video"}>
      <header><span><b>{nameOf(m.sender)}</b><small>{day(m.at)}, {hhmm(m.at)}</small></span><a className="ib" href={fileUrl(m.file!, true)} download={m.file!.name} aria-label="Download"><Icon n="get" /></a><IconBtn n="close" label="Close" onClick={onClose} /></header>
      <div className={`stage ${zoom ? "zoom" : ""}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
        {m.kind === "image" ? <img src={fileUrl(m.file!)} alt={m.body || "Photo"} onClick={() => setZoom(!zoom)} /> : <video src={fileUrl(m.file!)} controls autoPlay playsInline />}
      </div>
      {m.body && <p>{m.body}</p>}
    </dialog>
  );
}

export function Find({ chat, onClose, onPick }: { chat: Chat | null; onClose: () => void; onPick: (m: Msg) => void }) {
  const [q, setQ] = useState(""), [r, setR] = useState<Msg[] | null>(null);
  useEffect(() => { if (q.trim().length < 2) return setR(null); let on = true; const t = setTimeout(() => guard(rpc<Msg[]>("search_messages", { p_q: q, p_chat: chat?.id ?? null })).then((x) => on && x && setR(x)), 250); return () => { on = false; clearTimeout(t); }; }, [q, chat?.id]);
  return <Sheet title={chat ? "Search in this chat" : "Search messages"} onClose={onClose}><input className="field" autoFocus placeholder="Words or file name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search messages" />{r && !r.length && <p className="note">No messages found.</p>}<ul className="plain scroll">{r?.map((m) => <li key={m.id}><button className="hit" onClick={() => onPick(m)}><b>{nameOf(m.sender)}</b><small>{when(m.at)}</small><span>{preview(m)}</span></button></li>)}</ul></Sheet>;
}

function SendFiles({ files, name, onClose, onSend, once }: { files: File[]; name: string; once: boolean; onClose: () => void; onSend: (p: Prepared[], cap: string) => void }) {
  const [asFile, setAsFile] = useState(false), [prep, setPrep] = useState<Prepared[] | null>(null), [cap, setCap] = useState(""), [o1, setO1] = useState(false);
  const tooBig = files.find((f) => f.size > LINK_MAX), empty = files.find((f) => !f.size), big = files.some((f) => f.size > CHAT_MAX), pics = files.some((f) => /^(image|video)\//.test(f.type));
  useEffect(() => { let on = true; setPrep(null); (async () => { const out: Prepared[] = []; for (const f of files.slice(0, 20)) out.push(await prepare(f, asFile)); if (on) setPrep(out); })(); return () => { on = false; }; }, [files, asFile]);
  const can1 = once && !asFile && !big && !!prep?.length && prep.every((p) => p.kind === "image" || p.kind === "video");
  const bad = tooBig ? `${tooBig.name} is larger than 3 GB.` : empty ? `${empty.name} is empty.` : "";
  return (
    <Sheet title={`Send to ${name}`} onClose={onClose}>
      <div className="thumbs">{prep ? prep.map((p, i) => p.kind === "image" ? <img key={i} src={p.preview} alt={p.name} /> : p.kind === "video" ? <video key={i} src={p.preview} muted playsInline /> : <div key={i} className="fcard"><span className="fi"><Icon n="file" /></span><span className="ft"><b>{p.name}</b><small>{size(p.blob.size)}</small></span></div>) : <p className="note">Getting files ready…</p>}</div>
      {files.length > 20 && <p className="hint">Only the first 20 files will be sent.</p>}
      {big && !bad && <p className="hint">Files over 100 MB are sent as a link that works for 7 days.</p>}
      {bad && <p className="err" role="alert">{bad}</p>}
      {pics && <label className="check"><input type="checkbox" checked={asFile} onChange={(e) => setAsFile(e.target.checked)} />Send in original quality, as files</label>}
      {can1 && <label className="check"><input type="checkbox" checked={o1} onChange={(e) => setO1(e.target.checked)} />View once: it disappears after it was opened</label>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (prep && !bad) onSend(can1 && o1 ? prep.map((p) => ({ ...p, meta: { ...p.meta, once: true } })) : prep, cap.trim()); }}><input className="field" placeholder="Add a caption" value={cap} onChange={(e) => setCap(e.target.value)} maxLength={2000} aria-label="Caption" /><button className="ib solid" disabled={!prep || !!bad} aria-label="Send"><Icon n="send" /></button></form>
    </Sheet>
  );
}

const drafts: Record<string, string> = {};
function Composer({ c, reply, editing, clear, onFiles }: { c: Chat; reply: Reply | null; editing: Msg | null; clear: () => void; onFiles: (f: FileList | null) => void }) {
  const [t, setT] = useState(drafts[c.id] ?? ""), [emo, setEmo] = useState(false), [att, setAtt] = useState(false), [sheet, setSheet] = useState<"" | "place" | "contact" | "poll" | "event">(""), [rec, setRec] = useState<Recorder | null>(null), [, tick] = useState(0), [v1, setV1] = useState(false), [lk, setLk] = useState<{ u: string; i: LinkInfo | null } | null>(null), no = useRef<string[]>([]), plus = useStore((s) => s.plus);
  const ta = useRef<HTMLTextAreaElement>(null), pic = useRef<HTMLInputElement>(null), any = useRef<HTMLInputElement>(null), cam = useRef<HTMLInputElement>(null), recRef = useRef<Recorder | null>(null);
  const touch = matchMedia("(pointer: coarse)").matches, ready = useStore((s) => s.ready);
  useEffect(() => { if (!touch) ta.current?.focus(); return () => recRef.current?.cancel(); }, []);
  useEffect(() => { if (editing) { setT(editing.body); ta.current?.focus(); } }, [editing]);
  useEffect(() => { if (reply) ta.current?.focus(); }, [reply]);
  useEffect(() => { if (!editing) drafts[c.id] = t; }, [t, editing]);
  useLayoutEffect(() => { const x = ta.current; if (x) { x.style.height = "auto"; x.style.height = `${Math.min(x.scrollHeight, 140)}px`; } }, [t, rec]);
  const url = plus && !editing ? /https?:\/\/[^\s<]+[^\s<.,:;"')\]!?]/.exec(t)?.[0] ?? "" : "";
  useEffect(() => { if (!url || url.startsWith(location.origin) || no.current.includes(url)) return setLk(null); if (lk?.u === url) return; let on = true; const w = setTimeout(() => linkInfo(url).then((i) => on && setLk(i ? { u: url, i } : null)).catch(() => {}), 500); return () => { on = false; clearTimeout(w); }; }, [url]);
  const stop = () => { clear(); if (editing) setT(""); };
  const send = () => {
    const v = t.trim(); if (!v) return;
    if (editing) { const m = editing; if (v !== m.body) guard(edit(m, v)); } else for (let i = 0; i < v.length; i += 8000) sendText(c.id, v.slice(i, i + 8000), i ? null : reply, false, i ? null : lk?.i ?? null);
    setT(""); setLk(null); setEmo(false); clear(); ta.current?.focus();
  };
  const put = (e: string) => { const x = ta.current!, a = x.selectionStart, b = x.selectionEnd; setT(t.slice(0, a) + e + t.slice(b)); requestAnimationFrame(() => { x.selectionStart = x.selectionEnd = a + e.length; }); };
  const record = async () => {
    const r = new Recorder(); recRef.current = r;
    try { await r.start(() => { tick((n) => n + 1); sayTyping(c.id, "voice"); }); setRec(r); } catch { recRef.current = null; toast("Hearth needs permission to use the microphone."); }
  };
  const endRec = async (ok: boolean) => { const r = recRef.current; recRef.current = null; setRec(null); if (!r) return; if (!ok || Date.now() - r.started < 700) return r.cancel(); const p = await r.stop(); if (v1) p.meta.once = true; setV1(false); sendFile(c.id, p, "", reply); clear(); };
  const paste = (e: ClipboardEvent) => { if (e.clipboardData.files.length) { e.preventDefault(); onFiles(e.clipboardData.files); } };
  const pickIn = (ref: typeof pic, p: object) => <input ref={ref} type="file" hidden {...p} onChange={(e) => { const dt = new DataTransfer(); [...(e.target.files ?? [])].forEach((f) => dt.items.add(f)); onFiles(dt.files); e.target.value = ""; }} />;
  if (rec) return (
    <footer className="comp"><IconBtn n="trash" label="Discard recording" onClick={() => endRec(false)} /><div className="recbar"><span className="dot" /><b>{clock((Date.now() - rec.started) / 1000)}</b><div className="live">{rec.levels.slice(-48).map((l, i) => <i key={i} style={{ height: `${Math.max(10, l * 100)}%` }} />)}</div></div>{plus && c.members.length > 1 && <button className={`ib onceb ${v1 ? "lit" : ""}`} aria-pressed={v1} aria-label="Listen once" title="Listen once" onClick={() => { setV1(!v1); toast(v1 ? "They can listen as often as they like" : "They can listen to this one time"); }}><Icon n="one" w={v1 ? "fill" : "regular"} /></button>}<IconBtn n="send" label="Send voice message" className="solid" onClick={() => endRec(true)} /></footer>
  );
  return (
    <footer className="comp">
      {(reply || editing) && <div className="ctx"><Icon n={editing ? "edit" : "reply"} s={18} /><span><b>{editing ? "Edit message" : `Reply to ${nameOf(reply!.sender)}`}</b><small>{editing ? editing.body || kindWord(editing.kind) : quoteText(reply!)}</small></span><IconBtn n="close" label="Cancel" onClick={stop} /></div>}
      {lk?.i && !editing && <div className="ctx lkp">{lk.i.th && <img src={lk.i.th} alt="" />}<span><b>{lk.i.t}</b><small>{lk.i.s}</small></span><IconBtn n="close" label="Send without preview" onClick={() => { no.current.push(lk.u); setLk(null); }} /></div>}
      {emo && <div className="emo">{EMOJI.map((e) => <button key={e} onClick={() => put(e)}>{e}</button>)}</div>}
      {!editing && <IconBtn n="smile" label="Emoji" className={emo ? "lit" : ""} onClick={() => { setEmo(!emo); setAtt(false); }} />}
      <div className="inp"><textarea ref={ta} rows={1} value={t} placeholder="Message" aria-label="Message" enterKeyHint={touch ? "enter" : "send"} onPaste={paste} onChange={(e) => { setT(e.target.value); if (e.target.value && !editing) sayTyping(c.id); }}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !touch && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } else if (e.key === "Escape") stop(); }} /></div>
      {!editing && <IconBtn n="clip" label="Attach" className={att ? "lit" : ""} onClick={() => { if (!att) ta.current?.blur(); setAtt(!att); setEmo(false); }} />}
      {touch && !editing && !t.trim() && <IconBtn n="camera" label="Open camera" onClick={() => cam.current!.click()} />}
      {t.trim() || editing || !Recorder.supported() ? <IconBtn n={editing ? "check" : "send"} label={editing ? "Save" : "Send"} className="solid" onClick={send} disabled={!t.trim()} /> : <IconBtn n="mic" label="Record a voice message" className="solid" onClick={record} />}
      {att && <div className="att">{([["image", "Gallery", "a3", () => pic.current!.click()], ...(touch ? [["camera", "Camera", "a2", () => cam.current!.click()]] : []), ...(ready ? [["map", "Location", "a4", () => setSheet("place")], ["person", "Contact", "a6", () => setSheet("contact")]] : []), ["file", "Document", "a0", () => any.current!.click()], ...(ready ? [["poll", "Poll", "a1", () => setSheet("poll")], ["cal", "Event", "a5", () => setSheet("event")]] : [])] as [string, string, string, () => void][]).map(([n, l, k, go]) => <button key={l} onClick={() => { setAtt(false); go(); }}><i className={k}><Icon n={n} s={25} w="fill" /></i>{l}</button>)}</div>}
      {sheet === "place" && <PickPlace chat={c.id} onClose={() => setSheet("")} />}{sheet === "contact" && <PickContact chat={c.id} onClose={() => setSheet("")} />}{sheet === "poll" && <NewPoll chat={c.id} onClose={() => setSheet("")} />}{sheet === "event" && <NewEvent chat={c.id} onClose={() => setSheet("")} />}
      {pickIn(pic, { accept: "image/*,video/*", multiple: true })}{pickIn(any, { multiple: true })}{pickIn(cam, { accept: "image/*", capture: "environment" })}
    </footer>
  );
}
export { Confirm };
