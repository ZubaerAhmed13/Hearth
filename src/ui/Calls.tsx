// Every call, newest first, and a quick way to ring someone.
import { useEffect, useMemo, useState } from "react";
import { type CallInfo, type Msg, callPerson, get, guard, openChat, other, photo, startCall, title, useStore } from "../lib/store";
import { rpc } from "../lib/api";
import { clock } from "../lib/files";
import { Avatar, Icon, IconBtn, Sheet, when } from "./bits";

const info = (m: Msg) => m.file as unknown as CallInfo;
export const missed = (m: Msg, me: string) => { const f = info(m); return m.sender !== me && !f.in.includes(me) && !f.no.includes(me) && ["missed", "ended"].includes(f.state); };
const SEEN = () => `calls:${get().me}`, seenId = () => { try { return Number(localStorage.getItem(SEEN())) || 0; } catch { return 0; } };

/** The calls of all chats. Kept up to date by the messages that arrive. */
export function useCalls(on: boolean) {
  const meets = useStore((s) => s.meets), chats = useStore((s) => s.chats), me = useStore((s) => s.me), [list, setList] = useState<Msg[] | null>(null), [end, setEnd] = useState(false), [seen, setSeen] = useState(seenId);
  const last = useMemo(() => Object.values(chats).map((c) => c.last).filter((m): m is Msg => m?.kind === "call").map((m) => `${m.id}.${m.rev}`).sort().join(), [chats]);
  useEffect(() => { if (!meets) return; let ok = true; rpc<Msg[]>("list_calls").then((l) => { if (!ok) return; setList((o) => [...l, ...(o ?? []).filter((m) => l.length >= 40 && m.id < l[l.length - 1].id)]); setEnd(l.length < 40); }).catch(() => {}); return () => { ok = false; }; }, [last, meets, Object.keys(chats).length]);
  const more = async () => { const l = list?.length ? await guard(rpc<Msg[]>("list_calls", { p_before: list[list.length - 1].id })) : null; if (l) { setList([...list!, ...l]); setEnd(l.length < 40); } };
  const top = list?.[0]?.id ?? 0; useEffect(() => { if (on && top > seen) { try { localStorage.setItem(SEEN(), String(top)); } catch { /* private mode */ } setSeen(top); } }, [on, top]);
  return { list, end, more, missed: on ? 0 : (list ?? []).filter((m) => m.id > seen && missed(m, me) && chats[m.chat] && !chats[m.chat].locked).length };
}

