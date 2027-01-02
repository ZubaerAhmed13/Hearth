// What the Hearth app on a phone needs from the store: notifications, calls that ring while it is closed, and files from other apps.
import { about, ask, inApp, on, send } from "./app";
import { gate, rpc } from "./api";
import { get, openChat, refuseCall, resync, set, takeCall, toast, watch } from "./store";

const AT = "app:push", kept = { get: () => { try { return localStorage.getItem(AT) ?? ""; } catch { return ""; } }, set: (v: string) => { try { if (v) localStorage.setItem(AT, v); else localStorage.removeItem(AT); } catch { /* full */ } } };
export const pushOn = () => !!kept.get();
async function keep(m: { url?: string; p256dh?: string; auth?: string }) { if (!m.url) return false; await rpc("save_push", { p_endpoint: m.url, p_p256dh: m.p256dh, p_auth: m.auth }); const old = kept.get(); if (old && old !== m.url) rpc("drop_push", { p_endpoint: old }).catch(() => {}); kept.set(m.url); return true; }
/** Turns notifications on. Says why not, if it doesn't work. */
export async function phonePush(vapid: string, question: boolean): Promise<"" | "blocked" | "missing" | "failed"> { const m = await ask("push", { on: true, vapid, ask: question }, "push", question ? 90_000 : 25_000); if (!m || m.no) return m?.no === "blocked" ? "blocked" : m?.no === "missing" || m?.no === "ACTION_REQUIRED" ? "missing" : "failed"; return (await keep(m)) ? "" : "failed"; }
export async function phoneOff() { const u = kept.get(); kept.set(""); if (u) await rpc("drop_push", { p_endpoint: u }).catch(() => {}); send("push", { on: false }); }

/** Waits until somebody is calling in this chat. */
const ringing = (chat: string) => new Promise<ReturnType<typeof get>["ring"]>((ok) => { const look = () => { const r = get().ring; return r && (!chat || r.chat === chat) ? r : null; }; if (look()) return ok(look()); const end = (x: ReturnType<typeof look>) => { clearTimeout(t); off(); ok(x); }, t = setTimeout(() => end(null), 15_000), off = watch(() => { const r = look(); if (r) end(r); }); });
const signedIn = () => new Promise<void>((ok) => { if (get().phase === "in") return ok(); const off = watch(() => { if (get().phase === "in") { off(); ok(); } }); });

export function startPhone() {
  if (!inApp) return; let was = get().ring, first = true;
  watch(() => { const s = get(); if (was && !s.ring) send("ring", { on: false }); was = s.ring; if (s.phase === "in" && first) { first = false; void begin(); } if (s.phase === "out") first = true; });
  const begin = async () => {
    // Rang in vain: the call was over before the page was there.
    setTimeout(() => { if (!get().ring) send("ring", { on: false }); }, 1500); let asked = ""; try { asked = localStorage.getItem("app:asked") ?? ""; } catch { /* private */ }
    if (!pushOn() && asked) return; const vapid = get().vapid || (await gate("vapid").catch(() => null))?.key; if (!vapid) return; if (pushOn()) void phonePush(vapid, false).catch(() => {}); else if (!asked) { try { localStorage.setItem("app:asked", "1"); } catch { /* full */ } setTimeout(() => void phonePush(vapid, true).then((no) => !no && dispatchEvent(new Event("pushon"))).catch(() => {}), 1200); }
  };
  on("push", (m) => { if (m.url && get().phase === "in" && pushOn() && m.url !== kept.get()) void keep(m).catch(() => {}); });
  on("wake", () => void signedIn().then(() => resync()).then(() => { if (!get().ring) send("ring", { on: false }); }).catch(() => {}));
  on("answer", (m) => void signedIn().then(async () => { void resync().catch(() => {}); const r = await ringing(m.chat); if (r) takeCall(r); else if (!get().call) { toast("This call is over"); openChat(m.chat); } }));
  on("decline", (m) => void signedIn().then(async () => { const r = await ringing(m.chat); if (r) refuseCall(r); }));
  on("open", (m) => void signedIn().then(async () => {
    if (m.what === "game") return set({ game: { id: m.id } }); if (m.what !== "chat") return void dispatchEvent(new CustomEvent("gotab", { detail: m.what === "meetings" ? "meet" : m.what }));
    set({ game: null }); const sync = resync().catch(() => {}); if (!get().chats[m.id]) await sync; openChat(m.id); // a chat that is new has to arrive first
  }));
  on("share", (m) => void signedIn().then(() => set({ shared: { text: m.text, files: m.files } })));
}
/** The files another app handed over, as if they had been picked here. */
export const sharedFiles = (l: { id: string; name: string; mime: string }[]) => Promise.all(l.map(async (f) => new File([await (await fetch(`/__app/${f.id}`)).blob()], f.name, { type: f.mime })));
/** Is there a newer app than this one? */
export const newer = async () => { const r = await fetch("/app/version.json", { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null); return r && about && r.code > about.v ? (r as { code: number; name: string; what?: string }) : null; };
