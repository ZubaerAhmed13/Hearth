import { useMemo, useRef, useState } from "react";
import { type Chat, createGroup, get, guard, nameOf, openChat, realName, other, photo, saveProfile, setChats, startDirect, title, toast, useStore } from "../lib/store";
import { rpc } from "../lib/api";
import { squareAvatar, upload } from "../lib/files";
import { AddToList, ChatLook, ChatSounds, SetPin } from "./Personal";
import { DeleteChats } from "./ChatList";
import { Avatar, Confirm, Icon, IconBtn, Sheet } from "./bits";

export function PhotoPick({ id, name, value, group, onChange }: { id: string; name: string; value: string | null; group?: boolean; onChange: (v: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false);
  const go = async (f?: File) => { if (!f) return; setBusy(true); const r = await guard(squareAvatar(f).then((b) => upload(b, "photo.jpg", "chat", () => {}).promise)); setBusy(false); if (r) onChange(r.id); };
  return <div className="pp"><Avatar id={id} name={name || "?"} src={value} size={88} group={group} /><div className="row"><button type="button" className="btn small ghost" disabled={busy} onClick={() => ref.current!.click()}>{busy ? "Uploading…" : value ? "Change photo" : "Add photo"}</button>{value && <button type="button" className="btn small ghost" onClick={() => onChange(null)}>Remove</button>}</div><input ref={ref} type="file" accept="image/*" hidden onChange={(e) => { go(e.target.files?.[0]); e.target.value = ""; }} /></div>;
}

export function People({ skip = [], pick, sel }: { skip?: string[]; pick: (id: string) => void; sel?: string[] }) {
  const members = useStore((s) => s.members), [q, setQ] = useState("");
  const l = useMemo(() => Object.values(members).filter((m) => !m.disabled && !skip.includes(m.id) && (m.name + m.username).toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)), [members, q, skip]);
  return <><input className="field" placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />{!l.length && <p className="note">{q ? "Nobody found." : "Nobody else is here yet. The person who manages Hearth can invite people from the You tab."}</p>}<ul className="plain scroll">{l.map((m) => { const body = <><Avatar id={m.id} name={m.name} src={m.avatar} size={42} /><span><b>{m.id === get().me ? "Notes to yourself" : m.name}</b><small>{m.about || `@${m.username}`}</small></span></>; return <li key={m.id}>{sel ? <label className="person">{body}<input type="checkbox" checked={sel.includes(m.id)} onChange={() => pick(m.id)} /></label> : <button className="person" onClick={() => pick(m.id)}>{body}</button>}</li>; })}</ul></>;
}

export function NewChat({ onClose }: { onClose: () => void }) {
  const [group, setGroup] = useState(false), [sel, setSel] = useState<string[]>([]), [name, setName] = useState(""), [av, setAv] = useState<string | null>(null), [busy, setBusy] = useState(false), me = get().me;
  const make = async () => { setBusy(true); await guard(createGroup(name.trim(), sel, av).then(onClose)); setBusy(false); };
  if (group) return <Sheet title="New group" onClose={onClose}><PhotoPick id={me} name={name} value={av} group onChange={setAv} /><input className="field" placeholder="Group name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Group name" /><People skip={[me]} sel={sel} pick={(id) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id])} /><button className="btn" disabled={!name.trim() || !sel.length || busy} onClick={make}>Create group{sel.length ? ` with ${sel.length}` : ""}</button></Sheet>;
  return <Sheet title="New chat" onClose={onClose}><button className="person strong" onClick={() => setGroup(true)}><i className="ai a2 rnd"><Icon n="people" w="fill" /></i><span><b>New group</b></span></button><People pick={(id) => guard(startDirect(id).then(onClose))} /></Sheet>;
}

