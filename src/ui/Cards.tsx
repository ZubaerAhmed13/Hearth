// Places, contacts, polls, events and calls: how they look in a chat, and how you make one.
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type CallInfo, type Contact, type Event_, type Msg, type Pending, type Place, type Poll, get, guard, nameOf, realName, sendCard, startCall, startDirect, toast, useStore, vote } from "../lib/store";
import { Avatar, Icon, IconBtn, Sheet, hhmm } from "./bits";
import { callText } from "./Bubble";
import { People } from "./Info";

type M = Msg | Pending;
const votesOf = (m: M) => ("votes" in m && m.votes) || [], sent = (m: M): m is Msg => !("state" in m);
function save(name: string, type: string, text: string) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); }

// ----------------------------------------------------------------- maps
const T = 256, toX = (lng: number, z: number) => ((lng + 180) / 360) * T * 2 ** z, toY = (lat: number, z: number) => { const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * T * 2 ** z; };
const toLng = (x: number, z: number) => (((x / (T * 2 ** z)) % 1) + 1) % 1 * 360 - 180, toLat = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / (T * 2 ** z)))) * 180) / Math.PI;
/** A small map. With `onMove` it can be dragged, and the pin stays in the middle. */
function MapView({ at, z, w, h, onMove }: { at: Place; z: number; w: number; h: number; onMove?: (p: Place) => void }) {
  const from = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null), cx = toX(at.lng, z), cy = toY(at.lat, z), n = 2 ** z, tiles: ReactNode[] = [];
  for (let x = Math.floor((cx - w / 2) / T); x <= Math.floor((cx + w / 2) / T); x++) for (let y = Math.max(0, Math.floor((cy - h / 2) / T)); y <= Math.min(n - 1, Math.floor((cy + h / 2) / T)); y++)
    tiles.push(<img key={`${z}/${x}/${y}`} src={`https://tile.openstreetmap.org/${z}/${((x % n) + n) % n}/${y}.png`} alt="" loading={onMove ? "eager" : "lazy"} referrerPolicy="origin" draggable={false} style={{ left: `calc(50% + ${Math.round(x * T - cx)}px)`, top: `calc(50% + ${Math.round(y * T - cy)}px)` }} onError={(e) => (e.currentTarget.style.visibility = "hidden")} />);
  return <div className={`map ${onMove ? "drag" : ""}`} style={{ height: h }} onPointerDown={(e) => { if (!onMove) return; from.current = { x: e.clientX, y: e.clientY, cx, cy }; e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={(e) => { const f = from.current; if (f && onMove) onMove({ lng: toLng(f.cx - (e.clientX - f.x), z), lat: toLat(f.cy - (e.clientY - f.y), z) }); }} onPointerUp={() => (from.current = null)} onPointerCancel={() => (from.current = null)}>
    {tiles}<span className="pin"><Icon n="map" s={42} w="fill" /></span><small>© OpenStreetMap</small></div>;
}
export function PlaceCard({ m }: { m: M }) {
  const p = m.file as unknown as Place, q = `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
  return <a className="card place" href={`https://www.google.com/maps/search/?api=1&query=${q}`} target="_blank" rel="noopener noreferrer" aria-label={m.body ? `Open ${m.body} in Maps` : "Open this place in Maps"}><MapView at={p} z={15} w={330} h={150} /><b>{m.body ? "" : "Location"}</b></a>;
}
export function PickPlace({ chat, onClose }: { chat: string; onClose: () => void }) {
  const [at, setAt] = useState<Place | null>(null), [z, setZ] = useState(16), [err, setErr] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(true), moved = useRef(false);
  const find = () => {
    setBusy(true); setErr(""); moved.current = false;
    const bad = (e?: GeolocationPositionError) => { setBusy(false); setErr(e?.code === 1 ? "Location is blocked. Allow it for this site in your browser settings, or move the map yourself." : "Your location was not found. Move the map yourself."); setAt((a) => a ?? { lat: 49.63, lng: 8.36 }); if (!at) setZ(5); };
    if (!navigator.geolocation) return bad();
    navigator.geolocation.getCurrentPosition((p) => { setBusy(false); setZ(16); setAt({ lat: p.coords.latitude, lng: p.coords.longitude, near: Math.round(p.coords.accuracy) }); }, bad, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 15_000 });
  };
  useEffect(find, []);
  return <Sheet title="Send a location" onClose={onClose}>
    {at ? <div className="mapbox"><MapView at={at} z={z} w={600} h={300} onMove={(p) => { moved.current = true; setAt(p); }} /><div className="zoom2"><IconBtn n="plus" label="Zoom in" onClick={() => setZ(Math.min(18, z + 1))} /><IconBtn n="minus" label="Zoom out" onClick={() => setZ(Math.max(3, z - 1))} /></div></div> : <p className="note">Finding where you are…</p>}
    {err && <p className="hint">{err}</p>}{at && !err && <p className="hint">{at.near ? `This is where you are, within about ${at.near} m. ` : ""}Drag the map to choose another place.</p>}
    <input className="field" placeholder="Name of the place (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={100} aria-label="Name of the place" />
    <div className="row"><button className="btn ghost" onClick={find} disabled={busy}>Where I am</button><button className="btn grow" disabled={!at || (!!err && !moved.current)} onClick={() => { sendCard(chat, "location", note.trim(), { lat: +at!.lat.toFixed(6), lng: +at!.lng.toFixed(6) }); onClose(); }}>Send location</button></div>
  </Sheet>;
}

