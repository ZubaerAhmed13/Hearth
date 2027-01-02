import { useSyncExternalStore } from "react";
import { inApp, send } from "./app";
import { phoneOff, phonePush, pushOn } from "./phone";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { ApiError, dropPass, filePass, filesApi, gate, hooks, rpc, supa, words } from "./api";
import { type FileInfo, type LinkInfo, type Prepared, type Upload, CHAT_MAX, upload } from "./files";
import { type Look, type Prefs, paint } from "./look";
import { ding } from "./sound";

export type Member = { id: string; username: string; name: string; about: string; avatar: string | null; owner: boolean; disabled: boolean; /** No longer in the same circle: only the name is known. */ out?: boolean; circles?: string[]; perms?: string[]; code?: boolean };
export type Circle = { id: string; name: string };
export type Kind = "text" | "image" | "video" | "audio" | "file" | "system" | "call" | "location" | "contact" | "poll" | "event";
export type CallInfo = { room: string; video: boolean; state: "ringing" | "live" | "ended" | "missed" | "declined"; in: string[]; no: string[]; t0?: number; dur?: number };
export type Place = { lat: number; lng: number; near?: number };
export type Contact = { user?: string; tel?: string[] };
export type Poll = { opts: string[]; multi?: boolean };
export type Event_ = { start: number; place?: string; note?: string };
type Card = Place | Contact | Poll | Event_;
const CARDS = ["location", "contact", "poll", "event"];
export type Reply = { id: number; sender: string; kind: Kind; body: string; deleted: boolean; fname?: string; dur?: number | null };
export type Msg = { id: number; chat: string; sender: string; cid: string; kind: Kind; body: string; file: FileInfo | null; reply: Reply | null; fwd: boolean; at: number; edited: boolean; deleted: boolean; rev: number; reactions: { u: string; e: string }[]; votes?: { u: string; c: number[] }[]; exp?: number | null; opened?: string[] | null };
export type Chat = { id: string; kind: "direct" | "group"; name: string | null; avatar: string | null; created: number; self?: boolean; muted: boolean; pinned: boolean; archived?: boolean; fav?: boolean; marked?: boolean; locked?: boolean; look?: Look; ttl?: number; about?: string; announce?: boolean; pins?: Msg[]; shut?: boolean; members: { u: string; role: "admin" | "member"; read: number; got: number }[]; last: Msg | null; unread: number };
export type Pending = { cid: string; chat: string; kind: Kind; body: string; file: Partial<FileInfo> | null; reply: Reply | null; fwd: boolean; at: number; state: "sending" | "failed"; error?: string; progress?: number; preview?: string };

export type State = {
  phase: "loading" | "out" | "code" | "in"; me: string; members: Record<string, Member>; chats: Record<string, Chat>;
  msgs: Record<string, Msg[]>; end: Record<string, boolean>; pending: Pending[]; typing: Record<string, Record<string, { what: string; until: number }>>;
  live: boolean; active: string | null; toast: { t: string; act?: string; go?: () => void } | null; vapid: string | null; loadError: string | null;
  /** The database knows calls, polls, events and deleting accounts. */
  ready: boolean;
  /** It also knows lists, archive, stars, pins, disappearing messages and privacy. */
  plus: boolean; prefs: Prefs; privacy: { seen: boolean; read: boolean }; stars: Record<number, true>;
  /** It knows circles and two-step verification. Circles are only sent to the person who manages Hearth. */
  /** It can make backups. */ saves: boolean;
  safe: boolean; circles: Circle[]; session: string; /** Goes up when the pass for photos was renewed. */ pass: number; /** A new sign-in to this account on another device. */ alert: string | null;
  /** Chats or messages that are picked, the part of the chat list that is open, and whether locked chats may be shown. */
  sel: { kind: "chat" | "msg"; ids: string[]; at?: { x: number; y: number } } | null; goto: number | null; folder: "" | "archived" | "locked"; unlocked: boolean;
  /** Someone is calling me, and the call I am in. */
  ring: Msg | null; call: Ongoing | null; /** A second call that waits. */ held: Ongoing | null; small: boolean;
  /** The database knows planned meetings and the list of calls. The number goes up when a meeting changed. */
  meets: boolean; meetAt: number; soon: Soon | null;
  /** The database knows invitations to games. */
  games: boolean; gameAt: number; gameCall: GameCall | null; /** The game on the screen. */ game: import("../games/Games").Open | null; /** What another app handed over, until a chat is picked. */ shared: { text: string; files: { id: string; name: string; size: number; mime: string }[] } | null;
};
export type Ongoing = { key: number; chat: string; video: boolean; out: boolean; msg: Msg | null };
export type Soon = { kind: "invite" | "changed" | "cancelled" | "now" | "soon"; room: string; title: string; from: string; next: number | null };
export type GameCall = { kind: "call" | "soon"; id: string; game: string; from: string; at: number | null };
const blank: State = { phase: "loading", me: "", members: {}, chats: {}, msgs: {}, end: {}, pending: [], typing: {}, live: false, active: null, toast: null, vapid: null, loadError: null, ready: false, plus: false, prefs: {}, privacy: { seen: true, read: true }, stars: {}, saves: false, safe: false, circles: [], session: "", pass: 0, alert: null, sel: null, goto: null, folder: "", unlocked: false, ring: null, call: null, held: null, small: false, meets: false, meetAt: 0, soon: null, games: false, gameAt: 0, gameCall: null, game: null, shared: null };
let S: State = blank;
const subs = new Set<() => void>();
export const get = () => S;
/** Calls back after every change. */
export const watch = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const set = (p: Partial<State>) => { S = { ...S, ...p }; subs.forEach((f) => f()); };
export const useStore = <T,>(sel: (s: State) => T) => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => sel(S));

