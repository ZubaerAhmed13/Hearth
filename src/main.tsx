import "@fontsource-variable/onest";
import "./style.css";
import { Component, Suspense, type ReactNode, lazy, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { get, goBack, set, toast, jumpTo, openChat, refuseCall, takeCall, signOut, start, unpick, useStore } from "./lib/store";
import { inApp } from "./lib/app";
import { startPhone } from "./lib/phone";
import { paint } from "./lib/look";
import { Approve, CodeDoor, Join, Login, Mark } from "./ui/Auth";
import { ChatView, Find } from "./ui/ChatView";
import { NewChat } from "./ui/Info";
import { useDrops } from "./lib/drops";
import { useCalls } from "./ui/Calls";
import { MeetCard } from "./ui/MeetCard";
import { ChatList } from "./ui/ChatList";
import { Unlock } from "./ui/Personal";
import { SignInAlert } from "./ui/Security";
import { Avatar, Icon, colourPeople } from "./ui/bits";

// After an update the old parts are gone from the server. A part that can't be found means: load the new version, once.
let warming = false;
addEventListener("vite:preloadError", (e) => { if (warming || get().call) return; const t = +(sessionStorage.getItem("fresh") ?? 0); if (!navigator.onLine || Date.now() - t < 60_000) return; e.preventDefault(); sessionStorage.setItem("fresh", String(Date.now())); location.reload(); });
/** The pages behind the tabs come a moment after the chats, so that the app itself opens fast and a tab still opens at once. */
const pages = { you: () => import("./ui/Settings"), send: () => import("./ui/Drops"), meet: () => import("./ui/Meetings"), games: () => import("./games/Games") }, soon = (f: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 1500));
const FilesPage = lazy(() => pages.you().then((m) => ({ default: m.FilesPage }))), YouPage = lazy(() => pages.you().then((m) => ({ default: m.YouPage }))), SharePage = lazy(() => pages.you().then((m) => ({ default: m.SharePage }))), SendPage = lazy(() => pages.send().then((m) => ({ default: m.SendPage }))), MeetingsPage = lazy(() => pages.meet().then((m) => ({ default: m.MeetingsPage })));
const GetApp = lazy(() => import("./ui/GetApp").then((m) => ({ default: m.GetApp }))), Shared = lazy(() => import("./ui/Phone").then((m) => ({ default: m.Shared }))), NewApp = lazy(() => import("./ui/Phone").then((m) => ({ default: m.NewApp })));
const CallScreen = lazy(() => import("./meet/CallScreen")), Incoming = lazy(() => import("./meet/CallScreen").then((m) => ({ default: m.Incoming })));
const MeetPage = lazy(() => import("./meet/Meet").then((m) => ({ default: m.MeetPage })));

const GamesPage = lazy(() => import("./games/Games").then((m) => ({ default: m.GamesPage }))), GameHost = lazy(() => import("./games/Games").then((m) => ({ default: m.GameHost }))), GameCard = lazy(() => import("./games/Games").then((m) => ({ default: m.GameCard }))), TableDoor = lazy(() => import("./games/Games").then((m) => ({ default: m.TableDoor }))), GuestGames = lazy(() => import("./games/Games").then((m) => ({ default: m.GuestGames })));

const TABS = [["chats", "Chats", "chats"], ["meet", "Meetings", "meet"], ["games", "Games", "game"], ["files", "Files", "folder"], ["you", "You", "person"]] as const;
type Tab = (typeof TABS)[number][0];

function Calls() {
  const key = useStore((s) => s.call?.key), held = useStore((s) => s.held?.key), ring = useStore((s) => s.ring);
  useEffect(() => { const t = setTimeout(() => import("./meet/CallScreen").catch(() => {}), 2500); return () => clearTimeout(t); }, []); // ready before the first call
  useEffect(() => { if (key && !history.state?.call) history.pushState({ chat: 1, call: 1 }, ""); }, [key]);
  return <Suspense fallback={null}>{[key, held].filter((k) => !!k).sort().map((k) => <CallScreen key={k} id={k!} />)}{ring && <Incoming key={`r${ring.id}`} take={(hold) => takeCall(ring, hold)} refuse={() => refuseCall(ring)} />}</Suspense>;
}

