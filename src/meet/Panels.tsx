// The side of a meeting: chat, people, settings, breakout rooms, invitations, backgrounds and attendance.
import { useEffect, useRef, useState } from "react";
import { filesApi, rpc } from "../lib/api";
import { Rich } from "../ui/Bubble";
import { Avatar, Icon, IconBtn, hhmm } from "../ui/bits";
import { BACKS, scene } from "./back";
import { type Call, type Person, type Role, type View, leads, may, speaks, speech } from "./call";
import { ALLOWS, Attendance, Doors, ROLES, type Sheet } from "./shared";
import { Down } from "./Meet";
import { type Out, outputs } from "./parts";

export type PanelKey = "" | "chat" | "people" | "settings" | "rooms" | "invite" | "back" | "devices" | "sheet";
type P = { k: PanelKey; set: (k: PanelKey) => void; v: View; call: Call; id: string; me: any; info: { title: string }; share: (u?: string) => void; onPerson: (p: Person) => void };
const TITLES: Record<string, string> = { chat: "Meeting chat", people: "People", settings: "Meeting settings", rooms: "Breakout rooms", invite: "Invite people", back: "Background", devices: "Microphone, camera, sound", sheet: "Attendance" };
const roleOf = (p: Person) => (!p.member && p.role !== "guest" ? `${ROLES[p.role]}, guest` : ROLES[p.role]);

export function Panel(x: P) {
  const { k, set, v, call } = x;
  return <aside className="panel" aria-label={TITLES[k]}><header><h2>{k === "chat" && v.room && v.br ? `Chat in ${v.br.names[v.room - 1]}` : TITLES[k]}</h2><IconBtn n="close" label="Close" onClick={() => set("")} /></header>
    {k === "chat" ? <Chat v={v} call={call} /> : <div className="pl">{k === "people" ? <People {...x} /> : k === "settings" ? <Settings {...x} /> : k === "rooms" ? <Rooms {...x} /> : k === "invite" ? <Invite {...x} /> : k === "back" ? <Backs {...x} /> : k === "devices" ? <Devices {...x} /> : <Sheet_ {...x} />}</div>}</aside>;
}

function Chat({ v, call }: { v: View; call: Call }) {
  const [text, setText] = useState(""), end = useRef<HTMLDivElement>(null), ok = may(v, "chat"); useEffect(() => { end.current?.scrollIntoView(); }, [v.chat.length]);
  return <><div className="pl">{!v.chat.length && <p className="note">Messages here are gone when you leave.</p>}{v.chat.map((l, i) => <div key={i} className="ln"><b>{l.id === v.me ? "You" : l.name}</b><small>{hhmm(l.at)}</small><p><Rich t={l.text} /></p></div>)}<div ref={end} /></div>
    {ok ? <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) call.say(text); setText(""); }}><input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Message everyone" maxLength={1000} aria-label="Message everyone" /><button className="ib solid" aria-label="Send" disabled={!text.trim()}><Icon n="send" /></button></form> : <p className="note pad1">The organizer has turned the chat off for now.</p>}</>;
}