let toastT = 0;
export const toast = (t: string, act?: string, go?: () => void) => { clearTimeout(toastT); set({ toast: { t, act, go } }); toastT = window.setTimeout(() => set({ toast: null }), act ? 6000 : Math.max(2200, t.length * 70)); };
export const closeToast = () => set({ toast: null });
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
  const f = m.file as unknown as CallInfo | null, mineNow = S.call?.msg?.id === m.id || S.held?.msg?.id === m.id;
  if (S.call?.msg?.id === m.id) set({ call: { ...S.call, msg: m } }); else if (S.held?.msg?.id === m.id) set({ held: { ...S.held, msg: m } });
  const left = m.at + RING - now(), rings = !m.deleted && !!f && f.state === "ringing" && m.sender !== S.me && !f.in.includes(S.me) && !f.no.includes(S.me) && left > 0 && !mineNow;
  if (rings) { if (S.ring?.id !== m.id || S.ring.rev < m.rev) set({ ring: m }); clearTimeout(ringT); ringT = window.setTimeout(() => set({ ring: null }), left); }
  else if (S.ring?.id === m.id) { clearTimeout(ringT); set({ ring: null }); hush(m.chat); }
}
/** Takes the "incoming call" notification away. */
const hush = (chat: string) => inApp ? send("hush", { chat }) : navigator.serviceWorker?.getRegistration().then((r) => r?.getNotifications({ tag: `call-${chat}` })).then((l) => l?.forEach((n) => n.close())).catch(() => {});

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
    const pins = m.deleted ? c.pins?.filter((x) => x.id !== m.id) : c.pins?.map((x) => (x.id === m.id ? m : x));
    if (isNew || m.id === c.last!.id) patch.chats = { ...S.chats, [c.id]: { ...c, pins, last: m, unread: c.unread + (counts ? 1 : 0) } };
    else if (c.pins?.some((x) => x.id === m.id)) patch.chats = { ...S.chats, [c.id]: { ...c, pins } };
  }
  if (m.sender === S.me && S.pending.some((p) => p.cid === m.cid)) { patch.pending = S.pending.filter((p) => p.cid !== m.cid); saveOutbox(patch.pending); }
  const ty = S.typing[m.chat];
  if (ty?.[m.sender]) { const { [m.sender]: _, ...rest } = ty; patch.typing = { ...S.typing, [m.chat]: rest }; }
  set(patch);
}

/** The sounds of a chat: its own, then those of its list, then the ones for the whole app. */
export function soundOf(chat: string) {
  const l = S.chats[chat]?.look ?? {}, g = S.prefs.lists?.find((x) => x.chats.includes(chat) && (x.t || x.r));
  return { tone: l.t || g?.t || S.prefs.tone, ring: l.r || g?.r || S.prefs.ring };
}
/** The colour of a chat, in the same order. */
export const colourOf = (c: Chat) => c.look?.c || S.prefs.lists?.find((x) => x.c && x.chats.includes(c.id))?.c || "";
function heard(m: Msg) {
  const c = S.chats[m.chat]; if (!c || c.muted || c.archived || S.prefs.quiet || S.call || m.kind === "system" || m.kind === "call") return;
  if (!visible() && (inApp ? pushOn() : "Notification" in window && Notification.permission === "granted")) return; // the phone makes its own sound then
  ding(soundOf(m.chat).tone, visible() && S.active === m.chat);
}

