import { type ReactNode, useEffect, useRef, useState } from "react";
import { enablePush, get, guard, signOut, toast, useStore } from "../lib/store";
import { filesApi, rpc, words, type ApiError } from "../lib/api";
import { LINK_MAX, type Upload, fileUrl, size, upload } from "../lib/files";
import { Avatar, Confirm, Icon, IconBtn, Sheet, copy, until, when } from "./bits";
import { Profile } from "./Info";

type Stored = { id: string; name: string; size: number; mime: string; created: number; expires: number | null; downloads: number; by: string; mine: boolean };
type Usage = Record<"chat" | "link" | "writes" | "reads" | "meet", { used: number; cap: number }> & { links: Stored[]; big: Stored[] };
const useUsage = () => { const [u, setU] = useState<Usage | null>(null), [err, setErr] = useState(""); const load = () => filesApi<Usage>("storage").then((x) => { setU(x); setErr(""); }).catch((e) => setErr(words(e))); useEffect(() => { load(); }, []); return { u, err, load }; };
const Meter = ({ label, m, bytes }: { label: string; m: { used: number; cap: number }; bytes?: boolean }) => <div className="meter"><div><b>{label}</b><span>{bytes ? `${size(m.used)} of ${size(m.cap)}` : `${m.used.toLocaleString()} of ${m.cap.toLocaleString()}`}</span></div><meter min={0} max={m.cap} high={m.cap * 0.85} value={m.used} aria-label={label} /></div>;
async function shareText(text: string, url: string) {
  if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ text, url }); return; } catch (e: any) { if (e.name === "AbortError") return; } }
  toast((await copy(url)) ? "Link copied" : "Copying is not allowed here. Select the link and copy it.");
}

export function ShareFiles({ onClose }: { onClose: () => void }) {
  const { u, err, load } = useUsage(), [days, setDays] = useState(3), [up, setUp] = useState<{ name: string; size: number; p: number; rate: number } | null>(null), [bad, setBad] = useState(""), [done, setDone] = useState<string | null>(null), [ask, setAsk] = useState<Stored | null>(null);
  const job = useRef<Upload | null>(null), last = useRef<File | null>(null), inp = useRef<HTMLInputElement>(null);
  const free = u ? u.link.cap - u.link.used : 0;
  const go = async (f?: File | null) => {
    if (!f) return; last.current = f; setBad(""); setDone(null);
    if (f.size > LINK_MAX) return setBad("This file is too big. The limit is 3 GB.");
    const t0 = Date.now(); let p0 = -1;
    setUp({ name: f.name, size: f.size, p: 0, rate: 0 });
    job.current = upload(f, f.name, "link", (p) => { if (p0 < 0) p0 = p; const s = (Date.now() - t0) / 1000; setUp({ name: f.name, size: f.size, p, rate: s > 2 ? ((p - p0) * f.size) / s : 0 }); }, days);
    try { const r = await job.current.promise; setDone(`${location.origin}/s/${r.id}`); } catch (e) { if ((e as ApiError).code !== "cancelled") setBad(words(e)); }
    job.current = null; setUp(null); load();
  };
  useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (job.current) e.preventDefault(); }; addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f); }, []);
  const left = up?.rate ? ((1 - up.p) * up.size) / up.rate : 0;
  return (
    <Sheet title="Share a file with a link" wide onClose={() => (job.current ? toast("Wait for the upload to finish, or cancel it first.") : onClose())}>
      {up ? <div className="upbox"><b>{up.name}</b><progress value={up.p} max={1} aria-label="Upload progress" /><span>{Math.round(up.p * 100)}% of {size(up.size)}{left ? `, about ${left < 90 ? `${Math.ceil(left / 5) * 5} seconds` : `${Math.ceil(left / 60)} minutes`} left` : ""}</span><p className="hint">Keep this page open. If the connection drops, the upload continues when it is back.</p><button className="btn ghost" onClick={() => job.current?.cancel()}>Cancel upload</button></div>
        : <>
          {done && <div className="done"><b>Your link is ready</b><input className="field" readOnly value={done} onFocus={(e) => e.target.select()} aria-label="Link to your file" /><button className="btn" onClick={() => shareText("A file for you", done)}><Icon n="share" />Share link</button></div>}
          <p className="sub">Anyone with the link can download the file, even without Hearth. One file can be up to 3 GB.</p>
          <fieldset className="seg"><legend>Delete the file after</legend>{[1, 3, 7].map((d) => <label key={d}><input type="radio" name="days" checked={days === d} onChange={() => setDays(d)} /><span>{d === 1 ? "1 day" : `${d} days`}</span></label>)}</fieldset>
          <button className="btn" onClick={() => inp.current!.click()} disabled={!!u && free < 1}><Icon n="share" />Choose a file</button><input ref={inp} type="file" hidden onChange={(e) => { go(e.target.files?.[0]); e.target.value = ""; }} />
          {bad && <p className="err" role="alert">{bad} {last.current && last.current.size <= LINK_MAX && <button className="lnk" onClick={() => go(last.current)}>Try again</button>}</p>}</>}
      {err && <p className="err" role="alert">{err}</p>}
      {u && <><Meter label="Space for shared files" m={u.link} bytes />{u.links.length > 0 && <h3 className="cap">Shared files</h3>}<ul className="plain">{u.links.map((f) => <li key={f.id} className="frow"><span className="ft"><b>{f.name}</b><small>{size(f.size)} · {until(f.expires!)} · {f.downloads} {f.downloads === 1 ? "download" : "downloads"}{f.mine ? "" : ` · ${f.by}`}</small></span><IconBtn n="share" label={`Share link for ${f.name}`} onClick={() => shareText(f.name, `${location.origin}/s/${f.id}`)} /><IconBtn n="trash" label={`Delete ${f.name}`} onClick={() => setAsk(f)} /></li>)}</ul></>}
      {ask && <Confirm title="Delete this file?" text={`The link to ${ask.name} stops working right away.`} yes="Delete" onYes={() => guard(filesApi(`files/${ask.id}`, { method: "DELETE" }).then(load))} onClose={() => setAsk(null)} />}
    </Sheet>
  );
}

