import { useSyncExternalStore } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { ApiError, filesApi, gate, rpc, supa, words } from "./api";
import { type FileInfo, type Prepared, type Upload, CHAT_MAX, upload } from "./files";

export type Member = { id: string; username: string; name: string; about: string; avatar: string | null; owner: boolean; disabled: boolean };
export type Kind = "text" | "image" | "video" | "audio" | "file" | "system" | "call" | "location" | "contact" | "poll" | "event";
export type CallInfo = { room: string; video: boolean; state: "ringing" | "live" | "ended" | "missed" | "declined"; in: string[]; no: string[]; t0?: number; dur?: number };
export type Place = { lat: number; lng: number; near?: number };
export type Contact = { user?: string; tel?: string[] };
export type Poll = { opts: string[]; multi?: boolean };
export type Event_ = { start: number; place?: string; note?: string };
type Card = Place | Contact | Poll | Event_;
const CARDS = ["location", "contact", "poll", "event"];
export type Reply = { id: number; sender: string; kind: Kind; body: string; deleted: boolean; fname?: string; dur?: number | null };
export type Msg = { id: number; chat: string; sender: string; cid: string; kind: Kind; body: string; file: FileInfo | null; reply: Reply | null; fwd: boolean; at: number; edited: boolean; deleted: boolean; rev: number; reactions: { u: string; e: string }[]; votes?: { u: string; c: number[] }[] };
export type Chat = { id: string; kind: "direct" | "group"; name: string | null; avatar: string | null; created: number; self?: boolean; muted: boolean; pinned: boolean; members: { u: string; role: "admin" | "member"; read: number; got: number }[]; last: Msg | null; unread: number };
export type Pending = { cid: string; chat: string; kind: Kind; body: string; file: Partial<FileInfo> | null; reply: Reply | null; fwd: boolean; at: number; state: "sending" | "failed"; error?: string; progress?: number; preview?: string };

export type State = {
  phase: "loading" | "out" | "in"; me: string; members: Record<string, Member>; chats: Record<string, Chat>;
  msgs: Record<string, Msg[]>; end: Record<string, boolean>; pending: Pending[]; typing: Record<string, Record<string, { what: string; until: number }>>;
  live: boolean; active: string | null; toast: string | null; vapid: string | null; loadError: string | null;
  /** The database knows calls, polls, events and deleting accounts. */
  ready: boolean;
  /** Someone is calling me, and the call I am in. */
  ring: Msg | null; call: { key: number; chat: string; video: boolean; out: boolean; msg: Msg | null } | null; small: boolean;
};
const blank: State = { phase: "loading", me: "", members: {}, chats: {}, msgs: {}, end: {}, pending: [], typing: {}, live: false, active: null, toast: null, vapid: null, loadError: null, ready: false, ring: null, call: null, small: false };
let S: State = blank;
const subs = new Set<() => void>();
export const get = () => S;
const set = (p: Partial<State>) => { S = { ...S, ...p }; subs.forEach((f) => f()); };
export const useStore = <T,>(sel: (s: State) => T) => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => sel(S));

let toastT = 0;
export const toast = (t: string) => { clearTimeout(toastT); set({ toast: t }); toastT = window.setTimeout(() => set({ toast: null }), 4000); };
export const guard = async <T,>(p: Promise<T>): Promise<T | undefined> => { try { return await p; } catch (e) { if ((e as ApiError).code !== "cancelled") toast(words(e)); return undefined; } };

// ------------------------------------------------------------------ helpers
export const isSelf = (c: Chat) => c.kind === "direct" && (c.self ?? c.members.every((m) => m.u === S.me));
/** The other person, or nobody when their account was deleted. */
export const other = (c: Chat): Member | undefined => S.members[(c.members.find((m) => m.u !== S.me) ?? (isSelf(c) ? c.members[0] : undefined))?.u ?? ""];
export const title = (c: Chat) => (c.kind === "group" ? c.name || "Group" : isSelf(c) ? "Notes to yourself" : other(c)?.name || "Deleted account");
export const photo = (c: Chat) => (c.kind === "group" ? c.avatar : other(c)?.avatar) ?? null;
export const nameOf = (u: string) => (u === S.me ? "You" : S.members[u]?.name ?? "Deleted account");
export const mine = (c: Chat) => c.members.find((m) => m.u === S.me);
/** The real name, also for yourself. Used for the letter in a picture. */
export const realName = (u: string) => S.members[u]?.name ?? "?";
/** 0 sent, 1 delivered to everyone, 2 read by everyone */
export const ticks = (c: Chat, m: Msg) => { const o = c.members.filter((x) => x.u !== S.me); if (!o.length || o.every((x) => x.read >= m.id)) return 2; return o.every((x) => x.got >= m.id) ? 1 : 0; };

