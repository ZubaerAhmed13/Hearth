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
  chat_full: "Chat storage is full. Delete some photos or videos in Settings, Storage.",
  link_full: "There isn't enough free space for this file. Delete an older shared file, or wait until one expires.",
  month_full: "This month's free storage allowance is used up. Files work again on the 1st.",
  meet_full: "The free meeting time for this month is used up. Meetings work again on the 1st.",
  too_many: "You have 20 meeting links already. Delete one first.",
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
  slow_down: "Too many messages at once. Wait a few seconds.",
};
export const words = (e: unknown) => WORDS[(e as ApiError)?.code] || "Something went wrong. Please try again.";

export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let r;
  try { r = await supa.rpc(fn, args); } catch { throw new ApiError("offline", true); }
  if (r.error) {
    const s = r.status, m = r.error.message || "";
    if (!s || s >= 500 || s === 429 || s === 408) throw new ApiError("offline", true);
    if (s === 401 || /jwt/i.test(m)) { await supa.auth.refreshSession().catch(() => {}); throw new ApiError("offline", true); }
    throw new ApiError(/^[a-z_]+$/.test(m) ? m : "server_error", m === "slow_down");
  }
  return r.data as T;
}

export async function gate<T = any>(a: string, body: Record<string, unknown> = {}): Promise<T> {
  const token = a === "push" ? (await supa.auth.getSession()).data.session?.access_token : undefined;
  let r: Response;
  try {
    r = await fetch(`${URL_}/functions/v1/gate`, { method: "POST", headers: { apikey: KEY, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ a, ...body }) });
  } catch { throw new ApiError("offline", true); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(d.error || "server_error", r.status >= 500);
  return d;
}

export const token = async () => (await supa.auth.getSession()).data.session?.access_token ?? "";
export async function filesApi<T = any>(path: string, init: { method?: string; body?: unknown } = {}, signedIn = true): Promise<T> {
  const headers: Record<string, string> = {};
  if (signedIn) headers.authorization = `Bearer ${(await supa.auth.getSession()).data.session?.access_token ?? ""}`;
  if (init.body) headers["content-type"] = "application/json";
  let r: Response;
  try { r = await fetch(`/api/${path}`, { method: init.method ?? "GET", headers, body: init.body ? JSON.stringify(init.body) : undefined }); }
  catch { throw new ApiError("offline", true); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(d.error || "server_error", r.status >= 500 && r.status !== 507 && r.status !== 503);
  return d;
}