function People({ v, call, share, onPerson, set }: P) {
  const lead = speaks(v.role), rooms = v.br ? ["Main room", ...v.br.names] : [""], hands = v.people.filter((p) => p.hand);
  const row = (p: Person) => <button key={p.id} className="person" onClick={() => onPerson(p)}><Avatar id={p.id} name={p.name} src={p.avatar} size={38} /><span><b>{p.id === v.me ? "You" : p.name}</b><small>{roleOf(p)}</small></span><span className="stat">{!!p.hand && <i role="img" aria-label="Hand raised">✋</i>}{p.net > 0 && <Icon n="weak" s={18} w="bold" />}{!p.video && <Icon n="videooff" s={18} />}<Icon n={p.audio ? "mic" : "micoff"} s={18} w={p.audio ? "fill" : "regular"} /></span></button>;
  const sort = (l: Person[]) => [...l].sort((a, b) => (a.hand || Infinity) - (b.hand || Infinity) || +(b.id === v.me) - +(a.id === v.me) || a.name.localeCompare(b.name));
  return <>{v.mod && v.knock.length > 0 && <section><h3 className="cap2">Waiting</h3>{v.knock.map((k) => <div key={k.id} className="person"><Avatar id={k.id} name={k.name} size={38} /><span><b>{k.name}</b><small>{k.member ? "Has a Hearth account" : "Guest"}</small></span><button className="btn small ghost" onClick={() => call.do("deny", { id: k.id })}>Decline</button><button className="btn small" onClick={() => call.do("admit", { id: k.id })}>Let in</button></div>)}{v.knock.length > 1 && <button className="btn ghost" onClick={() => call.do("admit", { id: "*" })}>Let all in</button>}</section>}
    {rooms.map((r, i) => { const l = sort(v.people.filter((p) => p.br === i)); return l.length || v.br ? <section key={i}>{v.br ? <h3 className="cap2">{r}, {l.length}</h3> : <h3 className="cap2">In the meeting, {l.length} of 15</h3>}{l.map(row)}</section> : null; })}
    {lead && v.people.length > 1 && <div className="row wrap1"><button className="btn ghost small" onClick={() => call.do("mute", { id: "*" })}><Icon n="micoff" s={18} />Mute everyone</button>{hands.length > 0 && <button className="btn ghost small" onClick={() => call.do("lower", { id: "*" })}>Lower all hands</button>}</div>}
    <button className="btn sun" onClick={() => (leads(v.role) ? set("invite") : share())}><Icon n="invite" />{leads(v.role) ? "Invite people" : "Share meeting link"}</button></>;
}

/** What you can do with one person, opened by touching their picture or their name. */
export function personalMenu({ p, v, call, pin, setPin, close }: { p: Person; v: View; call: Call; pin: string; setPin: (id: string) => void; close: () => void }) {
  const me = p.id === v.me, chief = leads(v.role), rank = (r: Role) => (r === "host" ? 3 : r === "cohost" ? 2 : r === "presenter" ? 1 : 0), above = rank(v.role) > rank(p.role), same = p.br === v.room;
  const It = ({ n, t, go, red, on }: { n: string; t: string; go: () => void; red?: boolean; on?: boolean }) => <button role="menuitem" className={red ? "red" : ""} onClick={() => { close(); go(); }}><Icon n={n} w={on ? "fill" : "regular"} /><span>{t}</span></button>;
  const spot = v.spot.includes(p.id);
  return <div className="veil mid2" onClick={close}><div className="menu pm" role="menu" aria-label={p.name} onClick={(e) => e.stopPropagation()}><div className="person"><Avatar id={p.id} name={p.name} src={p.avatar} size={46} /><span><b>{me ? `${p.name} (you)` : p.name}</b><small>{roleOf(p)}{v.br ? `, ${p.br ? v.br.names[p.br - 1] : "main room"}` : ""}</small></span></div>
    {same && <It n={pin === p.id ? "unpin" : "pin"} t={pin === p.id ? "Unpin" : "Pin for me"} go={() => setPin(pin === p.id ? "" : p.id)} />}
    {chief && same && <It n="star" on={spot} t={spot ? "End spotlight" : "Spotlight for everyone"} go={() => call.do("spot", { id: p.id, on: !spot })} />}
    {speaks(v.role) && !!p.hand && !me && <It n="hand" t="Lower hand" go={() => call.do("lower", { id: p.id })} />}
    {!me && above && p.audio && <It n="micoff" t="Mute" go={() => call.do("mute", { id: p.id })} />}
    {!me && chief && above && p.video && <It n="videooff" t="Turn camera off" go={() => call.do("camoff", { id: p.id })} />}
    {chief && v.br && !me && [0, ...v.br.names.map((_, i) => i + 1)].filter((i) => i !== p.br).map((i) => <It key={i} n="door" t={`Move to ${i ? v.br!.names[i - 1] : "the main room"}`} go={() => call.do("put", { id: p.id, br: i })} />)}
    {v.role === "host" && !me && <><hr />{(["cohost", "presenter", "participant"] as const).filter((r) => r !== p.role && !(r === "participant" && p.role === "guest") && !(r === "cohost" && !p.member)).map((r) => <It key={r} n={r === "cohost" ? "crown" : r === "presenter" ? "screen" : "person"} t={`Make ${r === "cohost" ? "co-organizer" : r}`} go={() => call.do("role", { id: p.id, role: r })} />)}</>}
    {!me && chief && above && <><hr /><It n="out" red t="Remove from the meeting" go={() => call.do("kick", { id: p.id })} /></>}
  </div></div>;
}

