import { type FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { filesApi, rpc, supa, words, type ApiError } from "../lib/api";
import { Rich } from "../ui/Bubble";
import { Avatar, Confirm, Icon, IconBtn, copy, hhmm, tint } from "../ui/bits";
import { AUDIO, Call, VIDEO, type Person, type View } from "./call";

const token = async () => (await supa.auth.getSession()).data.session?.access_token ?? null;
const WHY: Record<string, [string, string]> = {
  gone: ["This meeting is over", "Ask for a new link."], ended: ["The meeting has ended", "Thanks for joining."], expired: ["This meeting link has expired", "Links work for 7 days."], left: ["You left the meeting", ""],
  denied: ["You were not let in", "Ask the person who sent you the link."], removed: ["You were removed from the meeting", ""], full: ["This meeting is full", "Up to 15 people can join."], moved: ["You joined from another tab", ""],
  limit: ["The meeting was stopped", "The free meeting time for this month is used up. Meetings work again on the 1st."], lost: ["The connection was lost", "Check your internet and join again."],
};

function Video({ s, mirror, fit, className = "" }: { s: MediaStream | null | undefined; mirror?: boolean; fit?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { const v = ref.current!; if (v.srcObject !== (s ?? null)) v.srcObject = s ?? null; if (s) v.play().catch(() => {}); }, [s]);
  return <video ref={ref} autoPlay playsInline muted className={`${className} ${mirror ? "mirror" : ""} ${fit ? "fit" : ""}`} />;
}
const Sound = ({ s }: { s: MediaStream }) => { const ref = useRef<HTMLAudioElement>(null); useEffect(() => { ref.current!.srcObject = s; ref.current!.play().catch(() => {}); }, [s]); return <audio ref={ref} autoPlay />; };

export function MeetPage({ id }: { id: string }) {
  const [info, setInfo] = useState<{ title: string; by: string } | null>(null), [bad, setBad] = useState(""), [me, setMe] = useState<any>(undefined), [call, setCall] = useState<Call | null>(null);
  useEffect(() => { filesApi(`meet/${id}`, {}, false).then((x) => { setInfo(x); document.title = x.title; }).catch((e) => setBad((e as ApiError).code === "not_found" ? "gone" : words(e))); token().then((t) => (t ? rpc("whoami") : null)).then(setMe).catch(() => setMe(null)); }, [id]);
  if (bad) return <Door title={WHY[bad]?.[0] ?? "The meeting can't be opened"} text={WHY[bad]?.[1] ?? bad} />;
  if (!info || me === undefined) return <Door title="" text="Opening the meeting…" />;
  if (call) return <Room call={call} id={id} me={me} again={() => setCall(null)} />;
  return <Lobby info={info} me={me} go={(name, s, mic, cam) => setCall(new Call(id, name, token, s, mic, cam))} />;
}
const Door = ({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) => <main className="door"><div className="door-in"><img src="/icon.svg" alt="" width={56} height={56} className="mark" />{title && <h1>{title}</h1>}{text && <p className="sub">{text}</p>}{children}</div></main>;

/** Check your camera and microphone before anyone sees you. */
function Lobby({ info, me, go }: { info: { title: string; by: string }; me: any; go: (name: string, s: MediaStream | null, mic: boolean, cam: boolean) => void }) {
  const [name, setName] = useState(() => me?.name ?? localStorage.getItem("meet:name") ?? ""), [s, setS] = useState<MediaStream | null>(null), [mic, setMic] = useState(true), [cam, setCam] = useState(true), [err, setErr] = useState(""), [devs, setDevs] = useState<MediaDeviceInfo[]>([]), used = useRef(false), cur = useRef<MediaStream | null>(null);
  const open = useCallback(async (a?: string, v?: string) => {
    cur.current?.getTracks().forEach((t) => t.stop());
    const au = { ...AUDIO(), ...(a ? { deviceId: { exact: a } } : {}) }, vi = VIDEO(v ? { deviceId: { exact: v }, facingMode: undefined } : {});
    const md = navigator.mediaDevices; let r: MediaStream | null = null; setErr("");
    if (md) { r = await md.getUserMedia({ audio: au, video: vi }).catch(() => null); if (!r) { r = await md.getUserMedia({ audio: au }).catch(() => null); if (r) setErr("No camera found, or it is blocked. You can join with sound only."); } if (!r) { r = await md.getUserMedia({ video: vi }).catch(() => null); if (r) setErr("No microphone found, or it is blocked. Others won't hear you."); } }
    if (!r) setErr("Your camera and microphone are blocked or missing. Allow them in your browser, or join to watch and listen.");
    if (used.current) return r?.getTracks().forEach((t) => t.stop());
    cur.current = r; setS(r); setDevs((await md?.enumerateDevices().catch(() => [])) ?? []);
  }, []);
  useEffect(() => { open(); return () => { if (!used.current) cur.current?.getTracks().forEach((t) => t.stop()); }; }, [open]);
  const join = (e: FormEvent) => { e.preventDefault(); used.current = true; if (!me) localStorage.setItem("meet:name", name.trim()); if (!cam) s?.getVideoTracks().forEach((t) => { t.stop(); s.removeTrack(t); }); go(name.trim(), s, mic, cam); };
  const hasV = !!s?.getVideoTracks().length, hasA = !!s?.getAudioTracks().length;
  const pick = (kind: string, label: string, on: (id: string) => void) => { const l = devs.filter((d) => d.kind === kind && d.deviceId); return l.length > 1 && <label>{label}<select className="field" onChange={(e) => on(e.target.value)} value={(kind === "audioinput" ? s?.getAudioTracks()[0] : s?.getVideoTracks()[0])?.getSettings().deviceId}>{l.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `${label} ${i + 1}`}</option>)}</select></label>; };
  return (
    <main className="lobby"><div className="lob">
      <div className="prev">{hasV && cam ? <Video s={s} mirror /> : <Avatar id={name || "?"} name={name || "?"} src={me?.avatar} size={96} />}
        <div className="pb"><button type="button" className={`cb ${mic && hasA ? "" : "off"}`} disabled={!hasA} onClick={() => setMic(!mic)} aria-label={mic ? "Turn microphone off" : "Turn microphone on"}><Icon n={mic && hasA ? "mic" : "micoff"} w="fill" /></button><button type="button" className={`cb ${cam && hasV ? "" : "off"}`} disabled={!hasV} onClick={() => setCam(!cam)} aria-label={cam ? "Turn camera off" : "Turn camera on"}><Icon n={cam && hasV ? "video" : "videooff"} w="fill" /></button></div></div>
      <form onSubmit={join}><h1>{info.title}</h1><p className="sub">{info.by} started this meeting. {me ? `You join as ${me.name}.` : "You don't need an account. Someone will let you in."}</p>
        {!me && <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" required /></label>}
        {pick("audioinput", "Microphone", (x) => open(x, s?.getVideoTracks()[0]?.getSettings().deviceId))}{pick("videoinput", "Camera", (x) => open(s?.getAudioTracks()[0]?.getSettings().deviceId, x))}
        {err && <p className="hint">{err}</p>}<button className="btn sun big" disabled={!name.trim()}>Join meeting</button></form>
    </div></main>
  );
}

function Tile({ p, v, call, me, big }: { p: Person; v: View; call: Call; me: boolean; big?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), stream = me ? v.camStream : p.video ? v.media[`${p.id}:v`] : null, on = me ? v.cam : !!stream;
  useEffect(() => { if (me) return; const o = new IntersectionObserver(([e]) => call.see(p.id, e.isIntersecting)); o.observe(ref.current!); return () => { o.disconnect(); call.see(p.id, true); }; }, [p.id, me, call]);
  return <div ref={ref} style={tint(p.id)} className={`tile ${p.talk ? "talk" : ""} ${big ? "big" : ""} ${on && stream ? "vid" : ""}`} data-name={p.name}>{on && stream ? <Video s={stream} mirror={me && call.front()} /> : <Avatar id={p.id} name={p.name} src={p.avatar} size={76} />}<span className="tn">{!(me ? v.mic : p.audio) && <Icon n="micoff" s={15} w="fill" />}{me ? "You" : p.name}</span>{p.hand && <span className="th" role="img" aria-label="Hand raised">✋</span>}</div>;
}

/** Chooses the number of columns that gives the largest pictures. */
function useGrid(n: number) {
  const ref = useRef<HTMLDivElement>(null), [c, setC] = useState(1);
  useLayoutEffect(() => { const el = ref.current; if (!el) return; const f = () => { const W = el.clientWidth, H = el.clientHeight; let best = 1, top = 0; for (let k = 1; k <= Math.min(n, 5); k++) { const w = W / k, h = H / Math.ceil(n / k), a = Math.min(w, h * 1.6) * Math.min(h, w * 1.3); if (a > top * 1.02) { top = a; best = k; } } setC(best); }; f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect(); }, [n]);
  return [ref, c] as const;
}

function Room({ call, id, me, again }: { call: Call; id: string; me: any; again: () => void }) {
  const v = useSyncExternalStore(call.subscribe, call.get), [more, setMore] = useState(false), [panel, setPanel] = useState<"" | "chat" | "people">(""), [note, setNote] = useState(""), [text, setText] = useState(""), [seen, setSeen] = useState(0), [ask, setAsk] = useState(false), [blocked, setBlocked] = useState(false), end = useRef<HTMLDivElement>(null);
  const screens = v.people.filter((p) => p.screen && (p.id === v.me || v.media[`${p.id}:s`])), focus = screens[0], [grid, cols] = useGrid(v.people.length);
  useEffect(() => { let t = 0; call.notice = (x) => { clearTimeout(t); setNote(x); t = window.setTimeout(() => setNote(""), 4500); }; const bye = () => call.leave(); addEventListener("pagehide", bye); return () => { removeEventListener("pagehide", bye); }; }, [call]);
  useEffect(() => { let l: any; const f = () => document.visibilityState === "visible" && (navigator as any).wakeLock?.request("screen").then((x: any) => (l = x)).catch(() => {}); f(); document.addEventListener("visibilitychange", f); return () => { document.removeEventListener("visibilitychange", f); l?.release(); }; }, []);
  useEffect(() => { if (panel === "chat") { setSeen(v.chat.length); end.current?.scrollIntoView(); } }, [panel, v.chat.length]);
  useEffect(() => { const t = setInterval(() => setBlocked([...document.querySelectorAll<HTMLAudioElement>("audio")].some((a) => a.srcObject && a.paused)), 1500); return () => clearInterval(t); }, []);
  const touch = matchMedia("(pointer: coarse)").matches, canShare = !!navigator.mediaDevices?.getDisplayMedia;
  const link = `${location.origin}/m/${id}`, share = async () => { if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title: v.title, url: link }); return; } catch (e: any) { if (e.name === "AbortError") return; } } call.notice?.((await copy(link)) ? "Meeting link copied" : link); };
  if (v.step === "joining") return v.stuck ? <Door title="Still trying to connect" text="Your network or browser may be blocking the meeting. Try another Wi-Fi, mobile data or a different browser."><button className="btn ghost" onClick={() => call.leave()}>Stop trying</button></Door> : <Door title="" text="Joining…" />;
  if (v.step === "waiting") return <Door title="You're in the waiting room" text={v.host ? "Someone in the meeting will let you in soon." : "The meeting hasn't started yet. You'll be let in when the host is there."}><p className="hint">Keep this page open.</p><button className="btn ghost" onClick={() => { call.leave(); }}>Leave</button></Door>;
  if (v.step === "ended") return <Door title={(WHY[v.why] ?? WHY.lost)[0]} text={(WHY[v.why] ?? WHY.lost)[1]}>{["left", "lost", "full"].includes(v.why) && <button className="btn" onClick={again}>Join again</button>}{me && <a className="btn ghost" href="/">Open chats</a>}</Door>;
  const self = v.people.find((p) => p.id === v.me), order = [...(self ? [self] : []), ...v.people.filter((p) => p.id !== v.me)], fresh = v.chat.length - seen;
  return (
    <div className={`meet ${panel ? "side-on" : ""}`}>
      <header className="mh"><b>{v.title}</b><span>{v.people.length} of 15</span></header>
      {!v.online && <div className="mn">Connection lost. Reconnecting…</div>}{note && <div className="mn" role="status">{note}</div>}
      {blocked && <button className="mn act" onClick={() => document.querySelectorAll("audio").forEach((a) => a.play().catch(() => {}))}>Tap to turn on the sound</button>}
      {v.mod && v.knock.length > 0 && <div className="knock" role="alert"><span><b>{v.knock[0].name}</b> {v.knock.length > 1 ? `and ${v.knock.length - 1} more want` : "wants"} to join</span><button className="btn small ghost" onClick={() => call.do("deny", { id: v.knock[0].id })}>Decline</button><button className="btn small" onClick={() => call.do("admit", { id: v.knock[0].id })}>Let in</button>{v.knock.length > 1 && <button className="btn small ghost" onClick={() => call.do("admit", { id: "*" })}>Let all in</button>}</div>}
      <div className={`stagearea ${focus ? "focus" : ""}`}>
        {focus && <div className="tile scr"><Video s={focus.id === v.me ? v.screenStream : v.media[`${focus.id}:s`]} fit /><span className="tn">{focus.id === v.me ? "You are sharing your screen" : `${focus.name}'s screen`}</span></div>}
        <div className="grid" ref={grid} style={{ "--c": cols } as any}>{order.map((p) => <Tile key={p.id} p={p} v={v} call={call} me={p.id === v.me} />)}</div>
        {v.people.length === 1 && <div className="alone"><p>You're the only one here.</p><button className="btn" onClick={share}><Icon n="share" />Share meeting link</button></div>}
      </div>
      {Object.entries(v.media).filter(([k]) => k.endsWith(":a")).map(([k, s]) => <Sound key={k} s={s} />)}
      <footer className="mc"><div className="dock">
        <button className={`cb ${v.mic ? "" : "off"}`} onClick={() => call.setMic(!v.mic)} aria-label={v.mic ? "Turn microphone off" : "Turn microphone on"}><Icon n={v.mic ? "mic" : "micoff"} w="fill" /></button>
        <button className={`cb ${v.cam ? "" : "off"}`} onClick={() => call.setCam(!v.cam)} aria-label={v.cam ? "Turn camera off" : "Turn camera on"}><Icon n={v.cam ? "video" : "videooff"} w="fill" /></button>
        {touch && v.cam && <button className="cb" onClick={() => call.flip()} aria-label="Switch camera"><Icon n="flip" /></button>}
        {!touch && canShare && <button className={`cb ${v.sharing ? "act" : ""}`} onClick={() => call.share()} aria-label={v.sharing ? "Stop sharing" : "Share screen"}><Icon n="screen" /></button>}
        <button className={`cb ${panel === "chat" ? "act" : ""}`} onClick={() => setPanel(panel === "chat" ? "" : "chat")} aria-label="Meeting chat"><Icon n="bubble" w={panel === "chat" ? "fill" : "regular"} />{fresh > 0 && panel !== "chat" && <span className="badge">{fresh}</span>}</button>
        <button className={`cb ${v.hand || more ? "act" : ""}`} onClick={() => setMore(!more)} aria-label="More" aria-expanded={more}><Icon n={v.hand ? "hand" : "dots"} w={v.hand ? "fill" : "bold"} /></button>
        <button className="cb leave" onClick={() => (v.mod && v.people.length > 1 ? setAsk(true) : call.leave())} aria-label="Leave meeting"><Icon n="hang" w="fill" /></button>
      </div>
        {more && <div className="veil clear" onClick={() => setMore(false)}><div className="menu mm"><button onClick={() => call.setHand(!v.hand)}><Icon n="hand" />{v.hand ? "Lower hand" : "Raise hand"}</button><button onClick={() => setPanel("people")}><Icon n="people" />People</button>{touch && canShare && <button onClick={() => call.share()}><Icon n="screen" />{v.sharing ? "Stop sharing" : "Share screen"}</button>}<button onClick={share}><Icon n="link" />Share meeting link</button></div></div>}
      </footer>
      {panel && <aside className="panel"><header><h2>{panel === "chat" ? "Meeting chat" : "People"}</h2><IconBtn n="close" label="Close" onClick={() => setPanel("")} /></header>
        {panel === "chat" ? <><div className="pl">{!v.chat.length && <p className="note">Messages here are gone when you leave.</p>}{v.chat.map((l, i) => <div key={i} className="ln"><b>{l.id === v.me ? "You" : l.name}</b><small>{hhmm(l.at)}</small><p><Rich t={l.text} /></p></div>)}<div ref={end} /></div><form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) call.say(text); setText(""); }}><input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Message everyone" maxLength={1000} aria-label="Message everyone" /><button className="ib solid" aria-label="Send" disabled={!text.trim()}><Icon n="send" /></button></form></>
          : <div className="pl">{v.mod && <label className="check"><span>Let people in without asking</span><input type="checkbox" className="sw" checked={v.open} onChange={(e) => call.do("open", { on: e.target.checked })} /></label>}
            {v.mod && v.knock.map((k) => <div key={k.id} className="person"><Avatar id={k.id} name={k.name} size={38} /><span><b>{k.name}</b><small>Waiting</small></span><button className="btn small" onClick={() => call.do("admit", { id: k.id })}>Let in</button></div>)}
            {order.map((p) => <div key={p.id} className="person"><Avatar id={p.id} name={p.name} src={p.avatar} size={38} /><span><b>{p.id === v.me ? "You" : p.name}</b><small>{p.member ? "Hearth" : "Guest"}{p.hand ? ", hand raised" : ""}</small></span>{v.mod && p.id !== v.me && <div className="opts in">{p.audio && <button className="btn small ghost" onClick={() => call.do("mute", { id: p.id })}>Mute</button>}<button className="btn small ghost red" onClick={() => call.do("kick", { id: p.id })}>Remove</button></div>}</div>)}
            <button className="btn ghost" onClick={share}><Icon n="share" />Share meeting link</button></div>}</aside>}
      {ask && <Leave onClose={() => setAsk(false)} leave={() => call.leave()} end={() => call.do("end")} />}
    </div>
  );
}
function Leave({ onClose, leave, end }: { onClose: () => void; leave: () => void; end: () => void }) {
  const [sure, setSure] = useState(false);
  if (sure) return <Confirm title="End for everyone?" text="Everybody leaves, and the link stops working." yes="End meeting" onYes={end} onClose={onClose} />;
  return <div className="veil" onClick={(e) => e.target === e.currentTarget && onClose()}><div className="menu lv"><button className="red" onClick={leave}><Icon n="hang" s={20} />Leave</button><button className="red" onClick={() => setSure(true)}><Icon n="close" s={20} />End for everyone</button><button onClick={onClose}><Icon n="back" s={20} />Stay</button></div></div>;
}
