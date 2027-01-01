// The meeting: the page behind a meeting link. Calls from a chat are somewhere else, in CallRoom.
import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { filesApi, rpc, words, type ApiError } from "../lib/api";
import { Avatar, Icon, IconBtn, copy } from "../ui/bits";
import { download } from "../lib/files";
import { AUDIO, Call, VIDEO, leads, may, near, speaks, type Access, type Person, type View } from "./call";
import { Sound, Tile, type TileProps, Timer, Video, token, unblock, useBlocked, useBox, useDark, useGrid, useLive, useMediaKeys, usePip } from "./parts";
import { Panel, type PanelKey, personalMenu } from "./Panels";
import type { Recorder } from "./record";
import { type Rep, dayText, googleLink, ics, lenText, nextAt, repText, timeText } from "./when";

const WHY: Record<string, [string, string]> = {
  gone: ["This meeting is over", "Ask for a new link."], ended: ["The meeting has ended", "Thanks for joining."], expired: ["This meeting link has expired", "Ask the organizer for a new one."], left: ["You left the meeting", ""],
  denied: ["You were not let in", "Ask the person who sent you the link."], removed: ["You were removed from the meeting", ""], full: ["This meeting is full", "Up to 15 people can join."], moved: ["You joined from another tab", ""],
  limit: ["The meeting was stopped", "The free meeting time for this month is used up. Meetings work again on the 1st."], lost: ["The connection was lost", "Check your internet and join again."],
  uninvited: ["Only invited people can join", "Ask the organizer to invite you. If you were invited, sign in to Hearth first or use your own link."], members: ["Only people on Hearth can join", "Sign in to Hearth in this browser, then open the link again."],
};
type Info = { title: string; by: string; start?: number | null; mins?: number; tz?: string; rep?: Rep; until?: string | null; access?: Access };

export function MeetPage({ id }: { id: string }) {
  const [info, setInfo] = useState<Info | null>(null), [bad, setBad] = useState(""), [me, setMe] = useState<any>(undefined), [call, setCall] = useState<Call | null>(null), pass = location.hash.slice(1);
  useEffect(() => { filesApi<Info>(`meet/${id}`, {}, false).then((x) => { setInfo(x); document.title = x.title; }).catch((e) => setBad((e as ApiError).code === "not_found" ? "gone" : words(e))); token().then((t) => (t ? rpc("whoami") : null)).then(setMe).catch(() => setMe(null)); }, [id]);
  useDark();
  if (bad) return <Door title={WHY[bad]?.[0] ?? "The meeting can't be opened"} text={WHY[bad]?.[1] ?? bad} />;
  if (!info || me === undefined) return <Door title="" text="Opening the meeting…" />;
  if (call) return <Room call={call} id={id} info={info} me={me} again={() => setCall(null)} />;
  return <Lobby id={id} info={info} me={me} go={(name, s, mic, cam, effect) => setCall(new Call(id, name, token, s, mic, cam, { pass: /^[0-9a-f]{24}$/.test(pass) ? pass : undefined, effect }))} />;
}
const Door = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => <main className="door"><div className="door-in"><img src="/icon.svg" alt="" width={56} height={56} className="mark" />{title && <h1>{title}</h1>}{text && <p className="sub">{text}</p>}{children}</div></main>;
const Brand = () => <a className="brand" href="/" aria-label="Hearth"><img src="/icon.svg" alt="" width={30} height={30} /></a>;