function Settings({ v, call }: P) {
  // A switch moves at once, and goes back if the server says no.
  const [now, setNow] = useState({ access: v.access, guests: v.guests, allow: v.allow }); useEffect(() => setNow({ access: v.access, guests: v.guests, allow: v.allow }), [v.access, v.guests, v.allow]);
  const put = (x: Partial<typeof now>) => { setNow({ ...now, ...x }); void call.ask_("set", x).then((r) => { if (r === false) setNow({ access: call.view.access, guests: call.view.guests, allow: call.view.allow }); }); };
  return <><Doors value={now.access} guests={now.guests} on={(access, guests) => put({ access, guests })} />
    <section><h3 className="cap2">Participants and guests can</h3>{ALLOWS.map(([k, t]) => <label key={k} className="check"><span>{t}</span><input type="checkbox" className="sw" checked={now.allow[k]} onChange={(e) => put({ allow: { ...now.allow, [k]: e.target.checked } })} /></label>)}</section>
    <section className="roles"><h3 className="cap2">Roles</h3><p><b>Organizer</b> can do everything and gives out roles.</p><p><b>Co-organizer</b> runs the meeting too: settings, recording, breakout rooms, removing people.</p><p><b>Presenter</b> can always speak and share the screen, let people in and mute others.</p><p><b>Participant</b> can do what is switched on above.</p><p><b>Guest</b> is a participant without an account. To share a screen, a guest has to be made presenter.</p>{v.role === "host" && <p className="note">Touch a name under People to change a role.</p>}</section></>;
}

