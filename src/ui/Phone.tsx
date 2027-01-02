// The parts of Hearth that only matter together with the phone app.
import { useEffect, useState } from "react";
import { about, ask, inApp, on, send } from "../lib/app";
import { newer, sharedFiles } from "../lib/phone";
import { enablePush, openChat, sendText, sendFile, set, title, toast, useStore } from "../lib/store";
import { pushOn } from "../lib/phone";
import { Icon, Sheet } from "./bits";
import { Pick, SendFiles } from "./ChatView";

/** Something came over from another app: who gets it? */
export function Shared() {
  const s = useStore((x) => x.shared), chats = useStore((x) => x.chats), [to, setTo] = useState<string[] | null>(null), [files, setFiles] = useState<File[] | null>(null); useEffect(() => { setTo(null); setFiles(null); }, [s]);
  if (!s) return null; const close = () => set({ shared: null }), done = (ids: string[]) => { close(); if (ids.length === 1) openChat(ids[0]); else toast(`Sent to ${ids.length} chats`); };
  if (to && files) return <SendFiles files={files} name={to.length === 1 ? title(chats[to[0]]) : `${to.length} chats`} once={false} start={s.text} onClose={close} onSend={(l, cap) => { for (const c of to) l.forEach((x, i) => sendFile(c, x, i === l.length - 1 ? cap : "", null)); done(to); }} />;
  return <Sheet title="Send to" onClose={close}><p className="sharedw">{s.files.length ? <><Icon n="clip" s={18} />{s.files.length === 1 ? s.files[0].name : `${s.files.length} files`}</> : s.text.slice(0, 140)}</p><Pick label="Send" onDone={(ids) => { if (!s.files.length) { for (const c of ids) sendText(c, s.text, null); return done(ids); } setTo(ids); sharedFiles(s.files).then(setFiles).catch(() => { toast("The files could not be opened. Share them again."); close(); }); }} /></Sheet>;
}
/** A newer version of the app is there. */
export function NewApp() {
  const [n, setN] = useState<{ name: string; what?: string } | null>(null), [p, setP] = useState(-1);
  useEffect(() => { if (!inApp) return; let last = 0; const look = () => { if (document.visibilityState !== "visible" || Date.now() - last < 18e5) return; last = Date.now(); void newer().then((x) => x && setN(x)); }, t = setTimeout(look, 4000), e = setInterval(look, 6 * 36e5), now = () => { last = 0; look(); }, off = on("update", (m) => { if (m.p !== undefined) return setP(m.p); setP(-1); if (m.say === "allow") toast("Allow Hearth to install its updates, then press Update again"); else if (m.say === "failed") toast("The update could not be loaded. Try again."); else if (m.say === "newest") setN(null); }); addEventListener("newapp", now); document.addEventListener("visibilitychange", look); return () => { document.removeEventListener("visibilitychange", look); clearTimeout(t); clearInterval(e); off(); removeEventListener("newapp", now); }; }, []);
  if (!n) return null; return <div className="alertbar mt1" role="status"><Icon n="get" s={26} /><span><b>A new version of the app</b><small>{p >= 0 ? `Loading, ${p}%` : n.what ?? `Version ${n.name}`}</small></span><button className="btn small" disabled={p >= 0} onClick={() => { setP(0); send("update"); }}>Update</button><button className="btn small ghost" onClick={() => setN(null)}>Later</button></div>;
}
/** Notifications, as the phone handles them. */
export function PhoneNotes() {
  const [st, setSt] = useState(about), [on1, setOn] = useState(pushOn() && about?.notes !== false), [busy, setBusy] = useState(false), look = () => void ask("hello", {}, "hello").then((x) => { if (x) { setSt(x); setOn(pushOn() && x.notes); } });
  useEffect(() => { look(); const f = () => document.visibilityState === "visible" && look(), g = () => look(); document.addEventListener("visibilitychange", f); addEventListener("pushon", g); return () => { document.removeEventListener("visibilitychange", f); removeEventListener("pushon", g); }; }, []);
  const turn = () => { setBusy(true); enablePush().then((ok) => { setOn(ok); toast(ok ? "Notifications are on" : "Allow notifications for Hearth in the settings of your phone"); if (!ok) send("settings", { what: "notes" }); }).catch((e) => toast((e as Error).message === "missing" ? "This phone has no Google services, so Hearth can't reach it while it is closed" : "Notifications could not be turned on. Try again.")).finally(() => { setBusy(false); look(); }); };
  return <><div className="rowi"><i className="ai a4"><Icon n="bell" w="fill" /></i><span className="ft"><b>Notifications</b><small>{on1 ? "On for this phone" : "Messages and calls, also when Hearth is closed"}</small></span>{on1 ? <Icon n="check" w="bold" /> : <button className="btn small sun" disabled={busy} onClick={turn} aria-label="Turn on notifications">Turn on</button>}</div>
    {on1 && st && !st.full && <div className="rowi"><i className="ai a3"><Icon n="callin" w="fill" /></i><span className="ft"><b>Calls on the lock screen</b><small>Let Hearth show who is calling while the phone is locked</small></span><button className="btn small sun" onClick={() => send("settings", { what: "full" })}>Allow</button></div>}</>;
}