// ------------------------------------------------------------- contacts
export function ContactCard({ m }: { m: M }) {
  const f = m.file as unknown as Contact, members = useStore((s) => s.members), u = f.user ? members[f.user] : undefined, name = u?.name ?? m.body;
  const vcf = () => save(`${name.replace(/[^\p{L}\p{N} ]/gu, "")}.vcf`, "text/vcard", ["BEGIN:VCARD", "VERSION:3.0", `FN:${name.replace(/[\\;,]/g, "\\$&")}`, ...(f.tel ?? []).map((t) => `TEL;TYPE=CELL:${t}`), "END:VCARD"].join("\r\n"));
  return <div className="card contact"><div className="chead"><Avatar id={f.user ?? name} name={name} src={u?.avatar} size={46} /><span className="ft"><b>{name}</b><small>{f.user ? (u ? `@${u.username}` : "Deleted account") : f.tel![0]}{(f.tel?.length ?? 0) > 1 ? ` and ${f.tel!.length - 1} more` : ""}</small></span></div>
    {f.user ? u && f.user !== get().me && <div className="cacts"><button onClick={() => guard(startDirect(f.user!))}>Message</button></div> : <div className="cacts">{f.tel!.slice(0, 2).map((t) => <a key={t} href={`tel:${t.replace(/[^0-9+*#]/g, "")}`}>{f.tel!.length > 1 ? t : "Call"}</a>)}<button onClick={vcf}>Save</button></div>}</div>;
}
export function PickContact({ chat, onClose }: { chat: string; onClose: () => void }) {
  const [own, setOwn] = useState(false), [name, setName] = useState(""), [tel, setTel] = useState(""), phone = (navigator as any).contacts?.select ? (navigator as any).contacts : null;
  const clean = (t: string) => t.replace(/[^0-9+*#() ./-]/g, "").trim().slice(0, 40);
  const book = async () => { try { const l = await phone.select(["name", "tel"], { multiple: true }); let n = 0; for (const c of l) { const t = [...new Set((c.tel ?? []).map(clean))].filter((x: any) => x.length > 1).slice(0, 6) as string[]; if (t.length) { sendCard(chat, "contact", (c.name?.[0] || t[0]).slice(0, 100), { tel: t }); n++; } } if (l.length && !n) return toast("That contact has no phone number."); if (n) onClose(); } catch { toast("Your contacts could not be opened."); } };
  if (own) return <Sheet title="Phone contact" onClose={onClose}><form className="stack" onSubmit={(e) => { e.preventDefault(); sendCard(chat, "contact", name.trim(), { tel: [clean(tel)] }); onClose(); }}><label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required autoFocus /></label><label>Phone number<input type="tel" value={tel} onChange={(e) => setTel(e.target.value)} maxLength={40} required /></label><button className="btn" disabled={!name.trim() || clean(tel).length < 3}>Send contact</button></form></Sheet>;
  return <Sheet title="Send a contact" onClose={onClose}>
    {phone && <button className="person strong" onClick={book}><i className="ai a3 rnd"><Icon n="book" w="fill" /></i><span><b>From this phone</b><small>Choose from your contacts</small></span></button>}
    <button className="person strong" onClick={() => setOwn(true)}><i className="ai a1 rnd"><Icon n="plus" w="bold" /></i><span><b>Type a number</b></span></button>
    <h3 className="cap">People on Hearth</h3><People skip={[get().me]} pick={(id) => { sendCard(chat, "contact", realName(id), { user: id }); onClose(); }} /></Sheet>;
}

// ---------------------------------------------------------------- polls
export function PollCard({ m }: { m: M }) {
  const f = m.file as unknown as Poll, v = votesOf(m), me = get().me, mine = v.find((x) => x.u === me)?.c ?? [], [who, setWho] = useState(false), [busy, setBusy] = useState(false), voters = (i: number) => v.filter((x) => x.c.includes(i));
  const pick = async (i: number) => { if (!sent(m) || busy) return; setBusy(true); await guard(vote(m, mine.includes(i) ? mine.filter((x) => x !== i) : f.multi ? [...mine, i] : [i])); setBusy(false); };
  return <div className="card poll"><b className="q">{m.body}</b><small>{f.multi ? "Choose one or more" : "Choose one"}</small>
    <ul>{f.opts.map((o, i) => { const l = voters(i); return <li key={i}><button onClick={() => pick(i)} aria-pressed={mine.includes(i)} disabled={!sent(m)}><i className={`tick ${f.multi ? "sq" : ""} ${mine.includes(i) ? "on" : ""}`}>{mine.includes(i) && <Icon n="check" s={14} w="bold" />}</i><span className="po"><span>{o}</span><i className="pbar"><i style={{ width: `${v.length ? (l.length / v.length) * 100 : 0}%` }} /></i></span><em>{l.length}</em></button></li>; })}</ul>
    <button className="cfoot" disabled={!v.length} onClick={() => setWho(true)}>{v.length ? `View votes (${v.length})` : "No votes yet"}</button>
    {who && <Sheet title="Votes" onClose={() => setWho(false)}>{f.opts.map((o, i) => <section key={i} className="vlist"><h3>{o}<small>{voters(i).length}</small></h3>{voters(i).map((x) => <div key={x.u} className="person"><Avatar id={x.u} name={realName(x.u)} src={get().members[x.u]?.avatar} size={36} /><span><b>{nameOf(x.u)}</b></span></div>)}</section>)}</Sheet>}</div>;
}
export function NewPoll({ chat, onClose }: { chat: string; onClose: () => void }) {
  const [q, setQ] = useState(""), [o, setO] = useState(["", ""]), [multi, setMulti] = useState(false), good = [...new Set(o.map((x) => x.trim()).filter(Boolean))];
  const put = (i: number, t: string) => { const n = o.slice(); n[i] = t; if (i === n.length - 1 && t && n.length < 12) n.push(""); setO(n); };
  return <Sheet title="New poll" onClose={onClose}><form className="stack" onSubmit={(e) => { e.preventDefault(); sendCard(chat, "poll", q.trim(), { opts: good, multi }); onClose(); }}>
    <label>Question<input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="What do you want to ask?" required autoFocus /></label>
    <fieldset className="opts2"><legend>Answers</legend>{o.map((x, i) => <input key={i} className="field" value={x} onChange={(e) => put(i, e.target.value)} maxLength={100} placeholder={i < 2 ? `Answer ${i + 1}` : "Add another answer"} aria-label={`Answer ${i + 1}`} />)}</fieldset>
    <label className="check"><span>Allow more than one answer</span><input type="checkbox" className="sw" checked={multi} onChange={(e) => setMulti(e.target.checked)} /></label><button className="btn" disabled={!q.trim() || good.length < 2}>Send poll</button></form></Sheet>;
}

// --------------------------------------------------------------- events
const ANSWERS = ["Going", "Maybe", "Can't"];
export function EventCard({ m }: { m: M }) {
  const f = m.file as unknown as Event_, v = votesOf(m), me = get().me, mine = v.find((x) => x.u === me)?.c[0], d = new Date(f.start), [who, setWho] = useState(false), by = (i: number) => v.filter((x) => x.c[0] === i), past = f.start < Date.now() - 6 * 36e5;
  const ics = () => { const t = (n: number) => new Date(n).toISOString().replace(/[-:]|\.\d{3}/g, ""), e = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n"); save("event.ics", "text/calendar", ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hearth//EN", "BEGIN:VEVENT", `UID:${m.cid}@hearth`, `DTSTAMP:${t(m.at)}`, `DTSTART:${t(f.start)}`, `DTEND:${t(f.start + 36e5)}`, `SUMMARY:${e(m.body)}`, ...(f.place ? [`LOCATION:${e(f.place)}`] : []), ...(f.note ? [`DESCRIPTION:${e(f.note)}`] : []), "END:VEVENT", "END:VCALENDAR"].join("\r\n")); };
  return <div className="card event"><div className="chead"><span className="date"><small>{d.toLocaleDateString([], { month: "short" })}</small><b>{d.getDate()}</b></span><span className="ft"><b>{m.body}</b><small>{d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}, {hhmm(f.start)}</small>{f.place && <small>{f.place}</small>}</span></div>
    {f.note && <p>{f.note}</p>}{past ? <small>This event is over</small> : <div className="ans" role="group" aria-label="Are you coming?">{ANSWERS.map((a, i) => <button key={a} aria-pressed={mine === i} disabled={!sent(m)} onClick={() => sent(m) && guard(vote(m, mine === i ? [] : [i]))}>{a}</button>)}</div>}
    <div className="cacts"><button disabled={!v.length} onClick={() => setWho(true)}>{by(0).length ? `${by(0).length} going` : v.length ? "View answers" : "No answers yet"}</button><button onClick={ics}>Add to calendar</button></div>
    {who && <Sheet title="Answers" onClose={() => setWho(false)}>{ANSWERS.map((a, i) => by(i).length > 0 && <section key={a} className="vlist"><h3>{a}<small>{by(i).length}</small></h3>{by(i).map((x) => <div key={x.u} className="person"><Avatar id={x.u} name={realName(x.u)} src={get().members[x.u]?.avatar} size={36} /><span><b>{nameOf(x.u)}</b></span></div>)}</section>)}</Sheet>}</div>;
}
export function NewEvent({ chat, onClose }: { chat: string; onClose: () => void }) {
  const local = (t: number) => { const d = new Date(t); return new Date(t - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
  const [name, setName] = useState(""), [at, setAt] = useState(() => local(Math.ceil((Date.now() + 36e5) / 36e5) * 36e5)), [place, setPlace] = useState(""), [note, setNote] = useState("");
  const go = (e: FormEvent) => { e.preventDefault(); sendCard(chat, "event", name.trim(), { start: new Date(at).getTime(), ...(place.trim() ? { place: place.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}) }); onClose(); };
  return <Sheet title="New event" onClose={onClose}><form className="stack" onSubmit={go}><label>What is it?<input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Dinner at home" required autoFocus /></label><label>Date and time<input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} required /></label><label>Place<input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={200} placeholder="Optional" /></label><label>Note<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Optional" /></label><button className="btn" disabled={!name.trim() || !at || Number.isNaN(new Date(at).getTime())}>Send event</button></form></Sheet>;
}

// ---------------------------------------------------------------- calls
export function CallCard({ m, group }: { m: Msg; group: boolean }) {
  const f = m.file as unknown as CallInfo, busy = useStore((s) => !!s.call), [what, how] = callText(m), missed = f.state === "missed" && m.sender !== get().me, join = f.state === "live" && group && !busy;
  return <button className={`card callc ${missed ? "miss" : ""}`} disabled={busy} onClick={() => startCall(m.chat, f.video)} aria-label={`${what}${how ? `, ${how}` : ""}. ${join ? "Join" : "Call back"}`}><i><Icon n={f.video ? "video" : missed ? "phoneoff" : "phone"} w="fill" /></i><span className="ft"><b>{what}</b><small>{how || "Tap to call back"}</small></span>{join && <em>Join</em>}</button>;
}