export async function newMeeting(title: string) { const r = await filesApi<{ id: string }>("meet", { method: "POST", body: { title } }); return { id: r.id, url: `${location.origin}/m/${r.id}` }; }
export function Meetings({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<{ id: string; title: string; expires: number }[] | null>(null), [title, setTitle] = useState(""), [made, setMade] = useState<{ url: string } | null>(null), [busy, setBusy] = useState(false), [ask, setAsk] = useState<{ id: string; title: string } | null>(null);
  const load = () => guard(filesApi("meet")).then((x) => x && setList(x)); useEffect(() => { load(); }, []);
  const make = async () => { setBusy(true); const m = await guard(newMeeting(title)); setBusy(false); if (m) { setMade(m); setTitle(""); load(); } };
  return <Sheet title="Meetings" onClose={onClose}>
    {made && <div className="done"><b>Your meeting is ready</b><input className="field" readOnly value={made.url} onFocus={(e) => e.target.select()} aria-label="Meeting link" /><div className="row"><a className="btn" href={made.url} target="_blank" rel="noopener"><Icon n="video" />Join</a><button className="btn ghost" onClick={() => shareText("Join my meeting", made.url)}><Icon n="share" />Share link</button></div></div>}
    <p className="sub">Up to 15 people. Anyone with the link can join without an account, after you let them in. They can't see your chats.</p>
    <form className="row" onSubmit={(e) => { e.preventDefault(); make(); }}><input className="field" placeholder="Name (optional)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} aria-label="Meeting name" /><button className="btn small" disabled={busy}>New meeting</button></form>
    {!!list?.length && <><h3 className="cap">Your meeting links</h3><ul className="plain">{list.map((m) => <li key={m.id} className="frow"><span className="ft"><b>{m.title}</b><small>{until(m.expires)}</small></span><a className="btn small ghost" href={`/m/${m.id}`} target="_blank" rel="noopener">Join</a><IconBtn n="share" label={`Share ${m.title}`} onClick={() => shareText(m.title, `${location.origin}/m/${m.id}`)} /><IconBtn n="trash" label={`Delete ${m.title}`} onClick={() => setAsk(m)} /></li>)}</ul></>}
    {ask && <Confirm title="Delete this meeting?" text="The link stops working, and anyone in the meeting has to leave." yes="Delete" onYes={() => guard(filesApi(`meet/${ask.id}`, { method: "DELETE" }).then(load))} onClose={() => setAsk(null)} />}
  </Sheet>;
}

export function SharePage({ id }: { id: string }) {
  const [f, setF] = useState<any>(null), [bad, setBad] = useState("");
  useEffect(() => { filesApi(`share/${id}`, {}, false).then((x) => { setF(x); document.title = x.name; }).catch((e) => setBad((e as ApiError).code === "not_found" ? "It has expired or was deleted. Ask for a new link." : words(e))); }, [id]);
  return <main className="door"><div className="door-in"><img src="/icon.svg" alt="" width={56} height={56} className="mark" />{bad ? <><h1>This file isn't here</h1><p className="sub">{bad}</p></> : f ? <><p className="sub">{f.from} shared a file with you</p><h1 className="fname">{f.name}</h1><p className="sub">{size(f.size)} · {until(f.expires)}</p><a className="btn" href={fileUrl({ id }, true)} download={f.name}><Icon n="get" />Download</a><p className="hint">Only open files from people you know.</p></> : <p className="sub">Looking for the file…</p>}</div></main>;
}

export const theme = { get: () => { try { return localStorage.getItem("theme") || "auto"; } catch { return "auto"; } }, set: (t: string) => { try { localStorage.setItem("theme", t); } catch { /* private mode */ } theme.apply(); }, apply: () => { const t = theme.get(); if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; } };

const ios = /iPhone|iPad/.test(navigator.userAgent), installed = matchMedia("(display-mode: standalone)").matches;
function Notify() {
  const [st, setSt] = useState<string>("Notification" in window ? Notification.permission : "none"), [on, setOn] = useState(false);
  useEffect(() => { navigator.serviceWorker?.getRegistration().then((r) => r?.pushManager?.getSubscription()).then((s) => setOn(!!s)); }, []);
  if (st === "none") return <p className="hint">{ios && !installed ? "On iPhone, first add Hearth to your Home Screen: open it in Safari, tap Share, then Add to Home Screen. Notifications can be turned on from there." : "This browser doesn't support notifications."}</p>;
  if (st === "denied") return <p className="hint">Notifications are blocked. Allow them for this site in your browser settings.</p>;
  return on ? <p className="hint">Notifications are on for this device.</p> : <button className="btn ghost" onClick={() => enablePush().then((ok) => { setOn(ok); setSt(Notification.permission); toast(ok ? "Notifications are on" : "Notifications were not turned on"); }).catch(() => toast("Notifications could not be turned on. Try again."))}><Icon n="bell" />Turn on notifications</button>;
}

function Storage() {
  const { u, err, load } = useUsage(), [ask, setAsk] = useState<Stored | null>(null);
  if (err) return <p className="err">{err}</p>; if (!u) return <p className="note">Loading…</p>;
  return <><p className="sub">Hearth stops before Cloudflare's free limits are reached. Delete files here to free up space.</p><Meter label="Photos, videos and voice messages" m={u.chat} bytes /><Meter label="Files shared by link" m={u.link} bytes /><Meter label="Meetings this month" m={u.meet} bytes /><Meter label="Uploads this month" m={u.writes} /><Meter label="Downloads this month" m={u.reads} />
    <h3 className="cap">Largest files in chats</h3>{!u.big.length && <p className="note">Nothing here yet.</p>}<ul className="plain">{u.big.map((f) => <li key={f.id} className="frow">{/^image\//.test(f.mime) ? <img src={fileUrl(f)} alt="" loading="lazy" /> : <span className="fi"><Icon n="file" /></span>}<span className="ft"><b>{f.name}</b><small>{size(f.size)} · {f.by} · {when(f.created)}</small></span><IconBtn n="trash" label={`Delete ${f.name}`} onClick={() => setAsk(f)} /></li>)}</ul>
    {ask && <Confirm title="Delete this file?" text="It disappears from every chat it was sent to, for everyone." yes="Delete" onYes={() => guard(filesApi(`files/${ask.id}`, { method: "DELETE" }).then(load))} onClose={() => setAsk(null)} />}</>;
}

function Members() {
  const members = useStore((s) => s.members), me = get().me, [inv, setInv] = useState<any[]>([]), [link, setLink] = useState<{ t: string; url: string } | null>(null), [ask, setAsk] = useState<string | null>(null), [note, setNote] = useState(""), [uses, setUses] = useState(1);
  const load = () => guard(rpc<any[]>("list_invites")).then((x) => x && setInv(x)); useEffect(() => { load(); }, []);
  const make = async () => { const c = await guard(rpc<string>("create_invite", { p_uses: uses, p_days: 7, p_note: note })); if (c) { setLink({ t: "Join me on Hearth, our private chat", url: `${location.origin}/join#${c}` }); setNote(""); load(); } };
  const reset = async (id: string) => { const c = await guard(rpc<string>("create_reset", { p_user: id })); if (c) setLink({ t: "Use this link to choose a new password", url: `${location.origin}/join#${c}` }); };
  return <>
    {link && <div className="done"><b>Send this link</b><p className="hint">Send it only to the right person. Anyone who has it can use it.</p><input className="field" readOnly value={link.url} onFocus={(e) => e.target.select()} aria-label="Link" /><button className="btn" onClick={() => shareText(link.t, link.url)}><Icon n="share" />Share link</button></div>}
    <h3 className="cap">Invite someone</h3><form className="row" onSubmit={(e) => { e.preventDefault(); make(); }}><input className="field" placeholder="Who is it for? (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={40} aria-label="Who is it for" /><select className="field slim" value={uses} onChange={(e) => setUses(+e.target.value)} aria-label="How many people can use it"><option value={1}>1 person</option><option value={5}>5 people</option><option value={20}>20 people</option></select><button className="btn small">Create link</button></form>
    {inv.length > 0 && <><h3 className="cap">Open invites</h3><ul className="plain">{inv.map((i) => <li key={i.id} className="frow"><span className="ft"><b>{i.note || "Invite link"}</b><small>{i.uses} of {i.max} used · {until(i.expires)}</small></span><button className="btn small ghost red" onClick={() => guard(rpc("revoke_invite", { p_id: i.id })).then(load)}>Cancel invite</button></li>)}</ul></>}
    <h3 className="cap">People</h3><ul className="plain">{Object.values(members).sort((a, b) => a.name.localeCompare(b.name)).map((m) => <li key={m.id} className="person"><Avatar id={m.id} name={m.name} src={m.avatar} size={40} /><span><b>{m.name}</b><small>@{m.username}{m.owner ? " · manages Hearth" : m.disabled ? " · no access" : ""}</small></span>{m.id !== me && <div className="opts in">{!m.disabled && <button className="btn small ghost" onClick={() => reset(m.id)}>Reset password</button>}<button className={`btn small ghost ${m.disabled ? "" : "red"}`} onClick={() => (m.disabled ? guard(rpc("set_disabled", { p_user: m.id, p_on: false })) : setAsk(m.id))}>{m.disabled ? "Give access" : "Remove access"}</button></div>}</li>)}</ul>
    {ask && <Confirm title={`Remove access for ${members[ask].name}?`} text="They are signed out everywhere and can't come back until you allow it. Their messages stay." yes="Remove access" onYes={() => guard(rpc("set_disabled", { p_user: ask, p_on: true }))} onClose={() => setAsk(null)} />}
  </>;
}

export function Settings({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.members[s.me]), [tab, setTab] = useState(""), [t, setT] = useState(theme.get()), [out, setOut] = useState(false);
  const Go = ({ k, n, title, sub }: { k: string; n: string; title: string; sub: string }) => <button className="person" onClick={() => setTab(k)}><span className="fi"><Icon n={n} /></span><span><b>{title}</b><small>{sub}</small></span></button>;
  const pages: Record<string, [string, ReactNode]> = { profile: ["Your profile", <Profile onDone={() => setTab("")} />], storage: ["Storage", <Storage />], people: ["People and invites", <Members />] };
  if (pages[tab]) return <Sheet key={tab} title={pages[tab][0]} wide={tab === "people"} onClose={() => setTab("")}>{pages[tab][1]}</Sheet>;
  return <Sheet key="top" title="Settings" onClose={onClose}>
    <button className="person strong" onClick={() => setTab("profile")}><Avatar id={me.id} name={me.name} src={me.avatar} size={56} /><span><b>{me.name}</b><small>@{me.username}</small></span></button>
    {me.owner && <Go k="people" n="people" title="People and invites" sub="Invite, reset passwords, remove access" />}
    <Go k="storage" n="box" title="Storage" sub="Free space and large files" />
    <fieldset className="seg"><legend>Appearance</legend>{[["auto", "Automatic"], ["light", "Light"], ["dark", "Dark"]].map(([k, l]) => <label key={k}><input type="radio" name="theme" checked={t === k} onChange={() => { theme.set(k); setT(k); }} /><span>{l}</span></label>)}</fieldset>
    <Notify />
    <p className="hint">To sign in on a computer or TV, open Hearth there, choose “Sign in with your phone”, and scan the code with this phone's camera.</p>
    <button className="btn ghost red" onClick={() => setOut(true)}><Icon n="out" />Sign out</button>
    {out && <Confirm title="Sign out?" text="Messages that are still waiting to be sent on this device will be lost." yes="Sign out" onYes={() => { onClose(); signOut(); }} onClose={() => setOut(false)} />}
  </Sheet>;
}
