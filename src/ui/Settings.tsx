import { type ReactNode, useEffect, useRef, useState } from "react";
import { deleteAccount, enablePush, get, guard, signOut, toast, useStore } from "../lib/store";
import { filesApi, rpc, words, type ApiError } from "../lib/api";
import { LINK_MAX, type Upload, fileUrl, size, upload } from "../lib/files";
import { Avatar, Confirm, Icon, IconBtn, Sheet, copy, tint, until, when } from "./bits";
import { Profile } from "./Info";

type Stored = { id: string; name: string; size: number; mime: string; created: number; expires: number | null; downloads: number; by: string; mine: boolean };
type Usage = Record<"chat" | "link" | "writes" | "reads" | "meet", { used: number; cap: number }> & { links: Stored[]; big: Stored[] };
const useUsage = () => { const [u, setU] = useState<Usage | null>(null), [err, setErr] = useState(""); const load = () => filesApi<Usage>("storage").then((x) => { setU(x); setErr(""); }).catch((e) => setErr(words(e))); useEffect(() => { load(); }, []); return { u, err, load }; };
const Meter = ({ label, m, bytes }: { label: string; m: { used: number; cap: number }; bytes?: boolean }) => <div className="meter"><div><b>{label}</b><span>{bytes ? `${size(m.used)} of ${size(m.cap)}` : `${m.used.toLocaleString()} of ${m.cap.toLocaleString()}`}</span></div><meter min={0} max={m.cap} high={m.cap * 0.85} value={m.used} aria-label={label} /></div>;
/** A full page behind one of the tabs. */
const Page = ({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) => <main className="page" aria-label={title}><div className="page-in"><header className="ph"><h1>{title}</h1>{sub && <p>{sub}</p>}</header>{children}</div></main>;
const fileKind = (m: string, n: string) => (/^image\//.test(m) ? ["image", "a1"] : /^video\//.test(m) || /\.(mkv|avi|mov|mp4)$/i.test(n) ? ["video", "a2"] : /^audio\//.test(m) ? ["mic", "a4"] : ["file", "a3"]);
const FileIcon = ({ f }: { f: { mime: string; name: string } }) => { const [n, c] = fileKind(f.mime, f.name); return <i className={`ai ${c}`}><Icon n={n} w="fill" /></i>; };

async function shareText(text: string, url: string) {
  if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ text, url }); return; } catch (e: any) { if (e.name === "AbortError") return; } }
  toast((await copy(url)) ? "Link copied" : "Copying is not allowed here. Select the link and copy it.");
}

