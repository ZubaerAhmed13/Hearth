// Talks to the Hearth app around this page, if there is one. In a browser all of this does nothing.
type Port = { postMessage: (s: string) => void; onmessage: ((e: MessageEvent) => void) | null };
const port = (globalThis as any).hearthApp as Port | undefined;
export const inApp = !!port;
/** What the app said about itself at the start. */
export type About = { v: number; name: string; notes: boolean; full: boolean; play: boolean };
export let about: About | null = null;
const ears = new Map<string, Set<(m: any) => void>>(), early = new Map<string, any[]>();
export const send = (t: string, m: object = {}) => port?.postMessage(JSON.stringify({ ...m, t }));
/** Listens. What came before anybody listened is not lost. */
export function on(t: string, f: (m: any) => void) { const s = ears.get(t) ?? new Set(); ears.set(t, s.add(f)); const l = early.get(t); if (l) { early.delete(t); queueMicrotask(() => l.forEach(f)); } return () => { s.delete(f); }; }
/** Asks something and waits for the answer. */
export const ask = (t: string, m: object, reply: string, ms = 4000) => new Promise<any>((ok) => { early.delete(reply); const end = (x: any) => { clearTimeout(c); off(); ok(x); }, c = setTimeout(() => end(null), ms), off = on(reply, end); send(t, m); });

/** The phone's back gesture: what lies on top goes first. Says whether there was something. */
function back() {
  const d = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1); if (d) { const e = new Event("cancel", { cancelable: true }); if (d.dispatchEvent(e)) d.close(); return true; }
  const v = [...document.querySelectorAll<HTMLElement>(".veil:not(.res)")].at(-1); if (v) { v.click(); return true; }
  if (history.state && Object.keys(history.state).length) { history.back(); return true; } return false;
}
if (port) {
  port.onmessage = (e) => { let m: any; try { m = JSON.parse(e.data); } catch { return; } if (m.t === "hello") about = m; const s = ears.get(m.t); if (s?.size) [...s].forEach((f) => f(m)); else early.set(m.t, [...(early.get(m.t) ?? []), m].slice(-5)); };
  // The app has no browser around it. These do what the browser would do, so that the rest of Hearth needs no special cases.
  const n = navigator as any, def = (o: object, k: string, value: unknown) => { try { Object.defineProperty(o, k, { value, configurable: true }); } catch { /* fixed */ } };
  def(n, "share", async (d: ShareData) => send("share", { text: d.text ?? d.title ?? "", url: d.url ?? "" }));
  let awake = 0; def(n, "wakeLock", { request: async () => { if (++awake === 1) send("awake", { on: true }); let held = true; return { release: async () => { if (held && (held = false, --awake === 0)) send("awake", { on: false }); } }; } });
  def(screen.orientation, "lock", async (to: string) => send("turn", { to })); def(screen.orientation, "unlock", () => send("turn", { to: "" }));
  document.documentElement.classList.add("inapp");
  // The bars of the phone follow the colour that the page names for them.
  const meta = document.querySelector("meta[name=theme-color]"), look = () => send("look", { bg: meta?.getAttribute("content") ?? "#ffffff" }); if (meta) new MutationObserver(look).observe(meta, { attributes: true });
  on("pip", (m) => document.documentElement.classList.toggle("inpip", !!m.on));
  on("back", () => send("back", { done: back() }));
  send("hello"); look();
}

/** Writes a file that was made here into the phone's Downloads folder, piece by piece. */
export async function saveFile(b: Blob, name: string): Promise<boolean> {
  const id = crypto.randomUUID(), step = 384 * 1024, wait = () => new Promise<boolean>((ok) => { const c = setTimeout(() => { off(); ok(false); }, 20_000), off = on("part", (m) => { if (m.id !== id) return; clearTimeout(c); off(); ok(m.ok); }); });
  let w = wait(); send("save", { id, name, mime: b.type }); let good = await w;
  for (let i = 0; good && i < b.size; i += step) { const u = new Uint8Array(await b.slice(i, i + step).arrayBuffer()); let s = ""; for (let k = 0; k < u.length; k += 8192) s += String.fromCharCode(...u.subarray(k, k + 8192)); w = wait(); send("part", { id, d: btoa(s) }); good = await w; }
  const r = await ask("saved", { id, ok: good }, "saved", 20_000); return !!r?.ok;
}

// ---- calls that are going on, for the notification and the sound
const calls = new Map<object, { name: string; video: boolean }>(); let told = "";
/** Tells the app about a call, or with null that it is over. */
export function callOn(key: object, c: { name: string; video: boolean } | null) { if (!inApp) return; if (c) calls.set(key, c); else calls.delete(key); const now = [...calls.values()].at(-1), s = now ? JSON.stringify({ on: true, ...now }) : ""; if (s !== told) { told = s; send("call", now ? { on: true, ...now } : { on: false }); } }
export type Route = { id: number; kind: "ear" | "speaker" | "blue" | "wired"; name: string };