export function CallsPage({ list, end, more }: { list: Msg[] | null; end: boolean; more: () => void }) {
  const chats = useStore((s) => s.chats), me = useStore((s) => s.me), busy = useStore((s) => !!s.call), [only, setOnly] = useState(false), [pick, setPick] = useState(false);
  // Several calls in a row with the same people take one line.
  const rows = useMemo(() => { const out: { m: Msg; n: number }[] = []; for (const m of list ?? []) { const c = chats[m.chat]; if (!c || c.locked || (only && !missed(m, me))) continue; const o = out[out.length - 1]; if (o && o.m.chat === m.chat && missed(o.m, me) === missed(m, me) && (o.m.sender === me) === (m.sender === me) && new Date(o.m.at).toDateString() === new Date(m.at).toDateString() && info(o.m).state !== "live") o.n++; else out.push({ m, n: 1 }); } return out; }, [list, chats, only, me]);
  return <main className="page" aria-label="Calls"><div className="page-in"><header className="ph split"><h1>Calls</h1><button className="btn sun" onClick={() => setPick(true)}><Icon n="phone" w="fill" s={20} />New call</button></header>
    <div className="chips" role="group" aria-label="Show"><button className={`chip ${only ? "" : "on"}`} aria-pressed={!only} onClick={() => setOnly(false)}>All</button><button className={`chip ${only ? "on" : ""}`} aria-pressed={only} onClick={() => setOnly(true)}>Missed</button></div>
    {!list ? <p className="note">Loading…</p> : !rows.length ? <div className="none1"><Icon n={only ? "callmiss" : "phone"} s={44} /><h2>{only ? "No missed calls" : "No calls yet"}</h2><p>{only ? "You picked up every time." : "Ring someone by voice or video. Calls from your chats show up here too."}</p></div> : <ul className="clog">{rows.map(({ m, n }) => {
      const c = chats[m.chat], f = info(m), own = m.sender === me, miss = missed(m, me), live = f.state === "live" || f.state === "ringing", name = title(c), what = live ? "Going on now" : miss ? "Missed" : own ? (f.state === "ended" ? "Outgoing" : f.state === "declined" ? "Declined" : "No answer") : f.no.includes(me) ? "You declined" : "Incoming";
      return <li key={m.id} className={miss ? "miss" : ""}><button className="cmain" onClick={() => openChat(m.chat)} aria-label={`${name}, ${what}, ${when(m.at)}. Open chat`}><Avatar id={c.kind === "group" ? c.id : other(c)?.id ?? c.id} name={name} src={photo(c)} size={48} group={c.kind === "group"} /><span><b>{name}{n > 1 ? ` (${n})` : ""}</b><small><Icon n={miss ? "callmiss" : own ? "callout" : "callin"} s={17} w="bold" />{what}{f.dur ? `, ${clock(f.dur)}` : ""}<i>{when(m.at)}</i></small></span></button>
        {live && c.kind === "group" && !busy ? <button className="btn small sun" onClick={() => openChat(m.chat)}>Open</button> : <><IconBtn n="phone" label={`Voice call to ${name}`} disabled={busy || c.shut} onClick={() => startCall(c.id, false)} /><IconBtn n="video" label={`Video call to ${name}`} disabled={busy || c.shut} onClick={() => startCall(c.id, true)} /></>}</li>; })}</ul>}
    {list && !end && !only && <button className="btn ghost" onClick={more}>Show older calls</button>}
    {pick && <NewCall onClose={() => setPick(false)} />}
  </div></main>;
}

function NewCall({ onClose }: { onClose: () => void }) {
  const members = useStore((s) => s.members), chats = useStore((s) => s.chats), me = useStore((s) => s.me), [q, setQ] = useState(""), fits = (t: string) => t.toLowerCase().includes(q.toLowerCase());
  const groups = Object.values(chats).filter((c) => c.kind === "group" && !c.shut && !c.locked && c.members.length > 1 && fits(title(c))), people = Object.values(members).filter((m) => m.id !== me && !m.disabled && !m.out && fits(m.name + m.username)).sort((a, b) => a.name.localeCompare(b.name));
  const Row = ({ id, name, src, sub, group, go }: { id: string; name: string; src: string | null; sub: string; group?: boolean; go: (v: boolean) => void }) => <li className="person"><Avatar id={id} name={name} src={src} size={44} group={group} /><span><b>{name}</b><small>{sub}</small></span><IconBtn n="phone" w="fill" label={`Voice call to ${name}`} onClick={() => { onClose(); go(false); }} /><IconBtn n="video" w="fill" label={`Video call to ${name}`} onClick={() => { onClose(); go(true); }} /></li>;
  return <Sheet title="New call" onClose={onClose}><input className="field" placeholder="Search people and groups" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people and groups" />{!people.length && !groups.length && <p className="note">{q ? "Nobody found." : "Nobody else is here yet."}</p>}
    <ul className="plain nowrap1">{people.map((m) => <Row key={m.id} id={m.id} name={m.name} src={m.avatar} sub={`@${m.username}`} go={(v) => void guard(callPerson(m.id, v))} />)}{groups.map((c) => <Row key={c.id} id={c.id} name={title(c)} src={photo(c)} group sub={`${c.members.length} people`} go={(v) => startCall(c.id, v)} />)}</ul></Sheet>;
}