let gotT = 0;
const ackSoon = () => { clearTimeout(gotT); gotT = window.setTimeout(() => rpc("mark").catch(() => {}), 400); };

function onEvent(ev: string, p: any) {
  switch (ev) {
    case "msg": { const fresh = p.sender !== S.me && !p.deleted && p.id > (S.chats[p.chat]?.last?.id ?? 0); apply(p); if (p.sender !== S.me) ackSoon(); if (fresh) heard(p); break; }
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
    case "prefs": set({ prefs: p }); paint(p); break;
    case "privacy": set({ privacy: p }); break;
    case "stars": setStars(p.ids, p.on); break;
    case "signin": if (p.session !== S.session) set({ alert: p.agent || "" }); break;
    case "out": if (p.sessions?.includes(S.session)) { toast("You were signed out on this device."); signOut(); } break;
    case "meet": set({ meetAt: S.meetAt + 1, ...(["invite", "changed", "cancelled", "now", "soon"].includes(p.kind) ? { soon: p } : S.soon?.room === p.room && p.kind === "gone" ? { soon: null } : {}) }); break;
    case "drop": dispatchEvent(new Event("drop")); toast("A guest has sent you a file"); break;
    case "game": set({ gameAt: S.gameAt + 1, gameCall: S.game && "id" in S.game && S.game.id === p.id ? null : p }); break;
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
      for (const id in chats) { const l = S.chats[id]?.last; if (l && !(l.exp && l.exp <= now()) && (!chats[id].last || l.id > chats[id].last!.id)) chats[id] = { ...chats[id], last: l, unread: Math.max(chats[id].unread, S.chats[id].unread) }; }
      set({ phase: "in", me: b.me, members, chats, vapid: b.vapid, ready: !!b.now, plus: b.v >= 3, ...(b.v >= 3 ? { prefs: b.prefs, privacy: b.privacy, stars: Object.fromEntries(b.stars.map((x: number) => [x, true])) } : {}), safe: b.v >= 4, meets: b.v >= 5, games: b.v >= 6, saves: b.v >= 8, meetAt: S.meetAt + 1, circles: b.circles ?? [], session: b.session ?? "", loadError: null, active: S.active && chats[S.active] ? S.active : null });
      if (b.v >= 3) paint(b.prefs);
      if (b.fresh) gate("signin").catch(() => {});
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
  supa.auth.onAuthStateChange((ev, s) => { if (ev === "SIGNED_OUT") { started = ""; reset(); } else if (s && s.user.id !== started) { started = s.user.id; setTimeout(() => enter(s.user.id), 0); } else if (s && (ev === "TOKEN_REFRESHED" || ev === "MFA_CHALLENGE_VERIFIED")) setTimeout(renew, 0); else if (!s && ev === "INITIAL_SESSION") set({ phase: "out" }); });
  const wake = () => { if (S.phase !== "in" || !visible()) return; if (Date.now() - lastSync > 5000) resync().catch(() => {}); beat(); flush(); };
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
  window.addEventListener("focus", wake);
  setInterval(() => { if (S.phase !== "in") return; if (visible()) beat(); }, 25_000);
  setInterval(expire, 5000);
  // Locked chats lock again when Hearth has been out of sight for a moment.
  let hid = 0; document.addEventListener("visibilitychange", () => { if (!visible()) hid = window.setTimeout(lock, 20_000); else clearTimeout(hid); });
  // If the live connection is down, keep checking so messages still arrive.
  setInterval(() => { if (S.phase === "in" && !S.live && visible()) { resync().catch(() => {}); flush(); } }, 10_000);
  navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.files) dispatchEvent(new Event("gofiles")); else if (e.data?.open) openChat(e.data.open); else if (/^[A-Za-z0-9_-]{22}$/.test(e.data?.game ?? "")) set({ game: { id: e.data.game } }); });
}
/** Messages whose time is over leave the screen at once. The server deletes them as well. */
function expire() {
  if (S.phase !== "in") return; const t = now(), dead = (m: Msg | null | undefined) => !!m?.exp && m.exp <= t; let msgs = S.msgs, hit = false;
  for (const id in msgs) if (msgs[id].some(dead)) { msgs = { ...msgs, [id]: msgs[id].filter((m) => !dead(m)) }; hit = true; }
  if (Object.values(S.chats).some((c) => dead(c.last) || c.pins?.some(dead))) { hit = true; refreshSoon(); }
  if (hit) set({ msgs });
}
const beat = () => rpc("presence").catch(() => {});