/** Check your camera and microphone before anyone sees you. */
function Lobby({ id, info, me, go }: { id: string; info: Info; me: any; go: (name: string, s: MediaStream | null, mic: boolean, cam: boolean, effect: string) => void }) {
  const [name, setName] = useState(() => me?.name ?? localStorage.getItem("meet:name") ?? ""), [s, setS] = useState<MediaStream | null>(null), [mic, setMic] = useState(true), [cam, setCam] = useState(true), [err, setErr] = useState(""), [devs, setDevs] = useState<MediaDeviceInfo[]>([]), used = useRef(false), cur = useRef<MediaStream | null>(null), [effect] = useState(() => { try { return localStorage.getItem("meet:back") ?? ""; } catch { return ""; } });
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
  const join = (e: FormEvent) => { e.preventDefault(); used.current = true; if (!me) localStorage.setItem("meet:name", name.trim()); if (!cam) s?.getVideoTracks().forEach((t) => { t.stop(); s.removeTrack(t); }); go(name.trim(), s, mic, cam, effect); };
  const hasV = !!s?.getVideoTracks().length, hasA = !!s?.getAudioTracks().length, plan = { start: info.start ?? null, mins: info.mins ?? 60, tz: info.tz ?? "UTC", rep: info.rep ?? "" as Rep, until: info.until }, next = nextAt(plan), early = !!next && next > Date.now() + 15 * 60_000;
  const cal = { ...plan, id, title: info.title, url: `${location.origin}/m/${id}` };
  const pick = (kind: string, label: string, on: (id: string) => void) => { const l = devs.filter((d) => d.kind === kind && d.deviceId); return l.length > 1 && <label>{label}<select className="field" onChange={(e) => on(e.target.value)} value={(kind === "audioinput" ? s?.getAudioTracks()[0] : s?.getVideoTracks()[0])?.getSettings().deviceId}>{l.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `${label} ${i + 1}`}</option>)}</select></label>; };
  return (
    <main className="lobby"><div className="lob">
      <div className="prev">{hasV && cam ? <Video s={s} mirror /> : <Avatar id={name || "?"} name={name || "?"} src={me?.avatar} size={96} />}
        <div className="pb"><button type="button" className={`cb ${mic && hasA ? "" : "off"}`} disabled={!hasA} onClick={() => setMic(!mic)} aria-label={mic ? "Turn microphone off" : "Turn microphone on"}><Icon n={mic && hasA ? "mic" : "micoff"} w="fill" /></button><button type="button" className={`cb ${cam && hasV ? "" : "off"}`} disabled={!hasV} onClick={() => setCam(!cam)} aria-label={cam ? "Turn camera off" : "Turn camera on"}><Icon n={cam && hasV ? "video" : "videooff"} w="fill" /></button></div></div>
      <form onSubmit={join}><h1>{info.title}</h1>
        {next && <p className="when"><Icon n="cal" s={20} w="fill" /><span><b>{dayText(next)}, {timeText(next)}</b>, {lenText(plan.mins)}{plan.rep ? `, ${repText(plan.rep)}` : ""}</span></p>}
        <p className="sub">{info.by} {next ? "planned" : "started"} this meeting. {me ? `You join as ${me.name}.` : info.access === "open" ? "You don't need an account." : "You don't need an account. Someone will let you in."}</p>
        {early && <div className="row calrow"><button type="button" className="btn ghost small" onClick={() => download(new Blob([ics(cal)], { type: "text/calendar" }), "meeting.ics")}><Icon n="caladd" s={18} />Add to calendar</button><a className="btn ghost small" href={googleLink(cal)} target="_blank" rel="noopener">Google Calendar</a></div>}
        {!me && <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" required /></label>}
        {pick("audioinput", "Microphone", (x) => open(x, s?.getVideoTracks()[0]?.getSettings().deviceId))}{pick("videoinput", "Camera", (x) => open(s?.getAudioTracks()[0]?.getSettings().deviceId, x))}
        {err && <p className="hint">{err}</p>}<button className="btn sun big" disabled={!name.trim()}>{early ? "Join already" : "Join meeting"}</button></form>
    </div></main>
  );
}