// ------------------------------------------------------------ live messages
const visible = () => document.visibilityState === "visible";
/** How far this device's clock is from the server's. */
let skew = 0;
export const now = () => Date.now() + skew;
const RING = 46_000; let ringT = 0;
/** Starts, updates or stops ringing on this device. */
function phone(m: Msg) {
  const f = m.file as unknown as CallInfo | null, mineNow = S.call?.msg?.id === m.id;
  if (mineNow) set({ call: { ...S.call!, msg: m } });
  const left = m.at + RING - now(), rings = !m.deleted && !!f && f.state === "ringing" && m.sender !== S.me && !f.in.includes(S.me) && !f.no.includes(S.me) && left > 0 && !mineNow;
  if (rings) { if (S.ring?.id !== m.id || S.ring.rev < m.rev) set({ ring: m }); clearTimeout(ringT); ringT = window.setTimeout(() => set({ ring: null }), left); }
  else if (S.ring?.id === m.id) { clearTimeout(ringT); set({ ring: null }); hush(m.chat); }
}
/** Takes the "incoming call" notification away. */
const hush = (chat: string) => navigator.serviceWorker?.getRegistration().then((r) => r?.getNotifications({ tag: `call-${chat}` })).then((l) => l?.forEach((n) => n.close())).catch(() => {});

function apply(m: Msg) {
  if (m.kind === "call") phone(m);
  const c = S.chats[m.chat], list = S.msgs[m.chat];
  const patch: Partial<State> = {};
  if (list) {
    const i = list.findIndex((x) => x.id === m.id);
    if (i >= 0) { if (list[i].rev <= m.rev) { const n = list.slice(); n[i] = m; patch.msgs = { ...S.msgs, [m.chat]: n }; } }
    else if (!list.length || m.id > list[0].id || S.end[m.chat]) patch.msgs = { ...S.msgs, [m.chat]: [...list, m].sort((a, b) => a.id - b.id) };
    // Quoted replies must not keep showing the text of a deleted message.
    if (m.deleted) { const l = patch.msgs?.[m.chat] ?? list; if (l.some((x) => x.reply?.id === m.id)) patch.msgs = { ...S.msgs, [m.chat]: l.map((x) => (x.reply?.id === m.id ? { ...x, reply: { ...x.reply!, body: "", deleted: true } } : x)) }; }
  }
  if (c) {
    const isNew = !c.last || m.id > c.last.id;
    const counts = isNew && m.sender !== S.me && m.kind !== "system" && m.kind !== "call" && !m.deleted && m.id > (mine(c)?.read ?? 0);
    if (isNew || m.id === c.last!.id) patch.chats = { ...S.chats, [c.id]: { ...c, last: m, unread: c.unread + (counts ? 1 : 0) } };
  }
  if (m.sender === S.me && S.pending.some((p) => p.cid === m.cid)) { patch.pending = S.pending.filter((p) => p.cid !== m.cid); saveOutbox(patch.pending); }
  const ty = S.typing[m.chat];
  if (ty?.[m.sender]) { const { [m.sender]: _, ...rest } = ty; patch.typing = { ...S.typing, [m.chat]: rest }; }
  set(patch);
}

let gotT = 0;
const ackSoon = () => { clearTimeout(gotT); gotT = window.setTimeout(() => rpc("mark").catch(() => {}), 400); };