function Rooms({ v, call }: P) {
  const movable = v.people.filter((p) => !leads(p.role)), [n, setN] = useState(2), [how, setHow] = useState<"auto" | "hand">("auto"), [put, setPut] = useState<Record<string, number>>({}), [mins, setMins] = useState(0), [text, setText] = useState("");
  const spread = () => { const l = [...movable].sort(() => Math.random() - 0.5); return Object.fromEntries(l.map((p, i) => [p.id, (i % n) + 1])); };
  const names = Array.from({ length: n }, (_, i) => `Room ${i + 1}`);
  if (v.br) return <>{["Main room", ...v.br.names].map((r, i) => { const l = v.people.filter((p) => p.br === i); return <section key={i} className="brm"><div className="brh"><b>{r}</b><small>{l.length ? l.map((p) => (p.id === v.me ? "You" : p.name)).join(", ") : "Nobody here"}</small></div>{v.room === i ? <span className="chip1">You are here</span> : <button className="btn small ghost" onClick={() => call.do("go", { br: i })}>Visit</button>}</section>; })}
    <p className="note">To move someone, touch their name under People.</p>
    <form className="row" onSubmit={(e) => { e.preventDefault(); call.do("tell", { text }); setText(""); call.notice?.("Sent to all rooms"); }}><input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Tell all rooms something" aria-label="Tell all rooms something" maxLength={300} /><button className="ib solid" aria-label="Send to all rooms" disabled={!text.trim()}><Icon n="send" /></button></form>
    <button className="btn red1" disabled={!!v.br.until && v.br.until - Date.now() < 11_000} onClick={() => call.do("unroom")}>{v.br.until && v.br.until - Date.now() < 11_000 ? <>Closing in <Down to={v.br.until} /></> : "Close all rooms"}</button></>;
  return <><p className="note">Small groups talk among themselves, then everyone comes back. You can visit every room.</p>
    <label className="check"><span>Number of rooms</span><span className="step"><IconBtn n="minus" label="Fewer rooms" disabled={n <= 2} onClick={() => setN(n - 1)} /><b>{n}</b><IconBtn n="plus" label="More rooms" disabled={n >= 7} onClick={() => setN(n + 1)} /></span></label>
    <fieldset className="seg"><legend>Who goes where</legend><label><input type="radio" name="how" checked={how === "auto"} onChange={() => setHow("auto")} /><span>Mix them</span></label><label><input type="radio" name="how" checked={how === "hand"} onChange={() => { setHow("hand"); setPut(spread()); }} /><span>I choose</span></label></fieldset>
    {how === "hand" && movable.map((p) => <label key={p.id} className="person"><Avatar id={p.id} name={p.name} src={p.avatar} size={34} /><span><b>{p.name}</b></span><select className="field slim" aria-label={`Room for ${p.name}`} value={Math.min(put[p.id] ?? 0, n)} onChange={(e) => setPut({ ...put, [p.id]: +e.target.value })}><option value={0}>Main room</option>{names.map((r, i) => <option key={i} value={i + 1}>{r}</option>)}</select></label>)}
    <label className="check"><span>Close by themselves after</span><select className="field slim" value={mins} onChange={(e) => setMins(+e.target.value)}><option value={0}>Never</option>{[5, 10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></label>
    {!movable.length && <p className="note">Nobody can be sent to a room yet. Organizers move around on their own.</p>}
    <button className="btn sun" disabled={!movable.length} onClick={() => void call.ask_("rooms", { names, put: how === "auto" ? spread() : Object.fromEntries(Object.entries(put).map(([k, r]) => [k, Math.min(r, n)])), mins })}>Open rooms</button></>;
}

function Invite({ v, call, id, me, share }: P) {
  const [list, setList] = useState<any[] | null>(null), [sent, setSent] = useState<Record<string, boolean>>({}), [name, setName] = useState(""), [made, setMade] = useState<{ name: string; url: string } | null>(null), url = `${location.origin}/m/${id}`;
  useEffect(() => { if (me) rpc("boot").then((b) => setList(b.members.filter((m: any) => m.id !== me.id && !m.disabled && !m.out))).catch(() => setList([])); }, []);
  const ring = async (u: string) => { setSent({ ...sent, [u]: true }); try { await rpc("meet_call", { p_room: id, p_users: [u] }); filesApi(`meet/${id}/ping`, { method: "POST" }).catch(() => {}); } catch (e: any) { setSent((s) => ({ ...s, [u]: false })); call.notice?.(e.code === "other_circle" ? "This person is in a different circle from others who are invited." : e.code === "not_owner" ? "Only the organizer can call people in." : "That didn't work. Try again."); } };
  return <><button className="btn sun" onClick={() => share()}><Icon n="link" />Share meeting link</button>{v.access === "restricted" && <p className="note">Only invited people can join. The link alone isn't enough.</p>}
    {!!list?.length && <section><h3 className="cap2">People on Hearth</h3>{list.map((m) => { const here = v.people.some((p) => p.member && p.name === m.name); return <div key={m.id} className="person"><Avatar id={m.id} name={m.name} src={m.avatar} size={38} /><span><b>{m.name}</b><small>{here ? "In the meeting" : sent[m.id] ? "Was asked to join" : `@${m.username}`}</small></span>{!here && <button className="btn small ghost" disabled={sent[m.id]} onClick={() => void ring(m.id)}>{sent[m.id] ? "Asked" : "Ask to join"}</button>}</div>; })}</section>}
    <section><h3 className="cap2">Somebody without an account</h3><p className="note">A personal link lets one guest straight in, also when only invited people can join.</p>{made ? <div className="madel"><b>Link for {made.name}</b><input className="field" readOnly value={made.url} onFocus={(e) => e.target.select()} aria-label={`Link for ${made.name}`} /><div className="row wrap1"><button className="btn small sun" onClick={() => share(made.url)}>Share</button><button className="btn small ghost" onClick={() => setMade(null)}>Another guest</button></div></div>
      : <form className="row" onSubmit={async (e) => { e.preventDefault(); const r = await call.ask_("pass", { name }); if (r) { setMade({ name: name.trim(), url: `${url}#${r.code}` }); setName(""); } }}><input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name of the guest" aria-label="Name of the guest" maxLength={40} /><button className="btn small" disabled={!name.trim()}>Make link</button></form>}</section></>;
}

function Backs({ v, call }: P) {
  const Thumb = ({ k }: { k: string }) => { const ref = useRef<HTMLCanvasElement>(null); useEffect(() => { const c = ref.current!.getContext("2d")!; if (k && !k.startsWith("blur")) scene(c, 160, 100, k); else { const g = c.createLinearGradient(0, 0, 160, 100); ["#5b5780", "#8f87c2", "#3d3a5c"].forEach((x, i) => g.addColorStop(i / 2, x)); c.fillStyle = k ? g : "#2c2a42"; c.fillRect(0, 0, 160, 100); } if (k.startsWith("blur")) { c.filter = `blur(${k === "blur2" ? 14 : 6}px)`; c.fillStyle = "#ffd23f"; c.beginPath(); c.arc(118, 34, 20, 0, 7); c.fill(); c.fillStyle = "#e88"; c.fillRect(14, 20, 34, 60); c.filter = "none"; } c.fillStyle = "#f4f3fa"; c.beginPath(); c.arc(80, 50, 15, 0, 7); c.fill(); c.beginPath(); c.ellipse(80, 102, 32, 34, 0, 0, 7); c.fill(); }, [k]); return <canvas ref={ref} width={160} height={100} />; };
  return <><div className="bgs" role="radiogroup" aria-label="Background">{BACKS.map(([k, t]) => <button key={k} role="radio" aria-checked={v.effect === k} className={v.effect === k ? "on" : ""} onClick={() => void call.setEffect(k)}><Thumb k={k} />{t}</button>)}</div><p className="note">Your camera picture is worked on by this device only.{v.cam ? "" : " Turn your camera on to see it."} The first time takes a few seconds.</p></>;
}

const LANGS: [string, string][] = [["", "Recognise it"], ["en", "English"], ["de", "Deutsch"], ["bn", "বাংলা"], ["ar", "العربية"], ["es", "Español"], ["fr", "Français"], ["hi", "हिन्दी"], ["it", "Italiano"], ["nl", "Nederlands"], ["pl", "Polski"], ["tr", "Türkçe"], ["ur", "اردو"]];
function Devices({ v, call }: P) {
  const [l, setL] = useState<MediaDeviceInfo[]>([]), [outs, setOuts] = useState<Out[]>([]), [lang, setLang] = useState(speech.get());
  const load = async () => { setL((await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? []); setOuts(await outputs(call)); }; useEffect(() => { void load(); navigator.mediaDevices?.addEventListener?.("devicechange", load); return () => navigator.mediaDevices?.removeEventListener?.("devicechange", load); }, [v.camStream]);
  const pick = (kind: string, t: string, cur: string, use: (id: string) => Promise<unknown>) => { const d = l.filter((x) => x.kind === kind && x.deviceId); return <label className="lf">{t}<select className="field" value={cur} onChange={(e) => void use(e.target.value).then(load)}>{!d.length && <option>Not found</option>}{d.map((x, i) => <option key={x.deviceId} value={x.deviceId}>{x.label || `${t} ${i + 1}`}</option>)}</select></label>; };
  return <>{pick("audioinput", "Microphone", call.micId(), (i) => call.useMic(i))}{v.cam ? pick("videoinput", "Camera", call.camId(), (i) => call.useCam(i)) : <p className="note">Turn your camera on to choose another one.</p>}
    {outs.length > 0 ? <label className="lf">Sound comes out of<select className="field" value={outs.find((o) => o.on)?.id ?? ""} onChange={(e) => { outs.find((o) => o.id === e.target.value)?.use(); setTimeout(load, 200); }}>{outs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label> : <p className="note">The sound follows your device. A connected headset or Bluetooth speaker is used by itself.</p>}
    <label className="lf">I speak<select className="field" value={lang} onChange={(e) => { speech.set(e.target.value); setLang(e.target.value); }}>{LANGS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select><small>Makes captions of what you say more accurate.</small></label></>;
}

function Sheet_({ call }: P) {
  const [s, setS] = useState<Sheet | null>(null); useEffect(() => { const f = () => call.ask_("sheet").then((r) => r && setS(r.sheet)); f(); const t = setInterval(f, 10_000); return () => clearInterval(t); }, []);
  return s ? <><Attendance s={s} /><p className="note">After the meeting you find this under Meetings, Past.</p></> : <p className="note">Loading…</p>;
}
