import { createClient } from "@supabase/supabase-js";

const env = import.meta.env;
export const URL_ = (env.VITE_SUPABASE_URL as string) || "https://wlpejwdyfkmnizmlaqrb.supabase.co";
const KEY = (env.VITE_SUPABASE_KEY as string) || "sb_publishable_JGs5gM151ZZPQ5SLWD7Vyg_yGYTIPVX";

export const supa = createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
/** People often type their email here. The same characters are dropped as when they joined, so it still matches. */
export const cleanName = (u: string) => u.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 24);
export const emailOf = (u: string) => `${cleanName(u)}@hearth.invalid`;

/** `retry` means the connection failed, not that the request was wrong. */
export class ApiError extends Error { constructor(public code: string, public retry = false) { super(code); } }

const WORDS: Record<string, string> = {
  offline: "No connection. Check your internet and try again.",
  bad_invite: "This link has expired or was already used. Ask for a new one.",
  bad_username: "Use 3 to 24 letters, numbers, dots or underscores.",
  bad_name: "Enter your name.",
  bad_password: "Use at least 8 characters, and avoid common passwords.",
  username_taken: "That username is taken. Try another one.",
  too_late: "Messages can only be edited for one hour.",
  last_admin: "Make someone else an admin first.",
  chat_full: "There is no space for more files right now. The manager of Hearth can free some up.",
  link_full: "There isn't enough free space for this file. Delete an older shared file, or wait until one expires.",
  month_full: "This month's free storage allowance is used up. Files work again on the 1st.",
  meet_full: "The free meeting time for this month is used up. Meetings work again on the 1st.",
  too_many: "You have 40 meetings already. Delete one first.",
  bad_time: "That time doesn't work. Pick a time in the future.",
  drop_over: "This link is closed now.",
  bad_pin: "That PIN is not right. Check it and try again.",
  no_programs: "Programs can't be sent here.",
  drop_big: "That is more than this link allows.",
  drop_count: "This link doesn't take more files.",
  many_drops: "You have five open links already. Close one first.",
  too_big: "This file is too big. The limit is 3 GB.",
  empty_file: "This file is empty.",
  busy: "The file service is not available right now. Try again later.",
  not_found: "This file is no longer available.",
  call_over: "This call is already over.",
  nobody: "There is nobody else in this chat.",
  bad_card: "Something in there can't be sent. Check it and try again.",
  gone: "That message is no longer here.",
  not_a_member: "This account no longer has access.",
  admins_only: "Only admins can write in this group.",
  already_opened: "You have already opened this.",
  other_circle: "These people are in different circles, so they can't be in one chat or meeting.",
  no_such_person: "This person is not available.",
  need_code_now: "Enter your code again to continue.",
  need_setup: "Set up two-step verification first.",
  two_off: "Two-step verification is switched off in your Supabase project. Turn on TOTP under Authentication, Multi-Factor, then try again.",
  wrong_code: "That code is not right.",
  pick_circle: "Choose a circle first.",
  name_taken: "That name is already used.",
  circle_not_empty: "Move the people in it to another circle first.",
  too_many_tables: "You have 20 open tables. Finish or close one first.",
  not_owner: "You don't have the right to do this.",
  slow_down: "Too many tries at once. Wait a little and try again.",
};
export const words = (e: unknown) => WORDS[(e as ApiError)?.code] || "Something went wrong. Please try again.";

/** Set by the store. */
export const hooks = { needCode: () => {} };
/** Checks a password without touching the sign-in on this device. */
export async function rightPassword(username: string, password: string): Promise<boolean> {
  const go = (p: string, t: string, body: unknown) => fetch(`${URL_}/auth/v1/${p}`, { method: "POST", headers: { apikey: KEY, "content-type": "application/json", authorization: `Bearer ${t}` }, body: JSON.stringify(body) });
  let r: Response; try { r = await go("token?grant_type=password", KEY, { email: emailOf(username), password }); } catch { throw new ApiError("offline", true); }
  if (r.status >= 500) throw new ApiError("offline", true); if (r.status === 429) throw new ApiError("slow_down"); if (!r.ok) return false;
  const t = (await r.json()).access_token; if (t) go("logout?scope=local", t, {}).catch(() => {}); return !!t;
}

export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let r;
  try { r = await supa.rpc(fn, args); } catch { throw new ApiError("offline", true); }
  if (r.error) {
    const s = r.status, m = r.error.message || "";
    if (!s || s >= 500 || s === 429 || s === 408) throw new ApiError("offline", true);
    if (s === 401 || /jwt/i.test(m)) { await supa.auth.refreshSession().catch(() => {}); throw new ApiError("offline", true); }
    if (m === "need_code") hooks.needCode();
    if (m === "signed_out") supa.auth.signOut({ scope: "local" }).catch(() => {});
    throw new ApiError(/^[a-z_]+$/.test(m) ? m : "server_error", m === "slow_down");
  }
  return r.data as T;
}

export async function gate<T = any>(a: string, body: Record<string, unknown> = {}): Promise<T> {
  const token = ["push", "signin", "recover", "clear_code"].includes(a) ? (await supa.auth.getSession()).data.session?.access_token : undefined;
  let r: Response;
  try {
    r = await fetch(`${URL_}/functions/v1/gate`, { method: "POST", headers: { apikey: KEY, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ a, ...body }) });
  } catch { throw new ApiError("offline", true); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(d.error || "server_error", r.status >= 500);
  return d;
}

export const token = async () => (await supa.auth.getSession()).data.session?.access_token ?? "";
/** Gives the browser a pass for photos and files, because pictures can't send the sign-in themselves. */
export async function filePass(): Promise<boolean> { const t = await token(); return t ? fetch("/api/session", { method: "POST", headers: { authorization: `Bearer ${t}` } }).then((r) => r.ok, () => false) : false; }
export const dropPass = () => fetch("/api/session", { method: "DELETE" }).catch(() => {});
export const deviceName = (a: string) => `${/Edg/.test(a) ? "Edge" : /Firefox|FxiOS/.test(a) ? "Firefox" : /Chrome|CriOS/.test(a) ? "Chrome" : /Safari/.test(a) ? "Safari" : "Browser"} on ${/TV|Tizen|Web0S/i.test(a) ? "TV" : /Android/.test(a) ? "Android" : /iPhone|iPad/.test(a) ? "iPhone or iPad" : /Mac/.test(a) ? "Mac" : /Windows/.test(a) ? "Windows" : /Linux|CrOS/.test(a) ? "Linux" : "a computer"}`;
export async function filesApi<T = any>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}, signedIn = true): Promise<T> {
  const headers: Record<string, string> = { ...init.headers };
  if (signedIn) headers.authorization = `Bearer ${(await supa.auth.getSession()).data.session?.access_token ?? ""}`;
  if (init.body) headers["content-type"] = "application/json";
  let r: Response;
  try { r = await fetch(`/api/${path}`, { method: init.method ?? "GET", headers, body: init.body ? JSON.stringify(init.body) : undefined }); }
  catch { throw new ApiError("offline", true); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(d.error || "server_error", r.status >= 500 && r.status !== 507 && r.status !== 503);
  return d;
}