export function FilesPage() {
  const { u, err, load } = useUsage(), [days, setDays] = useState(3), [up, setUp] = useState<{ name: string; size: number; p: number; rate: number } | null>(null), [bad, setBad] = useState(""), [done, setDone] = useState<string | null>(null), [ask, setAsk] = useState<Stored | null>(null), [over, setOver] = useState(false);
  const job = useRef<Upload | null>(null), last = useRef<File | null>(null), inp = useRef<HTMLInputElement>(null);
  const go = async (f?: File | null) => {
    if (!f || job.current) return; last.current = f; setBad(""); setDone(null);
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
    <Page title="Files" sub="Send anything up to 3 GB with a link. No account needed to download.">
      <section className={`drop ${over ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); go(e.dataTransfer.files[0]); }}>
        {up ? <div className="upbox"><b>{up.name}</b><progress value={up.p} max={1} aria-label="Upload progress" /><span>{Math.round(up.p * 100)}% of {size(up.size)}{left ? `, about ${left < 90 ? `${Math.ceil(left / 5) * 5} seconds` : `${Math.ceil(left / 60)} minutes`} left` : ""}</span><p>Keep Hearth open. If the connection drops, the upload continues when it is back.</p><button className="btn plain" onClick={() => job.current?.cancel()}>Cancel upload</button></div>
          : <>{done ? <div className="upbox"><b>Your link is ready</b><input className="field" readOnly value={done} onFocus={(e) => e.target.select()} aria-label="Link to your file" /><button className="btn dark" onClick={() => shareText("A file for you", done)}><Icon n="share" />Share link</button><button className="btn plain" onClick={() => setDone(null)}>Send another file</button></div>
            : <><button className="btn dark big" onClick={() => inp.current!.click()}><Icon n="plus" w="bold" />Choose a file</button><fieldset className="seg"><legend>Delete it after</legend>{[1, 3, 7].map((d) => <label key={d}><input type="radio" name="days" checked={days === d} onChange={() => setDays(d)} /><span>{d === 1 ? "1 day" : `${d} days`}</span></label>)}</fieldset></>}</>}
        <input ref={inp} type="file" hidden onChange={(e) => { go(e.target.files?.[0]); e.target.value = ""; }} />
        {bad && <p className="err" role="alert">{bad} {last.current && last.current.size <= LINK_MAX && <button className="lnk" onClick={() => go(last.current)}>Try again</button>}</p>}
      </section>
      {err && <p className="err" role="alert">{err}</p>}
      {u && <><Meter label="Space used" m={u.link} bytes />
        {u.links.length > 0 ? <section className="group"><h2>Shared files</h2><ul>{u.links.map((f) => <li key={f.id} className="rowi"><FileIcon f={f} /><span className="ft"><b>{f.name}</b><small>{size(f.size)}, {until(f.expires!)}{f.downloads ? (f.downloads === 1 ? ", 1 download" : `, ${f.downloads} downloads`) : ""}{f.mine ? "" : `, from ${f.by}`}</small></span><IconBtn n="share" label={`Share link for ${f.name}`} onClick={() => shareText(f.name, `${location.origin}/s/${f.id}`)} /><IconBtn n="trash" label={`Delete ${f.name}`} onClick={() => setAsk(f)} /></li>)}</ul></section> : !up && !done && <p className="note">Files you share show up here until they are deleted.</p>}</>}
      {ask && <Confirm title="Delete this file?" text={`The link to ${ask.name} stops working right away.`} yes="Delete" onYes={() => guard(filesApi(`files/${ask.id}`, { method: "DELETE" }).then(load))} onClose={() => setAsk(null)} />}
    </Page>
  );
}

export async function newMeeting(title: string) { const r = await filesApi<{ id: string }>("meet", { method: "POST", body: { title } }); return { id: r.id, url: `${location.origin}/m/${r.id}` }; }
export function MeetingsPage() {
  const [list, setList] = useState<{ id: string; title: string; expires: number }[] | null>(null), [title, setTitle] = useState(""), [made, setMade] = useState<{ url: string } | null>(null), [busy, setBusy] = useState(false), [ask, setAsk] = useState<{ id: string; title: string } | null>(null);
  const load = () => guard(filesApi("meet")).then((x) => x && setList(x)); useEffect(() => { load(); }, []);
  const make = async () => { setBusy(true); const m = await guard(newMeeting(title)); setBusy(false); if (m) { setMade(m); setTitle(""); load(); } };
  const members = useStore((s) => s.members), cast = Object.values(members).filter((m) => !m.disabled).slice(0, 6);
  return <Page title="Meetings" sub="Video for up to 15 people. Guests join with a link, after you let them in.">
    <section className="start">{made ? <div className="upbox"><b>Your meeting is ready</b><input className="field" readOnly value={made.url} onFocus={(e) => e.target.select()} aria-label="Meeting link" /><div className="row"><a className="btn dark" href={made.url} target="_blank" rel="noopener"><Icon n="video" w="fill" />Join now</a><button className="btn plain" onClick={() => shareText("Join my meeting", made.url)}><Icon n="share" />Share link</button></div></div>
      : <form onSubmit={(e) => { e.preventDefault(); make(); }}><div className="cast" aria-hidden="true">{[...cast, ...[0, 1, 2, 3, 4, 5].slice(cast.length)].map((m, i) => typeof m === "number" ? <span key={i} className="seat"><Icon n="plus" /></span> : <span key={i} style={tint(m.id)}><Avatar id={m.id} name={m.name} src={m.avatar} size={46} /></span>)}</div><input className="field" placeholder="What is it about? (optional)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} aria-label="Meeting name" /><button className="btn dark big" disabled={busy}><Icon n="video" w="fill" />New meeting</button></form>}</section>
    {!!list?.length && <section className="group"><h2>Your meeting links</h2><ul>{list.map((m) => <li key={m.id} className="rowi"><i className="ai a2"><Icon n="video" w="fill" /></i><span className="ft"><b>{m.title}</b><small>{until(m.expires)}</small></span><IconBtn n="share" label={`Share ${m.title}`} onClick={() => shareText(m.title, `${location.origin}/m/${m.id}`)} /><IconBtn n="trash" label={`Delete ${m.title}`} onClick={() => setAsk(m)} /><a className="btn small sun" href={`/m/${m.id}`} target="_blank" rel="noopener">Join</a></li>)}</ul></section>}
    {ask && <Confirm title="Delete this meeting?" text="The link stops working, and anyone in the meeting has to leave." yes="Delete" onYes={() => guard(filesApi(`meet/${ask.id}`, { method: "DELETE" }).then(load))} onClose={() => setAsk(null)} />}
  </Page>;
}

export function SharePage({ id }: { id: string }) {
  const [f, setF] = useState<any>(null), [bad, setBad] = useState("");
  useEffect(() => { filesApi(`share/${id}`, {}, false).then((x) => { setF(x); document.title = x.name; }).catch((e) => setBad((e as ApiError).code === "not_found" ? "It has expired or was deleted. Ask for a new link." : words(e))); }, [id]);
  return <main className="door"><div className="door-in"><img src="/icon.svg" alt="" width={56} height={56} className="mark" />{bad ? <><h1>This file isn't here</h1><p className="sub">{bad}</p></> : f ? <><p className="sub">{f.from} shared a file with you</p><h1 className="fname">{f.name}</h1><p className="sub">{size(f.size)}, {until(f.expires)}</p><a className="btn dark big" href={fileUrl({ id }, true)} download={f.name}><Icon n="get" />Download</a><p className="hint">Only open files from people you know.</p></> : <p className="sub">Looking for the file…</p>}</div></main>;
}

export const theme = { get: () => { try { return localStorage.getItem("theme") || "auto"; } catch { return "auto"; } }, set: (t: string) => { try { localStorage.setItem("theme", t); } catch { /* private mode */ } theme.apply(); }, apply: () => { const t = theme.get(); if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches); document.querySelector("meta[name=theme-color]")?.setAttribute("content", dark ? "#15141f" : "#ffffff"); } };

const ios = /iPhone|iPad/.test(navigator.userAgent), installed = matchMedia("(display-mode: standalone)").matches;
function Notify() {
  const [st, setSt] = useState<string>("Notification" in window ? Notification.permission : "none"), [on, setOn] = useState(false);
  useEffect(() => { navigator.serviceWorker?.getRegistration().then((r) => r?.pushManager?.getSubscription()).then((s) => setOn(!!s)); }, []);
  const help = st === "none" ? (ios && !installed ? "On iPhone, first add Hearth to your Home Screen: open it in Safari, tap Share, then Add to Home Screen." : "This browser doesn't support notifications.") : st === "denied" ? "Blocked. Allow notifications for this site in your browser settings." : on ? "On for this device" : "Get a message even when Hearth is closed";
  const turn = () => enablePush().then((ok) => { setOn(ok); setSt(Notification.permission); toast(ok ? "Notifications are on" : "Notifications were not turned on"); }).catch(() => toast("Notifications could not be turned on. Try again."));
  return <div className="rowi"><i className="ai a4"><Icon n="bell" w="fill" /></i><span className="ft"><b>Notifications</b><small>{help}</small></span>{st !== "none" && st !== "denied" && !on && <button className="btn small sun" onClick={turn} aria-label="Turn on notifications">Turn on</button>}{on && <Icon n="check" w="bold" />}</div>;
}

function Storage() {
  const { u, err, load } = useUsage(), [ask, setAsk] = useState<Stored | null>(null);
  if (err) return <p className="err">{err}</p>; if (!u) return <p className="note">Loading…</p>;
  return <><p className="sub">Hearth stops before Cloudflare's free limits are reached. Delete files here to free up space.</p><Meter label="Photos, videos and voice messages" m={u.chat} bytes /><Meter label="Files shared by link" m={u.link} bytes /><Meter label="Meetings this month" m={u.meet} bytes /><details className="moreinfo"><summary>Monthly transfer limits</summary><Meter label="Uploads" m={u.writes} /><Meter label="Downloads" m={u.reads} /></details>
    <h3 className="cap">Largest files in chats</h3>{!u.big.length && <p className="note">Nothing here yet.</p>}<ul className="plain">{u.big.map((f) => <li key={f.id} className="frow">{/^image\//.test(f.mime) ? <img src={fileUrl(f)} alt="" loading="lazy" /> : <FileIcon f={f} />}<span className="ft"><b>{f.name}</b><small>{size(f.size)}, {f.by}, {when(f.created)}</small></span><IconBtn n="trash" label={`Delete ${f.name}`} onClick={() => setAsk(f)} /></li>)}</ul>
    {ask && <Confirm title="Delete this file?" text="It disappears from every chat it was sent to, for everyone." yes="Delete" onYes={() => guard(filesApi(`files/${ask.id}`, { method: "DELETE" }).then(load))} onClose={() => setAsk(null)} />}</>;
}

function Members() {
  const members = useStore((s) => s.members), ready = useStore((s) => s.ready), me = get().me, [inv, setInv] = useState<any[]>([]), [link, setLink] = useState<{ t: string; url: string } | null>(null), [ask, setAsk] = useState<string | null>(null), [note, setNote] = useState(""), [uses, setUses] = useState(1), [who, setWho] = useState<string | null>(null), [gone, setGone] = useState<string | null>(null);
  const load = () => guard(rpc<any[]>("list_invites")).then((x) => x && setInv(x)); useEffect(() => { load(); }, []);
  const make = async () => { const c = await guard(rpc<string>("create_invite", { p_uses: uses, p_days: 7, p_note: note })); if (c) { setLink({ t: "Join me on Hearth, our private chat", url: `${location.origin}/join#${c}` }); setNote(""); load(); } };
  const reset = async (id: string) => { const c = await guard(rpc<string>("create_reset", { p_user: id })); if (c) setLink({ t: "Use this link to choose a new password", url: `${location.origin}/join#${c}` }); };
  return <>
    {link && <div className="done"><b>Send this link</b><p className="hint">Send it only to the right person. Anyone who has it can use it.</p><input className="field" readOnly value={link.url} onFocus={(e) => e.target.select()} aria-label="Link" /><button className="btn" onClick={() => shareText(link.t, link.url)}><Icon n="share" />Share link</button></div>}
    <h3 className="cap">Invite someone</h3><form className="row" onSubmit={(e) => { e.preventDefault(); make(); }}><input className="field" placeholder="Who is it for? (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={40} aria-label="Who is it for" /><select className="field slim" value={uses} onChange={(e) => setUses(+e.target.value)} aria-label="How many people can use it"><option value={1}>1 person</option><option value={5}>5 people</option><option value={20}>20 people</option></select><button className="btn small">Create link</button></form>
    {inv.length > 0 && <><h3 className="cap">Open invites</h3><ul className="plain">{inv.map((i) => <li key={i.id} className="frow"><span className="ft"><b>{i.note || "Invite link"}</b><small>{i.uses} of {i.max} used, {until(i.expires)}</small></span><button className="btn small ghost red" onClick={() => guard(rpc("revoke_invite", { p_id: i.id })).then(load)}>Cancel invite</button></li>)}</ul></>}
    <h3 className="cap">People</h3><ul className="plain">{Object.values(members).sort((a, b) => a.name.localeCompare(b.name)).map((m) => <li key={m.id} className="person"><Avatar id={m.id} name={m.name} src={m.avatar} size={40} /><span><b>{m.name}</b><small>@{m.username}{m.owner ? ", manages Hearth" : m.disabled ? ", no access" : ""}</small></span>{m.id !== me && <IconBtn n="dots" w="bold" label={`Options for ${m.name}`} onClick={() => setWho(who === m.id ? null : m.id)} />}{who === m.id && <div className="opts in">{!m.disabled && <button className="btn small ghost" onClick={() => reset(m.id)}>Reset password</button>}<button className={`btn small ghost ${m.disabled ? "" : "red"}`} onClick={() => (m.disabled ? guard(rpc("set_disabled", { p_user: m.id, p_on: false })) : setAsk(m.id))}>{m.disabled ? "Give access" : "Remove access"}</button>{ready && <button className="btn small ghost red" onClick={() => setGone(m.id)}>Delete account</button>}</div>}</li>)}</ul>
    {ask && <Confirm title={`Remove access for ${members[ask].name}?`} text="They are signed out everywhere and can't come back until you allow it. Their messages stay." yes="Remove access" onYes={() => guard(rpc("set_disabled", { p_user: ask, p_on: true }))} onClose={() => setAsk(null)} />}
    {gone && members[gone] && <DeleteAccount id={gone} name={members[gone].name} onClose={() => { setGone(null); setWho(null); }} />}
  </>;
}
/** Deleting can't be undone, so the name has to be typed. */
function DeleteAccount({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [t, setT] = useState(""), [wipe, setWipe] = useState(false), [busy, setBusy] = useState(false), same = t.trim().toLowerCase() === name.trim().toLowerCase();
  const go = async () => { setBusy(true); try { await deleteAccount(id, wipe); toast(`${name}'s account was deleted`); onClose(); } catch (e) { toast(words(e)); setBusy(false); } };
  return <Sheet title={`Delete ${name}'s account?`} onClose={onClose}><p>{name} is signed out everywhere and the account is gone for good. To come back, they need a new invite. If you only want to stop them for now, use Remove access.</p>
    <label className="check"><input type="checkbox" checked={wipe} onChange={(e) => setWipe(e.target.checked)} /><span>Also delete everything they sent, for everyone</span></label><p className="hint">{wipe ? "Their messages, photos and files disappear from every chat." : "Their messages stay in your chats, without their name."}</p>
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (same) go(); }}><label>Type {name} to confirm<input value={t} onChange={(e) => setT(e.target.value)} autoComplete="off" autoCapitalize="none" /></label><div className="row end"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn danger" disabled={!same || busy}>{busy ? "Deleting…" : "Delete account"}</button></div></form></Sheet>;
}

export function YouPage() {
  const me = useStore((s) => s.members[s.me]), [tab, setTab] = useState(""), [t, setT] = useState(theme.get()), [out, setOut] = useState(false);
  const Go = ({ k, n, c, title, sub }: { k: string; n: string; c: string; title: string; sub: string }) => <button className="rowi" onClick={() => setTab(k)}><i className={`ai ${c}`}><Icon n={n} w="fill" /></i><span className="ft"><b>{title}</b><small>{sub}</small></span><Icon n="right" s={18} /></button>;
  const pages: Record<string, [string, ReactNode]> = { profile: ["Your profile", <Profile onDone={() => setTab("")} />], storage: ["Storage", <Storage />], people: ["People and invites", <Members />] };
  return <main className="page" aria-label="You"><div className="page-in">
    <button className="hero" style={tint(me.id)} onClick={() => setTab("profile")}><Avatar id={me.id} name={me.name} src={me.avatar} size={84} /><span className="ht"><h1>{me.name}</h1><p className="un">@{me.username}</p>{me.about && <p>{me.about}</p>}</span><span className="he"><Icon n="edit" w="fill" s={20} /><span className="vh">Edit profile</span></span></button>
    <section className="group">{me.owner && <Go k="people" n="invite" c="a1" title="People and invites" sub="Invite, reset passwords, remove people" />}<Go k="storage" n="box" c="a3" title="Storage" sub="Free space and large files" /><Notify /></section>
    <section className="group"><h2>Appearance</h2><fieldset className="seg themes"><legend className="vh">Appearance</legend>{[["auto", "Auto", "half"], ["light", "Light", "sun"], ["dark", "Dark", "moon"]].map(([k, l, n]) => <label key={k}><input type="radio" name="theme" checked={t === k} onChange={() => { theme.set(k); setT(k); }} /><span><Icon n={n} />{l}</span></label>)}</fieldset></section>
    <section className="group"><div className="rowi top"><i className="ai a2"><Icon n="qr" w="fill" /></i><span className="ft"><b>Use Hearth on a computer or TV</b><small>Open Hearth there, choose “Sign in with your phone”, and scan the code with this phone's camera.</small></span></div><button className="rowi red" onClick={() => setOut(true)}><i className="ai a5"><Icon n="out" /></i><span className="ft"><b>Sign out</b></span></button></section>
  </div>
    {pages[tab] && <Sheet key={tab} title={pages[tab][0]} wide={tab === "people"} onClose={() => setTab("")}>{pages[tab][1]}</Sheet>}
    {out && <Confirm title="Sign out?" text="Messages that are still waiting to be sent on this device will be lost." yes="Sign out" onYes={signOut} onClose={() => setOut(false)} />}
  </main>;
}