function Home() {
  const chats = useStore((s) => s.chats), active = useStore((s) => s.active), me = useStore((s) => s.members[s.me]), alone = useStore((s) => Object.keys(s.members).length < 2), picking = useStore((s) => s.sel?.kind === "chat"), open = useStore((s) => s.unlocked), pin = useStore((s) => s.prefs.pin);
  const members = useStore((s) => s.members); useMemo(() => colourPeople(Object.keys(members)), [members]);
  const [devices, setDevices] = useState(0), [sheet, setSheet] = useState<"" | "new" | "find">(""), [tab, setTab] = useState<Tab>("chats"), [seen, setSeen] = useState<Tab[]>(["chats"]);
  const go = (t: Tab) => { unpick(); if (t === "chats" && tab === "chats") setSide("chats"); setTab(t); setSeen((s) => (s.includes(t) ? s : [...s, t])); };
  useEffect(() => { if (active) setTab("chats"); }, [active]);
  useEffect(() => { const f = () => { if (active) openChat(null); go("files"); }; if (location.hash === "#files") { history.replaceState(null, "", "/"); go("files"); } const g = (e: Event) => { if (active) openChat(null); go((e as CustomEvent).detail); }; addEventListener("gofiles", f); addEventListener("gotab", g); return () => { removeEventListener("gofiles", f); removeEventListener("gotab", g); }; }, [active]);
  const drops = useDrops(), [side, setSide] = useState<"chats" | "calls">("chats"), calls = useCalls(tab === "chats" && side === "calls"), game = useStore((s) => s.game), called = useStore((s) => !!s.gameCall);
  useEffect(() => { if (game && !history.state?.game) history.pushState({ chat: 1, game: 1 }, ""); }, [game]);
  const unread = Object.values(chats).reduce((n, c) => n + (c.muted || c.archived || c.locked ? 0 : c.unread || +!!c.marked), 0), shut = !!active && !!chats[active]?.locked && !!pin && !open;
  useEffect(() => { document.title = unread ? `(${unread}) Hearth` : "Hearth"; (navigator as any)[unread ? "setAppBadge" : "clearAppBadge"]?.(unread || undefined)?.catch?.(() => {}); }, [unread]);
  useEffect(() => { let on = true; const l = Object.values(pages), next = () => soon(() => { if (!on || !l.length) return; warming = true; l.shift()!().catch(() => {}).finally(() => { warming = false; next(); }); }); next(); return () => { on = false; }; }, []);
  // The phone's back button closes the chat instead of the app.
  useEffect(() => { if (active && !history.state?.chat) history.pushState({ chat: 1 }, ""); }, [active]);
  useEffect(() => { addEventListener("popstate", goBack); return () => removeEventListener("popstate", goBack); }, []);
  return (
    <div className={`app ${active && tab === "chats" ? "has" : ""} ${picking ? "picking" : ""} ${game ? "playing" : ""} t-${tab}`}>
      <nav className="tabs" aria-label="Main">{TABS.map(([k, l, n]) => <button key={k} className={tab === k ? "on" : ""} aria-current={tab === k ? "page" : undefined} onClick={() => go(k)}><span className="ti">{k === "you" ? <Avatar id={me.id} name={me.name} src={me.avatar} size={27} /> : <Icon n={n} s={25} w={tab === k ? "fill" : "regular"} />}{k === "files" && drops.fresh > 0 && <span className="badge">{drops.fresh}</span>}{k === "chats" && unread + calls.missed > 0 && <span className="badge">{unread + calls.missed > 99 ? "99+" : unread + calls.missed}</span>}</span><span>{l}</span></button>)}</nav>
      <ChatList hidden={tab !== "chats"} calls={calls} side={side} setSide={setSide} onNew={() => setSheet("new")} onFind={() => setSheet("find")} onPeople={() => go("you")} />
      {tab === "chats" && (shut ? <section className="chat blank"><Unlock onBack={() => (history.state?.chat ? history.back() : openChat(null))} /></section> : active ? <ChatView key={active} id={active} /> : <section className="chat blank"><Mark /><h2>{alone ? "Your family's own place to talk" : "Pick a chat"}</h2><p>Private, and only for people you invite.</p></section>)}
      {seen.includes("meet") && <div className="pw" hidden={tab !== "meet"}><Suspense fallback={null}><MeetingsPage /></Suspense></div>}
      {seen.includes("games") && <div className="pw" hidden={tab !== "games"}><Suspense fallback={null}><GamesPage show={(o) => set({ game: o })} /></Suspense></div>}
      {seen.includes("files") && <div className="pw" hidden={tab !== "files"}><Suspense fallback={null}><FilesPage drops={drops} on={tab === "files"} /></Suspense></div>}
      {seen.includes("you") && <div className="pw" hidden={tab !== "you"}><Suspense fallback={null}><YouPage devices={devices} /></Suspense></div>}
      {sheet === "new" && <NewChat onClose={() => setSheet("")} />}
      {sheet === "find" && <Find chat={null} onClose={() => setSheet("")} onPick={(m) => { setSheet(""); jumpTo(m); }} />}
      {game && <div className="gameover"><Suspense fallback={null}><GameHost key={JSON.stringify(game)} open={game} back={() => (history.state?.game ? history.back() : set({ game: null }))} /></Suspense></div>}{called && <Suspense fallback={null}><GameCard show={(o) => { go("games"); set({ game: o }); }} /></Suspense>}
      <Calls />{inApp && <Suspense fallback={null}><Shared /><NewApp /></Suspense>}<MeetCard open={() => go("meet")} /><SignInAlert onOpen={() => { go("you"); setDevices((n) => n + 1); }} />
    </div>
  );
}

