// The list of chats, its folders and everything you can do with a chat in one step.
import { memo, useEffect, useMemo, useState } from "react";
import { type Chat, type Msg, closeFolder, closeToast, deleteChats, get, guard, nameOf, openChat, openFolder, other, photo, pick, setChats, startDirect, title, toast, unpick, useStore } from "../lib/store";
import { rpc } from "../lib/api";
import type { List } from "../lib/look";
import { CallsPane, type CallsState } from "./Calls";
import { AddToList, ListEdit, SetPin, Unlock } from "./Personal";
import { Ticks, preview, tickOf } from "./Bubble";
import { Act, Actions, Avatar, Icon, IconBtn, Item, Pop, Sheet, useHold, when } from "./bits";

const Row = memo(function Row({ c, on, sel, picking, menu }: { c: Chat; on: boolean; sel: boolean; picking: boolean; menu: (c: Chat, at: { x: number; y: number }) => void }) {
  const typing = useStore((s) => s.typing[c.id]), pend = useStore((s) => s.pending.findLast((p) => p.chat === c.id)), members = useStore((s) => s.members), plus = useStore((s) => s.plus);
  void members; const hold = useHold((at) => (plus ? pick("chat", c.id) : menu(c, at)), (at) => menu(c, at));
  const t = Object.entries(typing ?? {}).find(([, v]) => v.until > Date.now()), m = pend ?? c.last, me = get().me, own = !!m && ("state" in m || m.sender === me), dot = c.unread > 0 || c.marked;
  return (
    <li className="cli"><button className={`crow ${on ? "on" : ""} ${sel ? "sel" : ""}`} {...hold} onClick={() => (picking ? pick("chat", c.id) : openChat(c.id))} aria-current={on || undefined} aria-pressed={picking ? sel : undefined}>
      <span className="ava"><Avatar id={c.kind === "group" ? c.id : other(c)?.id ?? c.id} name={title(c)} src={photo(c)} size={54} group={c.kind === "group"} />{sel && <i><Icon n="check" s={15} w="bold" /></i>}</span>
      <span className="cr"><span className="ct"><b>{title(c)}</b><time className={dot ? "hot" : ""}>{m ? when(m.at) : ""}</time></span>
        <span className="cb"><span className="pv">{t ? <em>{c.kind === "group" ? `${nameOf(t[0])}: ` : ""}{t[1].what === "voice" ? "recording…" : "typing…"}</em> : m ? <>{own && m.kind !== "system" && !("deleted" in m && m.deleted) && <Ticks s={"state" in m ? -1 : (tickOf(c, m) as 0)} />}{c.kind === "group" && m.kind !== "system" && !own ? `${nameOf((m as Msg).sender).split(" ")[0]}: ` : ""}{preview(m)}</> : "No messages yet"}</span>
          {c.muted && <Icon n="mute" s={16} />}{c.fav && <Icon n="heart" s={16} w="fill" />}{c.pinned && <Icon n="pin" s={16} />}{dot && <span className={`badge ${c.muted ? "quiet" : ""}`} aria-label={c.unread ? `${c.unread} unread` : "Marked as unread"}>{c.unread > 99 ? "99+" : c.unread || ""}</span>}</span></span>
    </button><button className="ib rowmore" aria-label={`Options for ${title(c)}`} title="Options" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); menu(c, { x: r.left, y: r.bottom }); }}><Icon n="down" s={18} /></button></li>
  );
});

/** The faces of your people. One tap starts a chat. */
function Faces() {
  const members = useStore((s) => s.members), me = useStore((s) => s.me), chats = useStore((s) => s.chats);
  const l = useMemo(() => { const at = new Map(Object.values(chats).filter((c) => c.kind === "direct").map((c) => [other(c)?.id, c.last?.id ?? 0])); return Object.values(members).filter((m) => m.id !== me && !m.disabled && !m.out).sort((a, b) => (at.get(b.id) ?? 0) - (at.get(a.id) ?? 0) || a.name.localeCompare(b.name)); }, [members, me, chats]);
  if (l.length < 2) return null;
  return <ul className="faces" aria-label="People">{l.map((m) => <li key={m.id}><button onClick={() => guard(startDirect(m.id))}><Avatar id={m.id} name={m.name} src={m.avatar} size={62} /><span>{m.name}</span></button></li>)}</ul>;
}