function onEvent(ev: string, p: any) {
  switch (ev) {
    case "msg": apply(p); if (p.sender !== S.me) ackSoon(); break;
    case "chat": set({ chats: { ...S.chats, [p.id]: p } }); break;
    case "member": set({ members: { ...S.members, [p.id]: p } }); break;
    case "tick": {
      const c = S.chats[p.chat]; if (!c) return;
      const members = c.members.map((m) => (m.u === p.u ? { ...m, read: Math.max(m.read, p.read), got: Math.max(m.got, p.got) } : m));
      set({ chats: { ...S.chats, [c.id]: { ...c, members, unread: p.u === S.me && c.last && p.read >= c.last.id ? 0 : c.unread } } });
      break;
    }
    case "typing": set({ typing: { ...S.typing, [p.chat]: { ...S.typing[p.chat], [p.u]: { what: p.what, until: Date.now() + 5000 } } } }); setTimeout(sweep, 5100); break;
    case "hide": dropMsg(p.chat, p.id); refreshSoon(); break;
    case "cleared": set({ msgs: { ...S.msgs, [p.chat]: [] }, end: { ...S.end, [p.chat]: true } }); break;
    case "refresh": set({ msgs: {}, end: {} }); resync().then(() => { if (S.active) return loadMore(S.active, true); }).catch(() => {}); break;
    case "gone": dropChat(p.chat); break;
    case "kicked": signOut(); break;
  }
}
const sweep = () => { const t: State["typing"] = {}; for (const c in S.typing) { const e = Object.entries(S.typing[c]).filter(([, v]) => v.until > Date.now()); if (e.length) t[c] = Object.fromEntries(e); } set({ typing: t }); };
const dropMsg = (chat: string, id: number) => { const l = S.msgs[chat]; if (l) set({ msgs: { ...S.msgs, [chat]: l.filter((m) => m.id !== id) } }); };
const dropChat = (id: string) => { const { [id]: _, ...chats } = S.chats; const { [id]: __, ...msgs } = S.msgs; set({ chats, msgs, active: S.active === id ? null : S.active }); };

let refT = 0;
const refreshSoon = () => { clearTimeout(refT); refT = window.setTimeout(() => resync(), 300); };

// ------------------------------------------------------------- connection
let ch: RealtimeChannel | null = null, rev = 0, syncing: Promise<void> | null = null, again = false, lastSync = 0;

/** Fetches the truth from the server. Runs on start, on every reconnect and when the app comes back to the front. */
export function resync(): Promise<void> {
  if (syncing) { again = true; return syncing; }
  syncing = (async () => {
    do {
      again = false;
      const b = await rpc("boot");
      const chats: Record<string, Chat> = Object.fromEntries(b.chats.map((c: Chat) => [c.id, c]));
      const members = Object.fromEntries(b.members.map((m: Member) => [m.id, m]));
      if (rev && Object.keys(S.msgs).length) {
        const r = await rpc("sync", { p_rev: Math.max(0, rev - 50) });
        if (r.more) { const a = S.active; set({ msgs: {}, end: {} }); if (a && chats[a]) await loadMore(a, true); }
        else (r.messages as Msg[]).forEach(apply);
      }
      rev = b.rev; lastSync = Date.now(); if (b.now) skew = b.now - Date.now();
      // Messages that arrived while the list was on its way are newer than the list.
      for (const id in chats) { const l = S.chats[id]?.last; if (l && (!chats[id].last || l.id > chats[id].last!.id)) chats[id] = { ...chats[id], last: l, unread: Math.max(chats[id].unread, S.chats[id].unread) }; }
      set({ phase: "in", me: b.me, members, chats, vapid: b.vapid, ready: !!b.now, loadError: null, active: S.active && chats[S.active] ? S.active : null });
      if (b.ringing) phone(b.ringing); else if (S.ring) set({ ring: null });
      if (Object.values(chats).some((c) => c.last && c.last.id > (mine(c)?.got ?? 0))) ackSoon();
    } while (again);
  })().finally(() => { syncing = null; });
  return syncing;
}

async function connect(uid: string) {
  if (ch) await supa.removeChannel(ch);
  await supa.realtime.setAuth();
  ch = supa.channel(`user:${uid}`, { config: { private: true } });
  ch.on("broadcast", { event: "*" }, (m: any) => onEvent(m.event, m.payload));
  ch.subscribe((s) => {
    const live = s === "SUBSCRIBED";
    if (live !== S.live) set({ live });
    if (live) { resync().catch(() => {}); flush(); }
  });
}