const [, first, second] = location.pathname.split("/");
const secret = location.hash.slice(1);
function App() {
  const phase = useStore((s) => s.phase), toastT = useStore((s) => s.toast), err = useStore((s) => s.loadError), [link, setLink] = useState(first === "link" && /^[0-9a-f]{32}$/.test(secret) ? secret : "");
  let page: ReactNode;
  if (first === "m" && second) page = <Suspense fallback={<main className="door" />}><MeetPage id={second} /></Suspense>;
  else if (first === "g" && second) page = <Suspense fallback={<main className="door" />}><TableDoor id={second} /></Suspense>;
  else if (first === "play" && /^[0-9a-f]{24}$/.test(secret)) page = <Suspense fallback={<main className="door" />}><GuestGames code={secret} /></Suspense>;
  else if (first === "send" && /^[0-9a-f]{48}$/.test(secret)) page = <Suspense fallback={<main className="door" />}><SendPage code={secret} /></Suspense>;
  else if (first === "get") page = <Suspense fallback={<main className="door" />}><GetApp page /></Suspense>;
  else if (first === "s" && second) page = <Suspense fallback={<main className="door" />}><SharePage id={second} /></Suspense>;
  else if (first === "join" && secret) page = <Join code={secret} />;
  else if (phase === "loading") page = <main className="door"><div className="door-in"><Mark /><p className="sub">{err || "Opening your chats…"}</p>{err && <button className="btn ghost" onClick={signOut}>Sign out</button>}</div></main>;
  else if (phase === "out") page = <Login />;
  else if (phase === "code") page = <CodeDoor />;
  else if (link) page = <Approve code={link} onDone={() => { setLink(""); history.replaceState(null, "", "/"); }} />;
  else page = <Home />;
  // The yellow pages outside take the bars of the phone along.
  useEffect(() => { const d = document.querySelector<HTMLElement>(".door"), m = document.querySelector("meta[name=theme-color]"); if (!d || !m) return; const c = getComputedStyle(d).backgroundColor.match(/\d+/g); if (c) m.setAttribute("content", `#${c.slice(0, 3).map((x) => (+x).toString(16).padStart(2, "0")).join("")}`); return () => paint(); }, [phase, first]);
  return <>{page}{toastT && <div className="toast" role="status" popover="manual" key={toastT.t} ref={(e) => { try { e?.showPopover(); } catch { /* older browser */ } }}>{toastT.t}{toastT.act && <button onClick={toastT.go}>{toastT.act}</button>}</div>}</>;
}
class Safe extends Component<{ children: ReactNode }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  componentDidCatch(e: unknown) { console.error(e); }
  render() { return this.state.bad ? <main className="door"><div className="door-in"><h1>Something went wrong</h1><button className="btn" onClick={() => location.reload()}>Reload Hearth</button></div></main> : this.props.children; }
}

paint(); addEventListener("say", (e) => toast((e as CustomEvent).detail));
const vv = window.visualViewport, fitH = () => vv && document.documentElement.style.setProperty("--h", `${vv.height}px`);
vv?.addEventListener("resize", fitH); fitH();
if (!["s", "m", "g", "play", "send", "get"].includes(first)) { start(); startPhone(); if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js"); }
createRoot(document.getElementById("root")!).render(<Safe><App /></Safe>);