export function DeleteChats({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const l = ids.map((i) => get().chats[i]).filter(Boolean), groups = l.some((c) => c.kind === "group"), one = l.length === 1;
  const go = (leave: boolean) => { onClose(); guard(deleteChats(ids, leave).then(() => toast(one ? "Chat deleted" : `${l.length} chats deleted`))); };
  if (!l.length) return null;
  return <Sheet title={one ? `Delete ${l[0].kind === "group" ? "the group " : "the chat with "}${title(l[0])}?` : `Delete ${l.length} chats?`} onClose={onClose}><p>{groups && one ? "The messages disappear for you. If you leave, you no longer get new ones." : "The messages disappear for you, on all your devices. Other people keep theirs."}</p><div className="stack">{groups && <button className="btn danger" onClick={() => go(true)}>{one ? "Leave and delete" : "Delete, and leave the groups"}</button>}<button className={`btn ${groups ? "ghost" : "danger"}`} onClick={() => go(false)}>{groups ? "Delete messages only" : one ? "Delete chat" : "Delete chats"}</button><button className="btn ghost" onClick={onClose}>Cancel</button></div></Sheet>;
}

type Show = "all" | "unread" | "fav" | "group" | string;
export function ChatList({ hidden, calls, side, setSide, onNew, onFind, onPeople }: { hidden: boolean; calls: CallsState; side: "chats" | "calls"; setSide: (s: "chats" | "calls") => void; onNew: () => void; onFind: () => void; onPeople: () => void }) {
  const chats = useStore((s) => s.chats), active = useStore((s) => s.active), live = useStore((s) => s.live), me = useStore((s) => s.members[s.me]), pend = useStore((s) => s.pending), alone = useStore((s) => Object.keys(s.members).length < 2);
  const circles = useStore((s) => s.circles), members = useStore((s) => s.members), plus = useStore((s) => s.plus), lists = useStore((s) => s.prefs.lists), sel = useStore((s) => (s.sel?.kind === "chat" ? s.sel.ids : null)), folder = useStore((s) => s.folder), open = useStore((s) => s.unlocked), pin = useStore((s) => s.prefs.pin);
  const [q, setQ] = useState(""), [ring1, setRing1] = useState(false), [slow, setSlow] = useState(false), [show, setShow] = useState<Show>("all"), [menu, setMenu] = useState<{ ids: string[]; x: number; y: number; more?: boolean } | null>(null), [del, setDel] = useState<string[] | null>(null), [add, setAdd] = useState<string[] | null>(null), [edit, setEdit] = useState<List | "new" | null>(null), [setpin, setSetpin] = useState<string[] | null>(null), [tip, setTip] = useState(() => { try { return !localStorage.getItem("tip-hold"); } catch { return false; } });
  useEffect(() => { if (live) return setSlow(false); const t = setTimeout(() => setSlow(true), 3000); return () => clearTimeout(t); }, [live]);
  const noTip = () => { setTip(false); try { localStorage.setItem("tip-hold", "1"); } catch { /* private mode */ } };
  useEffect(() => { if (sel || menu) noTip(); }, [!!sel, !!menu]);
  const all = useMemo(() => { const at = (c: Chat) => Math.max(c.last?.at ?? 0, pend.findLast((p) => p.chat === c.id)?.at ?? 0) || (c.kind === "group" ? c.created : 0); return Object.values(chats).filter((c) => c.last || c.kind === "group" || c.id === active || pend.some((p) => p.chat === c.id)).sort((a, b) => +b.pinned - +a.pinned || at(b) - at(a)); }, [chats, active, pend]);
  const main = all.filter((c) => !c.archived && !c.locked), arch = all.filter((c) => c.archived && !c.locked), locked = all.filter((c) => c.locked);
  const base = folder === "archived" ? arch : folder === "locked" ? locked : main, mineL = lists?.find((l) => l.id === show), /* the manager can look at one circle at a time */ used = circles.filter((c) => Object.values(members).some((m) => m.circles?.includes(c.id))), ring = used.length > 1 ? used.find((c) => c.id === show) : undefined, inRing = (c: Chat) => { const o = c.members.filter((m) => m.u !== me.id); return !!o.length && o.every((m) => members[m.u]?.circles?.includes(ring!.id)); }, filter = folder || q ? "all" : show;
  const list = (q && !folder ? [...main, ...arch] : base).filter((c) => title(c).toLowerCase().includes(q.toLowerCase()) && (filter === "all" || (filter === "group" ? c.kind === "group" : filter === "fav" ? c.fav : filter === "unread" ? c.unread > 0 || c.marked || c.id === active : mineL ? mineL.chats.includes(c.id) : ring ? inRing(c) : true)));
  useEffect(() => { if (!["all", "unread", "fav", "group"].includes(show) && !mineL && !ring) setShow("all"); }, [show, mineL, ring]);

  const the = (ids: string[]) => ids.map((i) => chats[i]).filter(Boolean), every = (ids: string[], k: "pinned" | "muted" | "archived" | "fav" | "locked") => the(ids).every((c) => c[k]);
  const done = () => { setMenu(null); unpick(); };
  const flip = (ids: string[], k: "pinned" | "muted" | "fav") => { done(); setChats(ids, { [k]: !every(ids, k) }); };
  const archive = (ids: string[]) => { const on = !every(ids, "archived"); done(); setChats(ids, on ? { archived: true, pinned: false } : { archived: false }); toast(on ? (ids.length > 1 ? `${ids.length} chats archived` : "Chat archived") : "Back in your chats", "Undo", () => { closeToast(); setChats(ids, { archived: !on }); }); };
  const lockThem = (ids: string[]) => { const on = !every(ids, "locked"); done(); if (!on) return setChats(ids, { locked: false }); if (!pin) return setSetpin(ids); setChats(ids, { locked: true, pinned: false }); if (ids.includes(active ?? "")) openChat(null); toast(ids.length > 1 ? "Chats locked. You find them at the top of your list." : "Chat locked. You find it at the top of your list."); };
  const unreadNow = (ids: string[]) => the(ids).some((c) => c.unread > 0 || c.marked);
  const mark = (ids: string[]) => { const read = unreadNow(ids); done(); if (!read) return setChats(ids, { marked: true }); setChats(ids, { marked: false }); for (const c of the(ids)) if (c.unread && c.last) guard(rpc("mark", { p_chat: c.id, p_read: c.last.id })); };
  const More = ({ ids, full }: { ids: string[]; full: boolean }) => <>{full && plus && <Item n={every(ids, "pinned") ? "unpin" : "pin"} t={every(ids, "pinned") ? "Unpin" : "Pin to the top"} go={() => flip(ids, "pinned")} />}{full && plus && <Item n={every(ids, "muted") ? "bell" : "mute"} t={every(ids, "muted") ? "Unmute" : "Mute"} go={() => flip(ids, "muted")} />}{full && plus && <Item n={every(ids, "archived") ? "unarchive" : "archive"} t={every(ids, "archived") ? "Move out of archive" : "Archive"} go={() => archive(ids)} />}
    {plus && <><Item n="unread" t={unreadNow(ids) ? "Mark as read" : "Mark as unread"} go={() => mark(ids)} /><Item n="heart" w={every(ids, "fav") ? "fill" : "regular"} t={every(ids, "fav") ? "Remove from favourites" : "Add to favourites"} go={() => flip(ids, "fav")} /><Item n="list" t="Add to a list" go={() => { done(); setAdd(ids); }} /><Item n={every(ids, "locked") ? "unlock" : "lock"} t={every(ids, "locked") ? "Unlock" : "Lock with a PIN"} go={() => lockThem(ids)} /></>}{full && plus && <Item n="select" t="Select" go={() => { setMenu(null); ids.forEach((i) => pick("chat", i)); }} />}{full && <Item n="trash" t="Delete" red go={() => { done(); setDel(ids); }} />}</>;

  if (folder === "locked" && !open && pin) return <section className="side" aria-label="Chats" hidden={hidden}><Unlock onBack={closeFolder} /></section>;
  const waiting = arch.filter((c) => c.unread > 0 || c.marked).length;
  return (
    <section className="side" aria-label="Chats" hidden={hidden}>
      {sel ? <header className="ph pickh"><IconBtn n="close" label="Cancel" onClick={unpick} /><h1>{sel.length} selected</h1><button className="lnk" onClick={() => list.forEach((c) => !sel.includes(c.id) && pick("chat", c.id))}>Select all</button></header>
        : folder ? <header className="ph pickh"><IconBtn n="back" label="Back to chats" onClick={closeFolder} /><h1>{folder === "archived" ? "Archived" : "Locked chats"}</h1></header>
        : <header className="ph"><div className="two" role="tablist" aria-label="Chats or calls">{(["chats", "calls"] as const).map((k) => <button key={k} role="tab" aria-selected={side === k} onClick={() => setSide(k)}>{k === "chats" ? "Chats" : "Calls"}{k === "calls" && calls.missed > 0 && <span className="badge" aria-label={`${calls.missed} missed`}>{calls.missed}</span>}</button>)}</div>{side === "calls" ? <IconBtn n="callnew" label="New call" className="sunb" onClick={() => setRing1(true)} /> : <IconBtn n="write" label="New chat" className="sunb" onClick={onNew} />}</header>}
      {slow && <div className="offline" role="status">No live connection. Your messages will be sent when it is back.</div>}
      {side === "calls" && !sel && !folder ? <CallsPane {...calls} pick={ring1} setPick={setRing1} /> : <div className="list">
        {!folder && <>
          {all.length > 0 && <div className="sb"><Icon n="search" s={19} /><input placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search chats" /><button className="lnk" onClick={onFind}>In messages</button></div>}
          {!q && <Faces />}
          {(main.length > 1 || !!lists?.length) && !q && <div className="chips" role="group" aria-label="Show">{([["all", "All"], ["unread", "Unread"], ...(plus && all.some((c) => c.fav) ? [["fav", "Favourites"]] : []), ["group", "Groups"], ...(used.length > 1 ? used.map((c) => [c.id, c.name]) : []), ...(lists ?? []).map((l) => [l.id, l.name])] as [string, string][]).map(([k, l]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)} style={lists?.find((x) => x.id === k)?.c ? ({ "--dot": lists.find((x) => x.id === k)!.c } as object) : undefined}>{l}</button>)}{plus && <button className="plusc" aria-label="New list" title="New list" onClick={() => setEdit("new")}><Icon n="plus" s={18} w="bold" /></button>}</div>}
          {mineL && !q && <div className="lhead"><span>{mineL.chats.filter((i) => chats[i]).length === 1 ? "1 chat" : `${mineL.chats.filter((i) => chats[i]).length} chats`}</span><button className="lnk" onClick={() => setEdit(mineL)}>Edit list</button></div>}
          {!q && show === "all" && (locked.length > 0 || arch.length > 0) && <div className="folders">{locked.length > 0 && <button onClick={() => openFolder("locked")}><Icon n="lock" />Locked chats</button>}{arch.length > 0 && <button onClick={() => openFolder("archived")}><Icon n="archive" />Archived<span className="cnt">{waiting > 0 ? <span className="badge quiet">{waiting}</span> : arch.length}</span></button>}</div>}
        </>}
        <ul>{list.map((c) => <Row key={c.id} c={c} on={c.id === active && !sel} sel={!!sel?.includes(c.id)} picking={!!sel} menu={(x, at) => setMenu({ ids: [x.id], ...at })} />)}</ul>
        {tip && plus && !folder && !q && !sel && list.length > 0 && <div className="tip"><Icon n="hand" /><span>{matchMedia("(hover: hover)").matches ? "Right-click a chat" : "Press and hold a chat"} to pin, archive or delete it.</span><button className="lnk" onClick={noTip}>OK</button></div>}
        {!list.length && folder && <p className="note">{folder === "archived" ? "No archived chats." : "No locked chats."}</p>}
        {!list.length && !folder && main.length > 0 && <p className="note">{q ? "No chat with that name." : show === "unread" ? "You're all caught up." : show === "group" ? "No groups yet." : "No chats in here yet."}</p>}
        {!all.length && <div className="empty"><div className="trio" aria-hidden="true"><Avatar id="c" name="A" size={70} /><Avatar id="e" name="B" size={92} /><Avatar id="g" name="C" size={70} /></div><h2>{alone ? "Bring your people in" : "Say hello to someone"}</h2><p>{alone ? (me.owner ? "Hearth is empty until you invite someone. Send them a link and start talking." : "Nobody else is here yet.") : "Pick a person or make a group."}</p>{alone && me.owner ? <button className="btn dark big" onClick={onPeople}><Icon n="invite" w="fill" />Invite people</button> : !alone && <button className="btn dark big" onClick={onNew}>Start a chat</button>}</div>}
      </div>}
      {sel && <Actions label="What to do with these chats"><Act n={every(sel, "pinned") ? "unpin" : "pin"} t={every(sel, "pinned") ? "Unpin" : "Pin"} go={() => flip(sel, "pinned")} /><Act n={every(sel, "muted") ? "bell" : "mute"} t={every(sel, "muted") ? "Unmute" : "Mute"} go={() => flip(sel, "muted")} /><Act n={every(sel, "archived") ? "unarchive" : "archive"} t={every(sel, "archived") ? "Restore" : "Archive"} go={() => archive(sel)} /><Act n="trash" t="Delete" red go={() => setDel(sel)} /><Act n="dots" w="bold" t="More" go={(at) => setMenu({ ids: sel, x: at.x, y: at.y - 250, more: true })} /></Actions>}
      {menu && <Pop x={menu.x} y={menu.y} close={() => setMenu(null)} label="Chat options"><More ids={menu.ids} full={!menu.more} /></Pop>}
      {del && <DeleteChats ids={del} onClose={() => { setDel(null); unpick(); }} />}
      {add && <AddToList ids={add} onClose={() => setAdd(null)} />}
      {edit && <ListEdit l={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
      {setpin && <SetPin onClose={() => setSetpin(null)} then={() => { lockAfter(setpin); }} />}
    </section>
  );
}
const lockAfter = (ids: string[]) => { setChats(ids, { locked: true, pinned: false }); if (ids.includes(get().active ?? "")) openChat(null); toast("Chat locked. You find it at the top of your list."); };