export function ChatInfo({ c, onClose }: { c: Chat; onClose: () => void }) {
  const me = get().me, admin = c.kind === "group" && c.members.some((m) => m.u === me && m.role === "admin"), o = other(c), members = useStore((s) => s.members);
  const [name, setName] = useState(c.name ?? ""), [add, setAdd] = useState<string[] | null>(null), [ask, setAsk] = useState<null | { title: string; text: string; yes: string; go: () => void }>(null), [who, setWho] = useState<string | null>(null);
  const plus = useStore((s) => s.plus), pin = useStore((s) => s.prefs.pin), lists = useStore((s) => s.prefs.lists), [about, setAbout] = useState(c.about ?? ""), [sub, setSub] = useState<"" | "look" | "sound" | "list" | "pin" | "del">("");
  const prefs = (muted: boolean, pinned: boolean) => plus ? setChats([c.id], { muted, pinned }) : guard(rpc("chat_prefs", { p_chat: c.id, p_muted: muted, p_pinned: pinned }));
  const Sw = ({ t, on, go, sub }: { t: string; on: boolean; go: (v: boolean) => void; sub?: string }) => <label className={`check ${sub ? "two" : ""}`}><span>{sub ? <b>{t}</b> : t}{sub && <small>{sub}</small>}</span><input type="checkbox" className="sw" checked={on} onChange={(e) => go(e.target.checked)} /></label>;
  const Go = ({ n, k, t, s }: { n: string; k: typeof sub; t: string; s: string }) => <button className="rowi slim" onClick={() => setSub(k)}><Icon n={n} /><span className="ft"><b>{t}</b><small>{s}</small></span><Icon n="right" s={18} /></button>;
  const lockIt = () => { setChats([c.id], { locked: true, pinned: false }); onClose(); openChat(null); toast("Chat locked. You find it at the top of your list."); }, inLists = (lists ?? []).filter((l) => l.chats.includes(c.id)).map((l) => l.name);
  if (add) return <Sheet title="Add people" onClose={() => setAdd(null)}><People skip={c.members.map((m) => m.u)} sel={add} pick={(id) => setAdd(add.includes(id) ? add.filter((x) => x !== id) : [...add, id])} /><button className="btn" disabled={!add.length} onClick={() => { guard(rpc("add_members", { p_chat: c.id, p_users: add })); setAdd(null); }}>Add to group</button></Sheet>;
  return (
    <Sheet title={c.kind === "group" ? "Group" : "Contact"} onClose={onClose}>
      {admin ? <><PhotoPick id={c.id} name={c.name ?? ""} value={c.avatar} group onChange={(v) => guard(rpc("update_group", { p_chat: c.id, p_name: c.name, p_avatar: v }))} /><form className="row" onSubmit={(e) => { e.preventDefault(); guard(rpc("update_group", { p_chat: c.id, p_name: name, p_avatar: c.avatar })); }}><input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Group name" /><button className="btn small" disabled={!name.trim() || name.trim() === c.name}>Save</button></form></>
        : <div className="pp"><Avatar id={o?.id ?? c.id} name={title(c)} src={photo(c)} size={96} group={c.kind === "group"} /><h3>{title(c)}</h3>{c.kind === "direct" && o && <p className="sub">@{o.username}{o.about && <><br />{o.about}</>}</p>}</div>}
      {plus && c.kind === "group" && (admin ? <form className="stack" onSubmit={(e) => { e.preventDefault(); guard(rpc("group_set", { p_chat: c.id, p_about: about, p_announce: !!c.announce })); }}><textarea className="field" rows={2} placeholder="What is this group for?" value={about} onChange={(e) => setAbout(e.target.value)} maxLength={500} aria-label="Group description" />{about.trim() !== (c.about ?? "") && <button className="btn small">Save description</button>}</form> : c.about ? <p className="gabout">{c.about}</p> : null)}
      <div className="box"><Sw t="Mute notifications" on={c.muted} go={(v) => prefs(v, c.pinned)} /><Sw t="Pin to top" on={c.pinned} go={(v) => prefs(c.muted, v)} />{plus && <Sw t="Favourite" on={!!c.fav} go={(v) => setChats([c.id], { fav: v })} />}</div>
      {plus && <><div className="box"><Go n="palette" k="look" t="Theme and wallpaper" s={c.look?.c || c.look?.w !== undefined ? "Own look for this chat" : "Same as the app"} /><Go n="music" k="sound" t="Sounds" s={c.look?.t || c.look?.r ? "Own sounds for this chat" : "Same as the app"} /><Go n="list" k="list" t="Lists" s={inLists.join(", ") || "Not in a list"} /></div>
        <div className="box"><label className="check two"><span><b>Disappearing messages</b><small>{c.kind === "group" && !admin ? "Only admins can change this." : "New messages are deleted for everyone after this time."}</small></span><select className="field slim" value={c.ttl ?? 0} disabled={c.kind === "group" && !admin} onChange={(e) => guard(rpc("set_ttl", { p_chat: c.id, p_secs: +e.target.value }))} aria-label="Disappearing messages"><option value={0}>Off</option><option value={86400}>24 hours</option><option value={604800}>7 days</option><option value={7776000}>90 days</option></select></label>
          {admin && <Sw t="Only admins can write" sub="Good for news and announcements" on={!!c.announce} go={(v) => guard(rpc("group_set", { p_chat: c.id, p_about: c.about ?? "", p_announce: v }))} />}
          <Sw t="Lock this chat" sub="Hides it behind a PIN" on={!!c.locked} go={(v) => (v ? (pin ? lockIt() : setSub("pin")) : setChats([c.id], { locked: false }))} /></div></>}
      {c.kind === "group" && <><h3 className="cap">{c.members.length} members</h3><ul className="plain">{c.members.map((m) => <li key={m.u} className="person"><Avatar id={m.u} name={realName(m.u)} src={members[m.u]?.avatar} size={40} /><span><b>{nameOf(m.u)}</b>{m.role === "admin" && <small>Admin</small>}</span>{m.u !== me && <IconBtn n="dots" label={`Options for ${nameOf(m.u)}`} onClick={() => setWho(who === m.u ? null : m.u)} />}
        {who === m.u && <div className="opts"><button className="btn small ghost" onClick={() => guard(startDirect(m.u).then(onClose))}>Message</button>{admin && <><button className="btn small ghost" onClick={() => { setWho(null); guard(rpc("set_admin", { p_chat: c.id, p_user: m.u, p_on: m.role !== "admin" })); }}>{m.role === "admin" ? "Remove as admin" : "Make admin"}</button><button className="btn small ghost red" onClick={() => { setWho(null); setAsk({ title: `Remove ${nameOf(m.u)}?`, text: "They will no longer see this group.", yes: "Remove", go: () => guard(rpc("remove_member", { p_chat: c.id, p_user: m.u })) }); }}>Remove</button></>}</div>}</li>)}</ul>{admin && <button className="btn ghost" onClick={() => setAdd([])}>Add people</button>}</>}
      <div className="stack"><button className="btn ghost red" onClick={() => setAsk({ title: "Clear this chat?", text: "All messages disappear for you. Other people keep them.", yes: "Clear chat", go: () => guard(rpc("clear_chat", { p_chat: c.id })) })}>Clear chat</button>
        {c.kind === "group" && <button className="btn ghost red" onClick={() => setAsk({ title: "Leave this group?", text: "You will no longer see its messages.", yes: "Leave", go: () => { onClose(); openChat(null); guard(rpc("remove_member", { p_chat: c.id, p_user: me })); } })}>Leave group</button>}
        <button className="btn danger" onClick={() => setSub("del")}>Delete chat</button></div>
      {sub === "look" && <ChatLook c={c} onClose={() => setSub("")} />}{sub === "sound" && <ChatSounds c={c} onClose={() => setSub("")} />}{sub === "list" && <AddToList ids={[c.id]} onClose={() => setSub("")} />}{sub === "pin" && <SetPin onClose={() => setSub("")} then={lockIt} />}{sub === "del" && <DeleteChats ids={[c.id]} onClose={() => setSub("")} />}
      {ask && <Confirm title={ask.title} text={ask.text} yes={ask.yes} onYes={ask.go} onClose={() => setAsk(null)} />}
    </Sheet>
  );
}

export function Profile({ onDone }: { onDone: () => void }) {
  const m = useStore((s) => s.members[s.me]), [name, setName] = useState(m.name), [about, setAbout] = useState(m.about), [av, setAv] = useState(m.avatar);
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); guard(saveProfile(name, about, av).then(() => { toast("Profile saved"); onDone(); })); }}><PhotoPick id={m.id} name={name} value={av} onChange={setAv} /><label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label><label>About<input value={about} onChange={(e) => setAbout(e.target.value)} maxLength={140} placeholder="A few words about you" /></label><button className="btn" disabled={!name.trim()}>Save</button></form>;
}
