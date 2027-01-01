import "@fontsource-variable/onest";
import "./style.css";
import { Component, Suspense, type ReactNode, lazy, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Chat, type Msg, get, guard, nameOf, openChat, refuseCall, shrinkCall, takeCall, other, photo, signOut, start, startDirect, title, useStore } from "./lib/store";
import { Approve, Join, Login, Mark } from "./ui/Auth";
import { ChatView, Find } from "./ui/ChatView";
import { NewChat } from "./ui/Info";
import { FilesPage, MeetingsPage, SharePage, YouPage, theme } from "./ui/Settings";
import { Ticks, preview, tickOf } from "./ui/Bubble";
import { Avatar, Icon, IconBtn, colourPeople, when } from "./ui/bits";

const CallScreen = lazy(() => import("./meet/CallScreen")), Incoming = lazy(() => import("./meet/CallScreen").then((m) => ({ default: m.Incoming })));
const MeetPage = lazy(() => import("./meet/Meet").then((m) => ({ default: m.MeetPage })));

function Row({ c, on }: { c: Chat; on: boolean }) {
  const typing = useStore((s) => s.typing[c.id]), pend = useStore((s) => s.pending.findLast((p) => p.chat === c.id)), members = useStore((s) => s.members);
  void members;
  const t = Object.entries(typing ?? {}).find(([, v]) => v.until > Date.now()), m = pend ?? c.last, me = get().me, own = !!m && ("state" in m || m.sender === me);
  return (
    <li><button className={`crow ${on ? "on" : ""}`} onClick={() => openChat(c.id)} aria-current={on || undefined}>
      <Avatar id={c.kind === "group" ? c.id : other(c)?.id ?? c.id} name={title(c)} src={photo(c)} size={54} group={c.kind === "group"} />
      <span className="cr"><span className="ct"><b>{title(c)}</b><time className={c.unread ? "hot" : ""}>{m ? when(m.at) : ""}</time></span>
        <span className="cb"><span className="pv">{t ? <em>{c.kind === "group" ? `${nameOf(t[0])}: ` : ""}{t[1].what === "voice" ? "recording…" : "typing…"}</em> : m ? <>{own && m.kind !== "system" && !("deleted" in m && m.deleted) && <Ticks s={"state" in m ? -1 : (tickOf(c, m) as 0)} />}{c.kind === "group" && m.kind !== "system" && !own ? `${nameOf((m as Msg).sender).split(" ")[0]}: ` : ""}{preview(m)}</> : "No messages yet"}</span>
          {c.muted && <Icon n="mute" s={16} />}{c.pinned && <Icon n="pin" s={16} />}{c.unread > 0 && <span className={`badge ${c.muted ? "quiet" : ""}`} aria-label={`${c.unread} unread`}>{c.unread > 99 ? "99+" : c.unread}</span>}</span></span>
    </button></li>
  );
}

const TABS = [["chats", "Chats", "chats"], ["meet", "Meetings", "video"], ["files", "Files", "folder"], ["you", "You", "person"]] as const;
type Tab = (typeof TABS)[number][0];

/** The faces of your people. One tap starts a chat. */
function Faces() {
  const members = useStore((s) => s.members), me = useStore((s) => s.me), chats = useStore((s) => s.chats);
  const l = useMemo(() => { const at = new Map(Object.values(chats).filter((c) => c.kind === "direct").map((c) => [other(c)?.id, c.last?.id ?? 0])); return Object.values(members).filter((m) => m.id !== me && !m.disabled).sort((a, b) => (at.get(b.id) ?? 0) - (at.get(a.id) ?? 0) || a.name.localeCompare(b.name)); }, [members, me, chats]);
  if (l.length < 2) return null;
  return <ul className="faces" aria-label="People">{l.map((m) => <li key={m.id}><button onClick={() => guard(startDirect(m.id))}><Avatar id={m.id} name={m.name} src={m.avatar} size={62} /><span>{m.name}</span></button></li>)}</ul>;
}