hooks.needCode = () => { if (S.phase === "in") set({ phase: "code" }); };
/** After a new token: photos need it too, and so does the live connection. */
export async function renew() { await supa.realtime.setAuth().catch(() => {}); if (await filePass()) set({ pass: S.pass + 1 }); }
export const closeAlert = () => set({ alert: null });
/** The code was right, so everything can be opened now. */
export const codeDone = () => enter(started);

async function enter(uid: string) {
  set({ phase: "loading", me: uid });
  const pass = filePass();
  loadOutbox(uid);
  for (;;) {
    if (started !== uid) return;
    try { await resync(); break; } catch (e) {
      if ((e as ApiError).code === "not_a_member") { toast(words(e)); return signOut(); }
      if ((e as ApiError).code === "need_code") return set({ phase: "code" }); if ((e as ApiError).code === "signed_out") return;
      set({ loadError: words(e) }); await new Promise((r) => setTimeout(r, 4000));
    }
  }
  pass.then(async (ok) => { if (!ok && await filePass()) set({ pass: S.pass + 1 }); });
  const m = /^#c=([0-9a-f-]{36})$/.exec(location.hash); if (m && S.chats[m[1]]) openChat(m[1]); const gm = /^#g=([A-Za-z0-9_-]{22})$/.exec(location.hash); if (gm) set({ game: { id: gm[1] } });
  history.replaceState(null, "", location.pathname);
  connect(uid); flush();
}
function reset() { if (ch) supa.removeChannel(ch); ch = null; rev = 0; S = { ...blank, phase: "out", toast: S.toast }; paint({}); subs.forEach((f) => f()); }
export async function signOut() {
  if (S.me) localStorage.removeItem(`outbox:${S.me}`);
  if (inApp) await phoneOff(); else try { const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription(); if (sub) { await rpc("drop_push", { p_endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); } } catch { /* notifications were never on */ }
  await dropPass(); await supa.auth.signOut({ scope: "local" }).catch(() => {});
}

// ------------------------------------------------------------------ actions
export function openChat(id: string | null) {
  if (id && !S.chats[id]) return; if (id && inApp) send("hush", { chat: id });
  set({ active: id, sel: S.sel?.kind === "msg" ? null : S.sel });
  if (id && !S.msgs[id]) guard(loadMore(id));
}
/** Opens a chat at one message. */
export function jumpTo(m: Msg) { openChat(m.chat); set({ goto: m.id }); }
export const arrived = () => set({ goto: null });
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
  if (c?.marked && visible()) { set({ chats: { ...S.chats, [id]: { ...c, marked: false } } }); guard(rpc("chat_set", { p_chats: [id], p: { marked: false } })); }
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

/** A message that asks somebody to play: the words, the link, the game, and "cup" for a tournament. */
export const DARE = /^([^\n]{1,160})\n(https?:\/\/[^\s/]+\/g\/([A-Za-z0-9_-]{22}))#dare=([a-z]{2,20})(\.cup)?$/;
/** The words of it alone, also where the rest was cut off. */
export const noLink = (body: string) => body.replace(/\nhttps?:\/\/[^\s/]+\/g\/\S*$/, "");
/** Asks a whole group, in the group. */
export const darePeople = (chat: string, words: string, id: string, game: string) => sendText(chat, `${words}\n${location.origin}/g/${id}#dare=${game}`, null);
/** Writes it into the chat with each of them. The chats are made if there are none yet, but not opened. */
export async function sendDare(users: string[], words: string, id: string, game: string, cup = false) {
  for (const u of users) { const c = Object.values(S.chats).find((x) => x.kind === "direct" && !x.self && x.members.some((m) => m.u === u)) ?? (await rpc<Chat>("start_direct", { p_user: u })); if (!S.chats[c.id]) set({ chats: { ...S.chats, [c.id]: c } }); sendText(c.id, `${words}\n${location.origin}/g/${id}#dare=${game}${cup ? ".cup" : ""}`, null); }
}
async function deliver(p: Pending) {
  const m = await rpc<Msg>("send_message", { p_chat: p.chat, p_client: p.cid, p_kind: p.kind, p_body: p.body, p_file: p.file, p_reply: p.reply?.id ?? null, p_fwd: p.fwd });
  apply(m); patchPending(p.cid, null);
  // Somebody who is asked to play already gets the notification of the game.
  if (S.chats[p.chat]?.members.length > 1 && !(DARE.test(p.body) && !p.fwd && S.chats[p.chat].kind === "direct")) gate("push", { id: m.id }).catch(() => {});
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
export function sendText(chat: string, body: string, reply: Reply | null, fwd = false, link: LinkInfo | null = null) {
  const p: Pending = { cid: crypto.randomUUID(), chat, kind: "text", body, file: link && body.includes(link.u) ? { link } : null, reply, fwd, at: Date.now(), state: "sending" };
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
      const big = job.prep.blob.size > CHAT_MAX, ttl = S.chats[p.chat]?.ttl ?? 0;
      job.up = upload(job.prep.blob, job.prep.name, big ? "link" : "chat", (n) => patchPending(cid, { progress: n }), 7, job.prep.meta.once ? { once: true } : ttl ? { keep: ttl / 86400 + 1 } : {});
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
    if (m.kind === "text") sendText(c, m.body, null, true, m.file?.link ?? null);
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
/** Rings somebody from anywhere in the app. */
export async function callPerson(u: string, video: boolean) { const c = Object.values(S.chats).find((x) => x.kind === "direct" && !x.self && x.members.some((m) => m.u === u)) ?? (await rpc<Chat>("start_direct", { p_user: u })); if (!S.chats[c.id]) set({ chats: { ...S.chats, [c.id]: c } }); startCall(c.id, video); }
/** Answers. The call that is going on ends, or waits if `hold` is set. */
export function takeCall(m: Msg, hold = false) {
  const f = m.file as unknown as CallInfo, old = S.call; clearTimeout(ringT); hush(m.chat); if (old && !hold) hangs.get(old.key)?.();
  set({ ring: null, call: { key: Date.now(), chat: m.chat, video: f.video, out: false, msg: m }, held: hold ? old : S.held, small: false }); openChat(m.chat);
}
/** How each call is hung up. */
export const hangs = new Map<number, () => void>();
export function refuseCall(m: Msg) { clearTimeout(ringT); set({ ring: null }); hush(m.chat); rpc<Msg>("call_decline", { p_id: m.id }).then(apply).catch(() => {}); }
export const callMsg = (key: number, m: Msg) => { if (S.call?.key === key) set({ call: { ...S.call, msg: m } }); else if (S.held?.key === key) set({ held: { ...S.held, msg: m } }); apply(m); };
export const callDo = async (fn: "call_answer" | "call_end", id: number) => { const m = await rpc<Msg>(fn, { p_id: id }); apply(m); return m; };
/** When one call is over, the one that waited goes on. */
export const closeCall = (key: number) => { if (S.call?.key === key) set({ call: S.held, held: null, small: false }); else if (S.held?.key === key) set({ held: null }); };
export const swapCalls = () => { if (S.call && S.held) set({ call: S.held, held: S.call, small: false }); };
export const shrinkCall = (small: boolean) => set({ small });

/** For the person who manages Hearth. The account goes first, then the files nobody uses any more. */
export async function deleteAccount(u: string, wipe: boolean) {
  const r = await rpc<{ keep: string[] }>("delete_member", { p_user: u, p_wipe: wipe });
  await resync().catch(() => {});
  await filesApi(`members/${u}`, { method: "DELETE", body: { keep: r.keep } });
}

export async function enablePush(): Promise<boolean> {
  if (inApp) { const no = await phonePush(S.vapid || (await gate("vapid")).key, true); if (no && no !== "blocked") throw new Error(no); return !no; }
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

// ------------------------------------------------------- your own settings
const setStars = (ids: number[], on: boolean) => { const stars = { ...S.stars }; for (const i of ids) if (on) stars[i] = true; else delete stars[i]; set({ stars }); };
export async function star(ids: number[], on: boolean) { setStars(ids, on); try { await rpc("star", { p_ids: ids, p_on: on }); } catch (e) { setStars(ids, !on); toast(words(e)); } }
export const pinMsg = (m: Msg, on: boolean) => guard(rpc("pin_message", { p_id: m.id, p_on: on }));

type ChatPrefs = Partial<Pick<Chat, "muted" | "pinned" | "archived" | "fav" | "marked" | "locked" | "look">>;
/** Changes chats for you alone. The screen follows at once; if the server says no, it goes back. */
export async function setChats(ids: string[], p: ChatPrefs) {
  const was = S.chats, n = { ...S.chats }; for (const i of ids) if (n[i]) n[i] = { ...n[i], ...p }; set({ chats: n });
  try { await rpc("chat_set", { p_chats: ids, p }); } catch (e) { const back = { ...S.chats }; for (const i of ids) if (was[i]) back[i] = { ...back[i], ...Object.fromEntries(Object.keys(p).map((k) => [k, was[i][k as keyof Chat]])) }; set({ chats: back }); toast(words(e)); }
}
export async function savePrefs(p: { [K in keyof Prefs]: Prefs[K] | null }) {
  const was = S.prefs, prefs = Object.fromEntries(Object.entries({ ...was, ...p }).filter(([, v]) => v !== null && v !== undefined)) as Prefs; set({ prefs }); paint(prefs);
  try { await rpc("save_prefs", { p }); } catch (e) { set({ prefs: was }); paint(was); toast(words(e)); }
}
export async function savePrivacy(p: { seen: boolean; read: boolean }) { const was = S.privacy; set({ privacy: p }); try { await rpc("save_privacy", { p_seen: p.seen, p_read: p.read }); refreshSoon(); } catch (e) { set({ privacy: was }); toast(words(e)); } }
/** Deletes chats for you. Groups are left first if you ask for it. */
export async function deleteChats(ids: string[], leave: boolean) {
  for (const id of ids) {
    const c = S.chats[id]; if (!c) continue;
    if (S.active === id) openChat(null);
    await rpc("clear_chat", { p_chat: id });
    if (c.kind === "group" && leave) await rpc("remove_member", { p_chat: id, p_user: S.me }); else if (c.pinned || c.archived || c.fav) await rpc("chat_set", { p_chats: [id], p: { pinned: false, archived: false, fav: false } });
  }
}
/** Opens a photo, video or voice message that can be seen one time. */
export const openOnce = (m: Msg) => rpc<{ file: FileInfo; last: boolean }>("open_once", { p_id: m.id });
export const burn = (id: string) => void filesApi(`files/${id}`, { method: "DELETE" }).catch(() => {});

// -------------------------------------------------------- what is picked
let skip = 0;
const enterSel = () => { if (!history.state?.sel) history.pushState({ ...history.state, sel: 1 }, ""); };
export function pick(kind: "chat" | "msg", id: string, at?: { x: number; y: number }) {
  const s = S.sel?.kind === kind ? S.sel : null, ids = s ? (s.ids.includes(id) ? s.ids.filter((x) => x !== id) : [...s.ids, id]) : [id];
  if (!ids.length) return unpick(); set({ sel: { kind, ids, at: s ? undefined : at } }); enterSel();
}
export const setAt = (at: { x: number; y: number }) => S.sel && set({ sel: { ...S.sel, at } });
export const pickDone = () => S.sel?.at && set({ sel: { ...S.sel, at: undefined } });
export function unpick() { if (!S.sel) return; set({ sel: null }); if (history.state?.sel) { skip++; history.back(); } }
export function openFolder(f: "archived" | "locked") { set({ folder: f, sel: null }); history.pushState({ folder: 1 }, ""); }
export function closeFolder() { set({ folder: "", sel: null }); if (history.state?.folder) { skip++; history.back(); } }
export const unlock = () => set({ unlocked: true });
export const lock = () => { if (S.unlocked) set({ unlocked: false }); };
/** The phone's back button: first what is picked, then the chat, then the folder. */
export function goBack() {
  if (skip) { skip--; return; }
  if (S.call && !S.small) shrinkCall(true); else if (S.game) set({ game: null }); else if (S.sel) set({ sel: null }); else if (S.active) openChat(null); else if (S.folder) set({ folder: "" });
}