function Room({ call, id, info, me, again }: { call: Call; id: string; info: Info; me: any; again: () => void }) {
  const v = useSyncExternalStore(call.subscribe, call.get), [panel, setPanel] = useState<PanelKey>(""), [more, setMore] = useState(false), [faces, setFaces] = useState(false), [seen, setSeen] = useState(0), [ask, setAsk] = useState(false), [menu, setMenu] = useState<Person | null>(null), blocked = useBlocked(), note = useLive(call);
  const [layout, setLayout] = useState<"grid" | "speaker">("grid"), [pin, setPin] = useState(""), [shapes, setShapes] = useState<Record<string, number>>({}), shape = (pid: string) => (r: number) => setShapes((s) => (Math.abs((s[pid] ?? 0) - r) < 0.01 ? s : { ...s, [pid]: r }));
  const here = near(v), self = here.find((p) => p.id === v.me), others = here.filter((p) => p.id !== v.me), order = [...(self ? [self] : []), ...others], fresh = v.chat.length - seen, chief = leads(v.role);
  const live = (p: Person) => (p.id === v.me ? v.cam : p.video && !!v.media[`${p.id}:v`]), screen = here.find((p) => p.screen && (p.id === v.me || v.media[`${p.id}:s`]));
  // Whoever spoke last stays large in speaker view, so the picture doesn't jump in every pause.
  const [voice, setVoice] = useState(""); const talker = others.find((p) => p.talk)?.id; useEffect(() => { if (talker) setVoice(talker); }, [talker]);
  const spot = here.find((p) => v.spot.includes(p.id)), chosen = here.find((p) => p.id === pin) ?? spot ?? (layout === "speaker" ? others.find((p) => p.id === voice) ?? others[0] : undefined), big = screen || order.length < 2 ? undefined : chosen, strip = !!screen || !!big;
  const rest = strip ? order.filter((p) => p !== big) : order, [grid, { k, box }] = useGrid(order.map((p) => (live(p) ? shapes[p.id] ?? 0.5625 : undefined)), !strip), [main, mainBox] = useBox();
  const mainOne = chosen ?? others.find((p) => p.id === voice) ?? others[0]; useEffect(() => call.main(mainOne?.id ?? ""), [mainOne?.id]);
  const pip = usePip(screen && screen.id !== v.me ? v.media[`${screen.id}:s`] : mainOne ? v.media[`${mainOne.id}:v`] : null, mainOne?.name ?? v.title);
  const leave = () => { if (v.people.length > 1 && (chief || rec.current)) setAsk(true); else void quit(); };
  useMediaKeys(call, v, v.title, () => void quit(), pip.go);
  useEffect(() => { if (panel === "chat") setSeen(v.chat.length); }, [panel, v.chat.length]); useEffect(() => setSeen(0), [v.room]);
  const touch = matchMedia("(pointer: coarse)").matches, canShare = !!navigator.mediaDevices?.getDisplayMedia, url = `${location.origin}/m/${id}`;
  const share = async (u = url) => { if (navigator.share && touch) { try { await navigator.share({ title: v.title, url: u }); return; } catch (e: any) { if (e.name === "AbortError") return; } } call.notice?.((await copy(u)) ? "Link copied" : u); };

  // ---- recording happens here, on this device
  const rec = useRef<Recorder | null>(null), [recBusy, setRecBusy] = useState(false), saving = useRef(false);
  const stopRec = async () => { const r = rec.current; if (!r || saving.current) return; saving.current = true; setRecBusy(true); rec.current = null; call.do("rec", { on: false }); const f = await r.stop().catch(() => null); saving.current = false; setRecBusy(false); if (f) { download(f.file, f.name); call.notice?.("The recording was saved to this device."); } else call.notice?.("There was nothing to save."); };
  const startRec = async () => { setRecBusy(true); try { const m = await import("./record"); if (!m.canRecord()) return call.notice?.("This browser can't record. Try Chrome or Edge on a computer."); if ((await call.ask_("rec", { on: true })) === false) return; rec.current = await m.record(call, v.title, () => void stopRec()); } catch (e) { console.warn("record", e); call.do("rec", { on: false }); call.notice?.("The recording could not be started."); } finally { setRecBusy(false); } };
  const quit = async () => { await stopRec(); call.leave(); };
  useEffect(() => { if (v.step === "ended") void stopRec(); }, [v.step]); useEffect(() => { if (rec.current && v.step === "in" && !v.rec) void stopRec(); }, [v.rec]);
  useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (rec.current) e.preventDefault(); }; addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f); }, []);
  const [asked, setAsked] = useState(0), consent = v.step === "in" && !!v.rec && v.rec.pid !== v.me && asked !== v.rec.at && !self?.rok;

  if (v.step === "joining") return v.stuck ? <Door title="Still trying to connect" text="Your network or browser may be blocking the meeting. Try another Wi-Fi, mobile data or a different browser."><button className="btn ghost" onClick={() => call.leave()}>Stop trying</button></Door> : <Door title="" text="Joining…" />;
  if (v.step === "waiting") return <Door title="You're in the waiting room" text={v.host ? "Someone in the meeting will let you in soon." : "The meeting hasn't started yet. You'll be let in when the host is there."}><p className="hint">Keep this page open.</p><button className="btn ghost" onClick={() => call.leave()}>Leave</button></Door>;
  if (v.step === "ended") return <Door title={(WHY[v.why] ?? WHY.lost)[0]} text={(WHY[v.why] ?? WHY.lost)[1]}>{["left", "lost", "full", "members", "uninvited"].includes(v.why) && <button className="btn" onClick={again}>{["members", "uninvited"].includes(v.why) ? "Try again" : "Join again"}</button>}{me ? <a className="btn ghost" href="/">Open Hearth</a> : ["members", "uninvited"].includes(v.why) ? <a className="btn ghost" href="/">Sign in to Hearth</a> : null}</Door>;

  const tile = (p: Person, x: Partial<TileProps> = {}) => <Tile key={p.id} p={p} v={v} call={call} me={p.id === v.me} shape={shapes[p.id]} onShape={shape(p.id)} onClick={() => setMenu(p)} {...x}>{(v.spot.includes(p.id) || p.id === pin) && <span className="tp" role="img" aria-label={v.spot.includes(p.id) ? "Spotlight" : "Pinned"}><Icon n={v.spot.includes(p.id) ? "star" : "pin"} s={15} w="fill" /></span>}</Tile>;
  const gap = Math.ceil(order.length / k) * k - order.length, open = (x: PanelKey) => { setMore(false); setPanel(panel === x ? "" : x); }, Btn = ({ n, label, on, off, go, badge, w, cls = "" }: { n: string; label: string; on?: boolean; off?: boolean; go: () => void; badge?: number; w?: "fill" | "bold"; cls?: string }) => <button type="button" className={`cb ${on ? "act" : ""} ${off ? "off" : ""} ${cls}`} onClick={go} aria-label={label} title={label}><Icon n={n} w={w ?? (on ? "fill" : "regular")} />{!!badge && <span className="badge">{badge}</span>}</button>;
  const lines = v.caps.slice(-3), here2 = v.br && v.room ? v.br.names[v.room - 1] : "", hands = here.filter((p) => p.hand).sort((a, b) => a.hand - b.hand);
  const It = ({ n, t, go, on, sw, sub }: { n: string; t: string; go: () => void; on?: boolean; sw?: boolean; sub?: string }) => <button role={sw ? "switch" : "menuitem"} aria-checked={sw ? !!on : undefined} onClick={go}><Icon n={n} /><span>{t}{sub && <small>{sub}</small>}</span>{sw && <i className={`sw2 ${on ? "on" : ""}`} />}</button>;
  return (
    <div className={`meet room ${panel ? "side-on" : ""}`}>
      <header className="mh"><div className="mt"><b>{here2 || v.title}</b><span>{here2 ? `${v.title}, ` : ""}<Timer since={v.started ?? v.since} /></span></div>
        {v.rec && <span className="recdot" role="status"><i />{v.rec.pid === v.me ? "You are recording" : "Recording"}</span>}
        {v.br?.until && <span className="recdot rt">Rooms close in <Down to={v.br.until} /></span>}
        <div className="mhb"><IconBtn n={layout === "grid" ? "speaker" : "gridv"} label={layout === "grid" ? "Speaker view" : "Grid view"} onClick={() => { setLayout(layout === "grid" ? "speaker" : "grid"); setPin(""); }} /><button className="ppl" onClick={() => open("people")} aria-label={`People, ${v.people.length}`}><Icon n="people" s={21} w="fill" />{v.people.length}{hands.length > 0 && <em aria-hidden="true">✋</em>}</button></div></header>
      <div className="notes">
        {!v.online ? <div className="mn">Connection lost. Reconnecting…</div> : note ? <div className="mn" role="status">{note}</div> : v.weak ? <div className="mn dim" role="status"><Icon n="weak" s={18} w="bold" />Your connection is weak{v.weak === 2 && others.length > 1 ? ". Fewer pictures are shown." : ""}</div> : null}
        {blocked && <button className="mn act" onClick={unblock}>Tap to turn on the sound</button>}
        {v.said && <div className="knock" role="alert"><span><b>{v.said.name}:</b> {v.said.text}</span><button className="btn small" onClick={() => call.clear("said")}>OK</button></div>}
        {v.help && v.br && <div className="knock" role="alert"><span><b>{v.help.name}</b> asks for help in {v.br.names[v.help.br - 1]}</span><button className="btn small ghost" onClick={() => call.clear("help")}>Later</button><button className="btn small" onClick={() => { call.do("go", { br: v.help!.br }); call.clear("help"); }}>Go there</button></div>}
        {v.room > 0 && <div className="knock slim"><span>Breakout room</span>{!chief && <button className="btn small ghost" onClick={() => { call.do("help"); call.notice?.("The organizer was told."); }}>Ask for help</button>}<button className="btn small" onClick={() => call.do("go", { br: 0 })}>Main room</button></div>}
        {v.room === 0 && v.br && !chief && v.br.put[v.me] > 0 && <div className="knock slim"><span>Your room is {v.br.names[v.br.put[v.me] - 1]}.</span><button className="btn small" onClick={() => call.do("go", { br: v.br!.put[v.me] })}>Go there</button></div>}
        {v.mod && v.knock.length > 0 && <div className="knock" role="alert"><span><b>{v.knock[0].name}</b> {v.knock.length > 1 ? `and ${v.knock.length - 1} more want` : "wants"} to join</span><button className="btn small ghost" onClick={() => call.do("deny", { id: v.knock[0].id })}>Decline</button><button className="btn small" onClick={() => call.do("admit", { id: v.knock[0].id })}>Let in</button>{v.knock.length > 1 && <button className="btn small ghost" onClick={() => call.do("admit", { id: "*" })}>Let all in</button>}</div>}
      </div>
      <div className={`stagearea ${strip ? "focus" : ""}`}>
        {strip ? <><div className="main" ref={main}>{screen ? <div className="tile scr"><Video s={screen.id === v.me ? v.screenStream : v.media[`${screen.id}:s`]} fit /><span className="tn"><span>{screen.id === v.me ? "You are sharing your screen" : `${screen.name}'s screen`}</span></span></div> : tile(big!, { box: mainBox, face: 120 })}</div><div className="strip">{rest.map((p) => tile(p, { face: 52 }))}</div></>
          : <div className="grid" ref={grid} style={{ "--c": k * 2 } as any}>{order.map((p, i) => <div key={p.id} className="cell" style={i === order.length - (k - gap) && gap ? { gridColumnStart: gap + 1 } : undefined}>{tile(p, { box })}</div>)}</div>}
        {v.people.length === 1 && <div className="alone"><p>You're the only one here.</p><button className="btn" onClick={() => (chief ? setPanel("invite") : void share())}><Icon n="invite" />{chief ? "Invite people" : "Share meeting link"}</button></div>}
        {v.cap && <div className="caps" aria-live="polite">{lines.length ? lines.map((l, i) => <p key={`${l.id}${l.at}${i}`}><b>{l.id === v.me ? "You" : l.name}</b>{l.text}</p>) : <p className="soft1">Captions are on. Text appears a moment after someone speaks.</p>}</div>}
        <div className="floats" aria-hidden="true">{v.reacts.map((r) => <span key={r.k} style={{ left: `${8 + ((r.k * 37) % 70)}%` }}><i>{r.e}</i><small>{r.id === v.me ? "You" : r.name}</small></span>)}</div>
      </div>
      {Object.entries(v.media).filter(([x]) => x.endsWith(":a")).map(([x, s]) => <Sound key={x} s={s} />)}{pip.el}
      <footer className="mc"><div className="dock">
        <Btn n={v.mic ? "mic" : "micoff"} w="fill" off={!v.mic} label={v.mic ? "Turn microphone off" : "Turn microphone on"} go={() => void call.setMic(!v.mic)} />
        <Btn n={v.cam ? "video" : "videooff"} w="fill" off={!v.cam} label={v.cam ? "Turn camera off" : "Turn camera on"} go={() => void call.setCam(!v.cam)} />
        {!touch && canShare && may(v, "share") && <Btn n="screen" on={v.sharing} label={v.sharing ? "Stop sharing" : "Share screen"} go={() => void call.share()} />}
        <Btn n="smile" on={faces || v.hand} label="Reactions and raise hand" go={() => setFaces(!faces)} />
        <Btn n="bubble" on={panel === "chat"} label="Meeting chat" badge={panel === "chat" ? 0 : fresh} go={() => open("chat")} />
        <Btn n="dots" w="bold" on={more} label="More" go={() => setMore(!more)} />
        <Btn n="hang" w="fill" cls="leave" label="Leave meeting" go={leave} />
      </div>
        {faces && <div className="veil clear" onClick={() => setFaces(false)}><div className="menu mm fc" role="menu" aria-label="Reactions" onClick={(e) => e.stopPropagation()}><div className="faces2">{may(v, "react") ? v.faces.map((e) => <button key={e} aria-label={`React with ${e}`} onClick={() => { call.do("react", { e }); setFaces(false); }}>{e}</button>) : <p className="mnote">Reactions are off in this meeting.</p>}</div><button onClick={() => { call.setHand(!v.hand); setFaces(false); }}><Icon n="hand" w={v.hand ? "fill" : "regular"} /><span>{v.hand ? "Lower hand" : "Raise hand"}</span></button></div></div>}
        {more && <div className="veil clear" onClick={() => setMore(false)}><div className="menu mm big" role="menu" aria-label="More" onClick={(e) => { if ((e.target as HTMLElement).closest("button")?.getAttribute("role") === "switch") e.stopPropagation(); }}>
          <It n="cc" t="Captions" sw on={v.cap} go={() => void call.setCap(!v.cap)} /><It n="wave" t="Remove background noise" sw on={v.noise} go={() => void call.setNoise(!v.noise)} />
          <It n="palette" t="Background" go={() => open("back")} />{touch && v.cam && <It n="flip" t="Switch camera" go={() => void call.flip()} />}{touch && canShare && may(v, "share") && <It n="screen" t={v.sharing ? "Stop sharing" : "Share screen"} go={() => void call.share()} />}{pip.can && <It n="pip" t={pip.on ? "Close small window" : "Small window"} go={pip.go} />}<It n="sliders" t="Microphone, camera, sound" go={() => open("devices")} />
          <hr /><It n="invite" t="Invite people" go={() => (chief ? open("invite") : void share())} /><It n="people" t="People" go={() => open("people")} />
          {chief && <><hr /><It n="rec" t={rec.current ? "Stop recording" : recBusy ? "One moment…" : "Record"} sub={rec.current ? undefined : "Saved on this device. Everyone is asked first."} go={() => { if (recBusy) return; void (rec.current ? stopRec() : v.rec ? call.notice?.(`${v.rec.name} is already recording`) : startRec()); }} /><It n="door" t="Breakout rooms" go={() => open("rooms")} /><It n="log" t="Attendance" go={() => open("sheet")} /><It n="gear" t="Meeting settings" go={() => open("settings")} /></>}
        </div></div>}
      </footer>
      {panel && <Panel k={panel} set={setPanel} v={v} call={call} id={id} me={me} info={info} share={share} onPerson={setMenu} />}
      {menu && v.people.some((p) => p.id === menu.id) && personalMenu({ p: v.people.find((p) => p.id === menu.id)!, v, call, pin, setPin, close: () => setMenu(null) })}
      {consent && <div className="veil mid"><div className="askbox" role="alertdialog" aria-label="Recording"><h2>{v.rec!.name} is recording this meeting</h2><p>If you agree, your voice, picture and name are in the recording. If not, you can stay, but you won't be in it.</p><button className="btn sun" onClick={() => call.agree(true)}>I agree</button><button className="btn ghost" onClick={() => setAsked(v.rec!.at)}>Stay without being recorded</button><button className="btn ghost red" onClick={() => void quit()}>Leave</button></div></div>}
      {ask && <Leave v={v} recording={!!rec.current} onClose={() => setAsk(false)} leave={() => void quit()} end={async () => { await stopRec(); call.do("end"); }} />}
    </div>
  );
}
/** Counts down to a moment. */
export function Down({ to }: { to: number }) { const [, t] = useState(0); useEffect(() => { const i = setInterval(() => t((x) => x + 1), 500); return () => clearInterval(i); }, []); const s = Math.max(0, Math.ceil((to - Date.now()) / 1000)); return <>{s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s} s`}</>; }
function Leave({ v, recording, onClose, leave, end }: { v: View; recording: boolean; onClose: () => void; leave: () => void; end: () => void }) {
  return <div className="veil mid" onClick={(e) => e.target === e.currentTarget && onClose()}><div className="askbox" role="alertdialog" aria-label="Leave"><h2>Leave the meeting?</h2>{recording && <p>Your recording stops and is saved to this device.</p>}<button className="btn sun" onClick={() => { onClose(); leave(); }}><Icon n="hang" s={20} w="fill" />Leave</button>{leads(v.role) && <button className="btn ghost red" onClick={() => { onClose(); end(); }}>End for everyone</button>}<button className="btn ghost" onClick={onClose}>Stay</button></div></div>;
}
