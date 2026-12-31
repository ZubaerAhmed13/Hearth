import "@fontsource-variable/bricolage-grotesque";
import "./style.css";
import { Component, Suspense, type ReactNode, lazy, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Chat, type Msg, get, nameOf, openChat, other, photo, signOut, start, title, useStore } from "./lib/store";
import { Approve, Join, Login, Mark } from "./ui/Auth";
import { ChatView, Find } from "./ui/ChatView";
import { NewChat } from "./ui/Info";
import { Meetings, Settings, ShareFiles, SharePage, theme } from "./ui/Settings";
import { Ticks, preview, tickOf } from "./ui/Bubble";
import { Avatar, Icon, IconBtn, when } from "./ui/bits";

const MeetPage = lazy(() => import("./meet/Meet").then((m) => ({ default: m.MeetPage })));

function Row({ c, on }: { c: Chat; on: boolean }) {
  const typing = useStore((s) => s.typing[c.id]), pend = useStore((s) => s.pending.findLast((p) => p.chat === c.id)), members = useStore((s) => s.members);
  void members;
  const t = Object.entries(typing ?? {}).find(([, v]) => v.until > Date.now()), m = pend ?? c.last, me = get().me, own = !!m && ("state" in m || m.sender === me);
  return (
    <li><button className={`crow ${on ? "on" : ""}`} onClick={() => openChat(c.id)} aria-current={on || undefined}>
      <Avatar id={c.kind === "group" ? c.id : other(c)?.id ?? c.id} name={title(c)} src={photo(c)} size={50} group={c.kind === "group"} />
      <span className="cr"><span className="ct"><b>{title(c)}</b><time className={c.unread ? "hot" : ""}>{m ? when(m.at) : ""}</time></span>
        <span className="cb"><span className="pv">{t ? <em>{c.kind === "group" ? `${nameOf(t[0])}: ` : ""}{t[1].what === "voice" ? "recording…" : "typing…"}</em> : m ? <>{own && m.kind !== "system" && !("deleted" in m && m.deleted) && <Ticks s={"state" in m ? -1 : (tickOf(c, m) as 0)} />}{c.kind === "group" && m.kind !== "system" && !own ? `${nameOf((m as Msg).sender).split(" ")[0]}: ` : ""}{preview(m)}</> : "No messages yet"}</span>
          {c.muted && <Icon n="mute" s={16} />}{c.pinned && <Icon n="pin" s={16} />}{c.unread > 0 && <span className={`badge ${c.muted ? "quiet" : ""}`} aria-label={`${c.unread} unread`}>{c.unread > 99 ? "99+" : c.unread}</span>}</span></span>
    </button></li>
  );
}

function Home() {
  const chats = useStore((s) => s.chats), active = useStore((s) => s.active), live = useStore((s) => s.live), me = useStore((s) => s.members[s.me]), pend = useStore((s) => s.pending);
  const [q, setQ] = useState(""), [open, setOpen] = useState<"" | "new" | "set" | "share" | "find" | "meet">(""), [slow, setSlow] = useState(false);
  useEffect(() => { if (live) return setSlow(false); const t = setTimeout(() => setSlow(true), 3000); return () => clearTimeout(t); }, [live]);
  const list = useMemo(() => { const at = (c: Chat) => Math.max(c.last?.at ?? 0, pend.findLast((p) => p.chat === c.id)?.at ?? 0) || (c.kind === "group" ? c.created : 0); return Object.values(chats).filter((c) => (c.last || c.kind === "group" || c.id === active || pend.some((p) => p.chat === c.id)) && title(c).toLowerCase().includes(q.toLowerCase())).sort((a, b) => +b.pinned - +a.pinned || at(b) - at(a)); }, [chats, q, active, pend]);
  const unread = Object.values(chats).reduce((n, c) => n + (c.muted ? 0 : c.unread), 0);
  useEffect(() => { document.title = unread ? `(${unread}) Hearth` : "Hearth"; (navigator as any)[unread ? "setAppBadge" : "clearAppBadge"]?.(unread || undefined)?.catch?.(() => {}); }, [unread]);
  // The phone's back button closes the chat instead of the app.
  useEffect(() => { if (active && !history.state?.chat) history.pushState({ chat: 1 }, ""); }, [active]);
  useEffect(() => { const f = () => openChat(null); addEventListener("popstate", f); return () => removeEventListener("popstate", f); }, []);
  return (
    <div className={`app ${active ? "has" : ""}`}>
      <nav className="side" aria-label="Chats">
        <header className="bar"><h1>Hearth</h1><IconBtn n="video" label="Meetings" onClick={() => setOpen("meet")} /><IconBtn n="link" label="Share a file with a link" onClick={() => setOpen("share")} /><button className="ib" aria-label="Settings" title="Settings" onClick={() => setOpen("set")}><Avatar id={me.id} name={me.name} src={me.avatar} size={32} /></button></header>
        <div className="sb"><Icon n="search" s={18} /><input placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search chats" /><button className="lnk" onClick={() => setOpen("find")}>In messages</button></div>
        {slow && <div className="offline" role="status">No live connection. Your messages will be sent when it is back.</div>}
        <ul className="list">{list.map((c) => <Row key={c.id} c={c} on={c.id === active} />)}</ul>
        {!list.length && <div className="empty"><p>{q ? "No chat with that name." : "No chats yet."}</p>{!q && <button className="btn" onClick={() => setOpen("new")}>Start a chat</button>}</div>}
        <button className="fab" onClick={() => setOpen("new")} aria-label="New chat" title="New chat"><Icon n="plus" s={26} /></button>
      </nav>
      {active ? <ChatView key={active} id={active} /> : <section className="chat blank"><Mark /><p>Choose a chat to start reading.</p></section>}
      {open === "new" && <NewChat onClose={() => setOpen("")} />}
      {open === "set" && <Settings onClose={() => setOpen("")} />}
      {open === "meet" && <Meetings onClose={() => setOpen("")} />}
      {open === "share" && <ShareFiles onClose={() => setOpen("")} />}
      {open === "find" && <Find chat={null} onClose={() => setOpen("")} onPick={(m) => { setOpen(""); openChat(m.chat); }} />}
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
const vv = window.visualViewport, fitH = () => vv && document.documentElement.style.setProperty("--h", `${vv.height}px`);
vv?.addEventListener("resize", fitH); fitH();
if (first !== "s" && first !== "m") { start(); if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js"); }
createRoot(document.getElementById("root")!).render(<Safe><App /></Safe>);