let started = "";
export async function start() {
  supa.auth.onAuthStateChange((ev, s) => { if (ev === "SIGNED_OUT") { started = ""; reset(); } else if (s && s.user.id !== started) { started = s.user.id; setTimeout(() => enter(s.user.id), 0); } else if (!s && ev === "INITIAL_SESSION") set({ phase: "out" }); });
  const wake = () => { if (S.phase !== "in" || !visible()) return; if (Date.now() - lastSync > 5000) resync().catch(() => {}); beat(); flush(); };
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  window.addEventListener("focus", wake);
  setInterval(() => { if (S.phase !== "in") return; if (visible()) beat(); }, 25_000);
  // If the live connection is down, keep checking so messages still arrive.
  setInterval(() => { if (S.phase === "in" && !S.live && visible()) { resync().catch(() => {}); flush(); } }, 10_000);
  navigator.serviceWorker?.addEventListener("message", (e) => e.data?.open && openChat(e.data.open));
}
const beat = () => rpc("presence").catch(() => {});

async function enter(uid: string) {
  set({ phase: "loading", me: uid });
  loadOutbox(uid);
  for (;;) {
    if (started !== uid) return;
    try { await resync(); break; } catch (e) {
      if ((e as ApiError).code === "not_a_member") { toast(words(e)); return signOut(); }
      set({ loadError: words(e) }); await new Promise((r) => setTimeout(r, 4000));
    }
  }
  const m = /^#c=([0-9a-f-]{36})$/.exec(location.hash); if (m && S.chats[m[1]]) openChat(m[1]);
  history.replaceState(null, "", location.pathname);
  connect(uid); flush();
}
function reset() { if (ch) supa.removeChannel(ch); ch = null; rev = 0; S = { ...blank, phase: "out", toast: S.toast }; subs.forEach((f) => f()); }
export async function signOut() {
  if (S.me) localStorage.removeItem(`outbox:${S.me}`);
  try { const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription(); if (sub) { await rpc("drop_push", { p_endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); } } catch { /* notifications were never on */ }
  await supa.auth.signOut({ scope: "local" }).catch(() => {});
}

// ------------------------------------------------------------------ actions
export function openChat(id: string | null) {
  if (id && !S.chats[id]) return;
  set({ active: id });
  if (id && !S.msgs[id]) guard(loadMore(id));
}
const loading = new Set<string>();
export async function loadMore(id: string, fresh = false) {
  if (loading.has(id) || (S.end[id] && !fresh)) return;
  loading.add(id);
  try {
    const cur = fresh ? undefined : S.msgs[id];
    const page = await rpc<Msg[]>("list_messages", { p_chat: id, p_before: cur?.[0]?.id ?? null, p_limit: 50 });
    const have = new Map<number, Msg>();
    for (const m of [...page, ...(S.msgs[id] ?? [])]) { const o = have.get(m.id); if (!o || o.rev <= m.rev) have.set(m.id, m); }
    set({ msgs: { ...S.msgs, [id]: [...have.values()].sort((a, b) => a.id - b.id) }, end: { ...S.end, [id]: page.length < 50 } });
  } finally { loading.delete(id); }
}
/** Loads back until a given message is on screen. */
export async function loadUntil(chat: string, id: number) {
  for (let i = 0; i < 40; i++) { const l = S.msgs[chat]; if (l && (l.some((m) => m.id === id) || S.end[chat] || (l[0] && l[0].id < id))) break; await loadMore(chat); }
  return !!S.msgs[chat]?.some((m) => m.id === id);
}

const marked: Record<string, number> = {};
export function markRead(id: string) {
  const c = S.chats[id]; const last = c?.last?.id ?? 0;
  if (!c || !visible() || last <= Math.max(mine(c)?.read ?? 0, marked[id] ?? 0)) return;
  marked[id] = last;
  set({ chats: { ...S.chats, [id]: { ...c, unread: 0 } } });
  rpc("mark", { p_chat: id, p_read: last }).catch(() => { delete marked[id]; });
}
let typedAt = 0;
export const sayTyping = (chat: string, what = "typing") => { if (Date.now() - typedAt > 3000) { typedAt = Date.now(); rpc("typing", { p_chat: chat, p_what: what }).catch(() => {}); } };

const queued = (k: Kind) => k === "text" || CARDS.includes(k);
// Text that has not been sent yet survives a reload.
const saveOutbox = (p: Pending[]) => { try { localStorage.setItem(`outbox:${S.me}`, JSON.stringify(p.filter((x) => queued(x.kind)))); } catch { /* storage is full */ } };
const loadOutbox = (uid: string) => { try { set({ pending: (JSON.parse(localStorage.getItem(`outbox:${uid}`) || "[]") as Pending[]).map((p) => ({ ...p, state: p.state })) }); } catch { /* nothing saved */ } };
const patchPending = (cid: string, p: Partial<Pending> | null) => { const n = p ? S.pending.map((x) => (x.cid === cid ? { ...x, ...p } : x)) : S.pending.filter((x) => x.cid !== cid); saveOutbox(n); set({ pending: n }); };

async function deliver(p: Pending) {
  const m = await rpc<Msg>("send_message", { p_chat: p.chat, p_client: p.cid, p_kind: p.kind, p_body: p.body, p_file: p.file, p_reply: p.reply?.id ?? null, p_fwd: p.fwd });
  apply(m); patchPending(p.cid, null);
  if (S.chats[p.chat]?.members.length > 1) gate("push", { id: m.id }).catch(() => {});
}
let flushing = false, flushT = 0;
/** Sends waiting text in order, one at a time, and keeps trying while offline. */
export async function flush() {
  if (flushing) return;
  flushing = true; clearTimeout(flushT);
  try {
    for (let p; (p = S.pending.find((x) => x.state === "sending" && queued(x.kind))); ) {
      try { await deliver(p); } catch (e) {
        if ((e as ApiError).retry) { flushT = window.setTimeout(flush, 3000); break; }
        patchPending(p.cid, { state: "failed", error: words(e) });
      }
    }
  } finally { flushing = false; }
}
export function sendText(chat: string, body: string, reply: Reply | null, fwd = false) {
  const p: Pending = { cid: crypto.randomUUID(), chat, kind: "text", body, file: null, reply, fwd, at: Date.now(), state: "sending" };
  set({ pending: [...S.pending, p] }); saveOutbox(S.pending); flush();
}

export function sendCard(chat: string, kind: "location" | "contact" | "poll" | "event", body: string, card: Card, reply: Reply | null = null) {
  const p: Pending = { cid: crypto.randomUUID(), chat, kind, body, file: card as any, reply, fwd: false, at: Date.now(), state: "sending" };
  set({ pending: [...S.pending, p] }); saveOutbox(S.pending); flush();
}
export const vote = async (m: Msg, choice: number[]) => apply(await rpc("vote", { p_id: m.id, p_choice: choice }));

const jobs = new Map<string, { prep: Prepared; up?: Upload; info?: FileInfo }>();
export function sendFile(chat: string, prep: Prepared, body: string, reply: Reply | null) {
  const cid = crypto.randomUUID();
  jobs.set(cid, { prep });
  set({ pending: [...S.pending, { cid, chat, kind: prep.kind, body, file: { name: prep.name, size: prep.blob.size, mime: prep.blob.type, ...prep.meta }, reply, fwd: false, at: Date.now(), state: "sending", progress: 0, preview: prep.preview }] });
  runFile(cid);
}
async function runFile(cid: string) {
  const job = jobs.get(cid), p = S.pending.find((x) => x.cid === cid);
  if (!job || !p) return;
  try {
    if (!job.info) {
      const big = job.prep.blob.size > CHAT_MAX;
      job.up = upload(job.prep.blob, job.prep.name, big ? "link" : "chat", (n) => patchPending(cid, { progress: n }), 7);
      const r = await job.up.promise;
      job.info = { id: r.id, name: job.prep.name, size: job.prep.blob.size, mime: job.prep.blob.type || "application/octet-stream", ...job.prep.meta, ...(r.expires ? { exp: r.expires } : {}) };
    }
    for (let i = 0; ; i++) try { await deliver({ ...S.pending.find((x) => x.cid === cid)!, file: job.info }); break; } catch (e) { if (!(e as ApiError).retry || i > 30) throw e; await new Promise((r) => setTimeout(r, 3000)); }
    jobs.delete(cid);
  } catch (e) { if ((e as ApiError).code === "cancelled") { jobs.delete(cid); patchPending(cid, null); } else patchPending(cid, { state: "failed", error: words(e) }); }
}
export function retry(cid: string) { const p = S.pending.find((x) => x.cid === cid); patchPending(cid, { state: "sending", error: undefined }); if (p && queued(p.kind)) flush(); else runFile(cid); }
export function discard(cid: string) {
  const j = jobs.get(cid);
  if (j?.up && !j.info) j.up.cancel();
  if (j?.info) filesApi(`files/${j.info.id}`, { method: "DELETE" }).catch(() => {});
  jobs.delete(cid); patchPending(cid, null);
}

export async function forward(m: Msg, chats: string[]) {
  for (const c of chats) {
    if (m.kind === "text") sendText(c, m.body, null, true);
    else if (CARDS.includes(m.kind)) sendCard(c, m.kind as "poll", m.body, m.file as unknown as Poll);
    else await deliver({ cid: crypto.randomUUID(), chat: c, kind: m.kind, body: m.body, file: m.file, reply: null, fwd: true, at: Date.now(), state: "sending" });
  }
}
export const react = async (m: Msg, e: string) => { const had = m.reactions.some((r) => r.u === S.me && r.e === e); apply(await rpc("react", { p_id: m.id, p_emoji: had ? "" : e })); };
export const edit = async (m: Msg, body: string) => apply(await rpc("edit_message", { p_id: m.id, p_body: body }));
export async function remove(m: Msg, all: boolean) {
  const file = await rpc<string | null>("delete_message", { p_id: m.id, p_all: all });
  if (!all) { dropMsg(m.chat, m.id); refreshSoon(); }
  if (file) filesApi(`files/${file}`, { method: "DELETE" }).catch(() => {});
}
export async function startDirect(u: string) { const c = await rpc<Chat>("start_direct", { p_user: u }); set({ chats: { ...S.chats, [c.id]: c } }); openChat(c.id); }
export async function createGroup(name: string, users: string[], avatar: string | null) { const c = await rpc<Chat>("create_group", { p_name: name, p_users: users, p_avatar: avatar }); set({ chats: { ...S.chats, [c.id]: c } }); openChat(c.id); }
export async function saveProfile(name: string, about: string, avatar: string | null) { const m = await rpc<Member>("update_profile", { p_name: name, p_about: about, p_avatar: avatar }); set({ members: { ...S.members, [m.id]: m } }); }

// -------------------------------------------------------------------- calls
export function startCall(chat: string, video: boolean) { if (S.call) { set({ small: false }); return; } set({ call: { key: Date.now(), chat, video, out: true, msg: null }, small: false }); }
export function takeCall(m: Msg) { const f = m.file as unknown as CallInfo; clearTimeout(ringT); hush(m.chat); hang.up?.(); set({ ring: null, call: null, small: false }); setTimeout(() => { set({ call: { key: Date.now(), chat: m.chat, video: f.video, out: false, msg: m } }); openChat(m.chat); }, 0); }
/** How the call on screen is hung up, so that another one can be taken. */
export const hang: { up: (() => void) | null } = { up: null };
export function refuseCall(m: Msg) { clearTimeout(ringT); set({ ring: null }); hush(m.chat); rpc<Msg>("call_decline", { p_id: m.id }).then(apply).catch(() => {}); }
export const callMsg = (m: Msg) => { if (S.call) set({ call: { ...S.call, msg: m } }); apply(m); };
export const callDo = async (fn: "call_answer" | "call_end", id: number) => { const m = await rpc<Msg>(fn, { p_id: id }); apply(m); return m; };
export const closeCall = (key: number) => { if (S.call?.key === key) set({ call: null, small: false }); };
export const shrinkCall = (small: boolean) => set({ small });

/** For the person who manages Hearth. The account goes first, then the files nobody uses any more. */
export async function deleteAccount(u: string, wipe: boolean) {
  const r = await rpc<{ keep: string[] }>("delete_member", { p_user: u, p_wipe: wipe });
  await resync().catch(() => {});
  await filesApi(`members/${u}`, { method: "DELETE", body: { keep: r.keep } });
}

export async function enablePush(): Promise<boolean> {
  const reg = await navigator.serviceWorker?.ready;
  if (!reg?.pushManager) return false;
  if ((await Notification.requestPermission()) !== "granted") return false;
  const key = S.vapid || (await gate("vapid")).key;
  const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const old = await reg.pushManager.getSubscription();
  const sub = old ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw }));
  const j = sub.toJSON();
  await rpc("save_push", { p_endpoint: sub.endpoint, p_p256dh: j.keys!.p256dh, p_auth: j.keys!.auth });
  return true;
}