function Calls() {
  const key = useStore((s) => s.call?.key), ring = useStore((s) => s.ring);
  useEffect(() => { const t = setTimeout(() => import("./meet/CallScreen").catch(() => {}), 2500); return () => clearTimeout(t); }, []); // ready before the first call
  useEffect(() => { if (key && !history.state?.call) history.pushState({ chat: 1, call: 1 }, ""); }, [key]);
  return <Suspense fallback={null}>{key && <CallScreen key={key} />}{ring && <Incoming key={`r${ring.id}`} take={() => takeCall(ring)} refuse={() => refuseCall(ring)} />}</Suspense>;
}

function Home() {
  const chats = useStore((s) => s.chats), active = useStore((s) => s.active), live = useStore((s) => s.live), me = useStore((s) => s.members[s.me]), pend = useStore((s) => s.pending), alone = useStore((s) => Object.keys(s.members).length < 2);
  const members = useStore((s) => s.members); useMemo(() => colourPeople(Object.keys(members)), [members]);
  const [q, setQ] = useState(""), [open, setOpen] = useState<"" | "new" | "find">(""), [slow, setSlow] = useState(false), [tab, setTab] = useState<Tab>("chats"), [seen, setSeen] = useState<Tab[]>(["chats"]), [show, setShow] = useState<"all" | "unread" | "group">("all");
  useEffect(() => { if (live) return setSlow(false); const t = setTimeout(() => setSlow(true), 3000); return () => clearTimeout(t); }, [live]);
  const go = (t: Tab) => { setTab(t); setSeen((s) => (s.includes(t) ? s : [...s, t])); };
  useEffect(() => { if (active) setTab("chats"); }, [active]);
  const base = useMemo(() => { const at = (c: Chat) => Math.max(c.last?.at ?? 0, pend.findLast((p) => p.chat === c.id)?.at ?? 0) || (c.kind === "group" ? c.created : 0); return Object.values(chats).filter((c) => c.last || c.kind === "group" || c.id === active || pend.some((p) => p.chat === c.id)).sort((a, b) => +b.pinned - +a.pinned || at(b) - at(a)); }, [chats, active, pend]);
  const list = base.filter((c) => title(c).toLowerCase().includes(q.toLowerCase()) && (show === "all" || (show === "group" ? c.kind === "group" : c.unread > 0 || c.id === active)));
  const unread = Object.values(chats).reduce((n, c) => n + (c.muted ? 0 : c.unread), 0);
  useEffect(() => { document.title = unread ? `(${unread}) Hearth` : "Hearth"; (navigator as any)[unread ? "setAppBadge" : "clearAppBadge"]?.(unread || undefined)?.catch?.(() => {}); }, [unread]);
  // The phone's back button closes the chat instead of the app.
  useEffect(() => { if (active && !history.state?.chat) history.pushState({ chat: 1 }, ""); }, [active]);
  useEffect(() => { const f = () => { const s = get(); if (s.call && !s.small) shrinkCall(true); else openChat(null); }; addEventListener("popstate", f); return () => removeEventListener("popstate", f); }, []);
  return (
    <div className={`app ${active && tab === "chats" ? "has" : ""} t-${tab}`}>
      <nav className="tabs" aria-label="Main">{TABS.map(([k, l, n]) => <button key={k} className={tab === k ? "on" : ""} aria-current={tab === k ? "page" : undefined} onClick={() => go(k)}><span className="ti">{k === "you" ? <Avatar id={me.id} name={me.name} src={me.avatar} size={27} /> : <Icon n={n} s={25} w={tab === k ? "fill" : "regular"} />}{k === "chats" && unread > 0 && <span className="badge">{unread > 99 ? "99+" : unread}</span>}</span><span>{l}</span></button>)}</nav>
      <section className="side" aria-label="Chats" hidden={tab !== "chats"}>
        <header className="ph"><h1>Chats</h1><IconBtn n="write" label="New chat" className="sunb" onClick={() => setOpen("new")} /></header>
        {slow && <div className="offline" role="status">No live connection. Your messages will be sent when it is back.</div>}
        <div className="list">
          {base.length > 0 && <div className="sb"><Icon n="search" s={19} /><input placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search chats" /><button className="lnk" onClick={() => setOpen("find")}>In messages</button></div>}
          {!q && <Faces />}
          {base.length > 3 && !q && <div className="chips" role="group" aria-label="Show">{([["all", "All"], ["unread", "Unread"], ["group", "Groups"]] as const).map(([k, l]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{l}</button>)}</div>}
          <ul>{list.map((c) => <Row key={c.id} c={c} on={c.id === active} />)}</ul>
          {!list.length && base.length > 0 && <p className="note">{q ? "No chat with that name." : show === "unread" ? "You're all caught up." : "No groups yet."}</p>}
          {!base.length && <div className="empty"><div className="trio" aria-hidden="true"><Avatar id="c" name="A" size={70} /><Avatar id="e" name="B" size={92} /><Avatar id="g" name="C" size={70} /></div><h2>{alone ? "Bring your people in" : "Say hello to someone"}</h2><p>{alone ? (me.owner ? "Hearth is empty until you invite someone. Send them a link and start talking." : "Nobody else is here yet.") : "Pick a person or make a group."}</p>{alone && me.owner ? <button className="btn dark big" onClick={() => go("you")}><Icon n="invite" w="fill" />Invite people</button> : !alone && <button className="btn dark big" onClick={() => setOpen("new")}>Start a chat</button>}</div>}
        </div>
      </section>
      {tab === "chats" && (active ? <ChatView key={active} id={active} /> : <section className="chat blank"><Mark /><h2>{alone ? "Your family's own place to talk" : "Pick a chat"}</h2><p>Private, and only for people you invite.</p></section>)}
      {seen.includes("meet") && <div className="pw" hidden={tab !== "meet"}><MeetingsPage /></div>}
      {seen.includes("files") && <div className="pw" hidden={tab !== "files"}><FilesPage /></div>}
      {seen.includes("you") && <div className="pw" hidden={tab !== "you"}><YouPage /></div>}
      {open === "new" && <NewChat onClose={() => setOpen("")} />}
      {open === "find" && <Find chat={null} onClose={() => setOpen("")} onPick={(m) => { setOpen(""); openChat(m.chat); }} />}
      <Calls />
    </div>
  );
}

const [, first, second] = location.pathname.split("/");
const secret = location.hash.slice(1);
function App() {
  const phase = useStore((s) => s.phase), toastT = useStore((s) => s.toast), err = useStore((s) => s.loadError), [link, setLink] = useState(first === "link" && /^[0-9a-f]{32}$/.test(secret) ? secret : "");
  let page: ReactNode;
  if (first === "m" && second) page = <Suspense fallback={<main className="door" />}><MeetPage id={second} /></Suspense>;
  else if (first === "s" && second) page = <SharePage id={second} />;
  else if (first === "join" && secret) page = <Join code={secret} />;
  else if (phase === "loading") page = <main className="door"><div className="door-in"><Mark /><p className="sub">{err || "Opening your chats…"}</p>{err && <button className="btn ghost" onClick={signOut}>Sign out</button>}</div></main>;
  else if (phase === "out") page = <Login />;
  else if (link) page = <Approve code={link} onDone={() => { setLink(""); history.replaceState(null, "", "/"); }} />;
  else page = <Home />;
  return <>{page}{toastT && <div className="toast" role="status" popover="manual" ref={(e) => { try { e?.showPopover(); } catch { /* older browser */ } }}>{toastT}</div>}</>;
}
class Safe extends Component<{ children: ReactNode }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch(e: unknown) { console.error(e); }
  render() { return this.state.bad ? <main className="door"><div className="door-in"><h1>Something went wrong</h1><button className="btn" onClick={() => location.reload()}>Reload Hearth</button></div></main> : this.props.children; }
}

theme.apply();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", theme.apply);
const vv = window.visualViewport, fitH = () => vv && document.documentElement.style.setProperty("--h", `${vv.height}px`);
vv?.addEventListener("resize", fitH); fitH();
if (first !== "s" && first !== "m") { start(); if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js"); }
createRoot(document.getElementById("root")!).render(<Safe><App /></Safe>);
