// Joining by invite, password resets, QR sign-in and push notifications.
// These are the only things that need the server key, so they live here.

export type Env = { url: string; key: string; send: (sub: any, body: string, vapid: { publicKey: string; privateKey: string }, ttl: number) => Promise<number>; vapidKeys: () => { publicKey: string; privateKey: string } };

export const emailOf = (username: string) => `${username}@hearth.invalid`;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type", "access-control-allow-methods": "POST, OPTIONS" };
const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });
const fail = (error: string, status = 400) => out({ error }, status);
const rand = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");

export async function handle(req: Request, env: Env): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return fail("bad_request", 405);
  let b: any;
  try { b = await req.json(); } catch { return fail("bad_request"); }

  const head: Record<string, string> = { apikey: env.key, "content-type": "application/json" };
  if (env.key.startsWith("ey")) head.authorization = `Bearer ${env.key}`;
  const call = async (path: string, body?: unknown, method = "POST") => {
    const r = await fetch(env.url + path, { method, headers: head, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let data: any = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { ok: r.ok, status: r.status, data };
  };
  const rpc = async (fn: string, args: unknown) => {
    const r = await call(`/rest/v1/rpc/${fn}`, args);
    if (!r.ok) { const e: any = new Error(r.data?.message || "server_error"); e.known = !!r.data?.message; throw e; }
    return r.data;
  };
  const asker = async () => {
    const auth = req.headers.get("authorization") || "", me = await fetch(env.url + "/auth/v1/user", { headers: { apikey: env.key, authorization: auth } });
    if (!me.ok) return null;
    let session = ""; try { session = JSON.parse(atob(auth.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id; } catch { /* checked above */ }
    return { id: (await me.json()).id as string, session };
  };
  const dropFactors = async (id: string) => {
    if (!/^[0-9a-f-]{36}$/.test(id)) return false;
    const l = await call(`/auth/v1/admin/users/${id}/factors`, undefined, "GET"); if (!l.ok) { console.error("factors", l.status, l.data); return false; }
    for (const f of l.data ?? []) { const r = await call(`/auth/v1/admin/users/${id}/factors/${f.id}`, undefined, "DELETE"); if (!r.ok) { console.error("factor", r.status, r.data); return false; } }
    return true;
  };
  const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
  const goodPassword = (p: string) => p.length >= 8 && p.length <= 72;

  try {
    switch (b.a) {
      case "check": {
        const i = await rpc("svc_invite", { p_code: str(b.code) });
        return i ? out({ kind: i.kind, name: i.name, username: i.username, from: i.from, first: i.first }) : fail("bad_invite", 404);
      }
      case "join": {
        const username = str(b.username, 30).toLowerCase(), name = str(b.name, 40).trim(), pw = str(b.password, 100);
        if (!/^[a-z0-9_.]{3,24}$/.test(username)) return fail("bad_username");
        if (!name) return fail("bad_name");
        if (!goodPassword(pw)) return fail("bad_password");
        const inv = await rpc("svc_invite", { p_code: str(b.code) });
        if (!inv || inv.kind !== "join") return fail("bad_invite", 404);
        if (await rpc("svc_taken", { p_username: username })) return fail("username_taken", 409);
        await rpc("svc_ticket", { p_code: str(b.code), p_email: emailOf(username) });
        const u = await call("/auth/v1/admin/users", { email: emailOf(username), password: pw, email_confirm: true });
        if (!u.ok) {
          const t = JSON.stringify(u.data || "");
          if (/exists|registered/i.test(t)) return fail("username_taken", 409);
          if (/password/i.test(t)) return fail("bad_password");
          console.error("create user", u.status, t); return fail("server_error", 500);
        }
        try { await rpc("svc_join", { p_code: str(b.code), p_user: u.data.id, p_username: username, p_name: name }); }
        catch (e) { await call(`/auth/v1/admin/users/${u.data.id}`, undefined, "DELETE"); throw e; }
        return out({ ok: true, email: emailOf(username) });
      }
      case "reset": {
        const pw = str(b.password, 100);
        if (!goodPassword(pw)) return fail("bad_password");
        const inv = await rpc("svc_invite", { p_code: str(b.code) });
        if (!inv || inv.kind !== "reset") return fail("bad_invite", 404);
        const r = await call(`/auth/v1/admin/users/${inv.user}`, { password: pw }, "PUT");
        if (!r.ok) return fail(/password/i.test(JSON.stringify(r.data)) ? "bad_password" : "server_error", 400);
        await rpc("svc_use_reset", { p_code: str(b.code) });
        return out({ ok: true, email: emailOf(inv.username) });
      }
      case "link_start": {
        const code = rand(16), secret = rand(24);
        await rpc("svc_link_start", { p_code: code, p_secret: secret, p_device: str(b.device, 60) });
        return out({ code, secret });
      }
      case "link_poll": {
        const r = await rpc("svc_link_claim", { p_code: str(b.code), p_secret: str(b.secret) });
        if (r.state !== "ok") return out({ state: r.state });
        if (!r.username) return out({ state: "expired" });
        const g = await call("/auth/v1/admin/generate_link", { type: "magiclink", email: emailOf(r.username) });
        const token = g.data?.hashed_token || g.data?.properties?.hashed_token;
        if (!g.ok || !token) { console.error("link", g.status, g.data); return fail("server_error", 500); }
        return out({ state: "ok", token });
      }
      case "push": {
        const auth = req.headers.get("authorization") || "";
        const me = await fetch(env.url + "/auth/v1/user", { headers: { apikey: env.key, authorization: auth } });
        if (!me.ok) return fail("not_signed_in", 401);
        const uid = (await me.json()).id;
        const p = await rpc("svc_push", { p_message: Number(b.id), p_caller: uid });
        if (!p || !p.subs.length) return out({ sent: 0 });
        const keys = await vapid(rpc, env);
        const call = p.kind === "call", sort = p.video ? "video call" : "voice call";
        if (call && !["ringing", "missed"].includes(p.state)) return out({ sent: 0 });
        const label: Record<string, string> = { image: "Photo", video: "Video", audio: "Voice message", file: p.fname || "File", location: "Location", contact: "Contact", poll: "Poll", event: "Event" };
        const text = call ? (p.state === "ringing" ? `Incoming ${sort}` : `Missed ${sort}`) : p.kind === "text" ? p.body : [label[p.kind], p.body].filter(Boolean).join(": ");
        const body = JSON.stringify({ chat: p.chat, title: p.title, body: p.from ? `${p.from}: ${text}` : text, ...(call ? { call: p.state } : {}) });
        // Whoever locked this chat gets a notification that doesn't say who or what.
        const quiet = JSON.stringify({ chat: p.chat, title: "Hearth", body: call ? text : "New message", ...(call ? { call: p.state } : {}) });
        const gone: string[] = []; let sent = 0;
        await Promise.all(p.subs.map(async (s: any) => {
          const st = await env.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, s.quiet ? quiet : body, keys, call && p.state === "ringing" ? 40 : 86400).catch(() => 0);
          if (st === 404 || st === 410) gone.push(s.endpoint); else if (st >= 200 && st < 300) sent++;
        }));
        if (gone.length) await rpc("svc_push_gone", { p_endpoints: gone });
        return out({ sent });
      }
      // Invitations, changes and reminders of a meeting. The database says what is due, and says it only once, so anyone may ask.
      case "meet": {
        const p = await rpc("svc_meet_due", { p_room: str(b.id, 40) }); if (!p?.list?.length) return out({ sent: 0 });
        const keys = await vapid(rpc, env), when = (() => { if (!p.at) return ""; try { return new Date(p.at).toLocaleString("en-GB", { timeZone: p.tz, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } })();
        const text: Record<string, string> = { invite: when ? `${p.from} invites you: ${when}` : `${p.from} invites you to a meeting`, changed: `New time: ${when}`, cancelled: "This meeting was cancelled", now: `${p.from} asks you to join now`, soon: p.at && p.at > Date.now() + 90_000 ? `Starts in ${Math.round((p.at - Date.now()) / 60_000)} minutes` : "Starts now" };
        const gone: string[] = []; let sent = 0;
        await Promise.all(p.list.map(async (s: any) => {
          const body = JSON.stringify({ title: p.title, body: text[s.kind], meet: p.room, ...(s.kind === "cancelled" ? { off: 1 } : {}) });
          const st = await env.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, keys, s.kind === "now" ? 120 : s.kind === "soon" ? 900 : 86400).catch(() => 0);
          if (st === 404 || st === 410) gone.push(s.endpoint); else if (st >= 200 && st < 300) sent++;
        }));
        if (gone.length) await rpc("svc_push_gone", { p_endpoints: gone });
        return out({ sent });
      }
      // Invitations to games, and a reminder before one that was planned. Works like the one for meetings.
      case "game": {
        const p = await rpc("svc_game_due", { p_id: str(b.id, 40) }); if (!p?.list?.length) return out({ sent: 0 });
        const keys = await vapid(rpc, env), g = String(p.game), game = ({ four: "Four in a Row", sea: "Sea Battle" } as Record<string, string>)[g] ?? g[0].toUpperCase() + g.slice(1);
        const gone: string[] = []; let sent = 0;
        await Promise.all(p.list.map(async (s: any) => {
          const body = JSON.stringify({ title: game, body: s.kind === "soon" ? "Your game starts in a few minutes" : p.at ? `${p.from} wants to play with you later. Open to see when.` : `${p.from} wants to play with you`, game: p.id });
          const st = await env.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, keys, s.kind === "soon" ? 900 : 7200).catch(() => 0);
          if (st === 404 || st === 410) gone.push(s.endpoint); else if (st >= 200 && st < 300) sent++;
        }));
        if (gone.length) await rpc("svc_push_gone", { p_endpoints: gone });
        return out({ sent });
      }
      // A guest has sent a file to a member. The member hears about it, at most once a minute.
      case "drop": {
        const p = await rpc("svc_drop_due", { p_id: str(b.id, 40) }); if (!p?.list?.length) return out({ sent: 0 });
        const keys = await vapid(rpc, env), body = JSON.stringify({ title: "Files", body: "A guest has sent you a file", files: 1 }), gone: string[] = []; let sent = 0;
        await Promise.all(p.list.map(async (s: any) => { const st = await env.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, keys, 86400).catch(() => 0); if (st === 404 || st === 410) gone.push(s.endpoint); else if (st >= 200 && st < 300) sent++; }));
        if (gone.length) await rpc("svc_push_gone", { p_endpoints: gone }); return out({ sent });
      }
      // Who is asking, read from the server and not from the request.
      case "signin": {
        const c = await asker(); if (!c) return fail("not_signed_in", 401);
        const r = await rpc("svc_signin", { p_user: c.id, p_session: c.session });
        if (!r?.subs?.length) return out({ sent: 0 });
        const keys = await vapid(rpc, env), a = String(r.agent || ""), where = `${/Edg/.test(a) ? "Edge" : /Firefox/.test(a) ? "Firefox" : /Chrome|CriOS/.test(a) ? "Chrome" : /Safari/.test(a) ? "Safari" : "a browser"} on ${/Android/.test(a) ? "Android" : /iPhone|iPad/.test(a) ? "iPhone or iPad" : /Mac/.test(a) ? "Mac" : /Windows/.test(a) ? "Windows" : "a computer"}`;
        const body = JSON.stringify({ title: "New sign-in to your account", body: `${where}. Not you? Open Hearth, You, Devices.`, alert: 1 });
        await Promise.all(r.subs.map((s: any) => env.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, keys, 86400).catch(() => 0)));
        return out({ sent: r.subs.length });
      }
      // The phone with the codes is lost: a recovery code takes two-step verification off.
      case "recover": {
        const c = await asker(); if (!c) return fail("not_signed_in", 401);
        if (!(await rpc("svc_recover", { p_user: c.id, p_code: str(b.code, 40) }))) return fail("wrong_code");
        return (await dropFactors(c.id)) ? out({ ok: true }) : fail("server_error", 500);
      }
      // The manager helps someone who lost both. The database checks the manager and the code first.
      case "clear_code": {
        const r = await fetch(env.url + "/rest/v1/rpc/may_clear", { method: "POST", headers: { apikey: req.headers.get("apikey") || "", authorization: req.headers.get("authorization") || "", "content-type": "application/json" }, body: JSON.stringify({ p_user: str(b.user) }) });
        const d = await r.json().catch(() => null); if (!r.ok || d !== true) return fail(/^[a-z_]{3,30}$/.test(d?.message ?? "") ? d.message : "not_owner", 403);
        return (await dropFactors(str(b.user))) ? out({ ok: true }) : fail("server_error", 500);
      }
      case "vapid": return out({ key: (await vapid(rpc, env)).publicKey });
      default: return fail("bad_request");
    }
  } catch (e: any) {
    if (e.known && /^[a-z_]{3,30}$/.test(e.message)) return fail(e.message, 400);
    console.error(e); return fail("server_error", 500);
  }
}

// Notification keys are made once, on first use, and never leave the server.
async function vapid(rpc: (f: string, a: unknown) => Promise<any>, env: Env) {
  let pair = await rpc("svc_config", { p_k: "vapid_pair" });
  if (!pair) {
    const k = env.vapidKeys();
    pair = await rpc("svc_config", { p_k: "vapid_pair", p_v: JSON.stringify(k) });
    await rpc("svc_config", { p_k: "vapid_public", p_v: JSON.parse(pair).publicKey });
  }
  return JSON.parse(pair) as { publicKey: string; privateKey: string };
}
