// Local stand-in for Supabase, for tests only. Runs the real SQL and the real gate function.
import http from "node:http"; import crypto from "node:crypto"; import pg from "pg"; import { WebSocketServer } from "ws"; import webpush from "web-push";
import { handle } from "../supabase/functions/gate/core.ts";
const PORT = 9999, KEY = "service", db = new pg.Pool({ connectionString: "postgres://postgres:pg@localhost/hearth", max: 12 });
// EASY=1: whoever manages Hearth already has an authenticator app and has just typed the code, so that other tests can go straight to the point.
import { newSecret, totp } from "./totp.mjs";
const EASY = !!process.env.EASY;
const jwt = (sub: string, s: any) => { const b = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url"), now = Math.floor(Date.now() / 1000); return `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub, role: "authenticated", session_id: s.id, aal: s.aal, amr: [...(s.code_at ? [{ method: "totp", timestamp: Math.floor(+s.code_at / 1000) }] : []), { method: "password", timestamp: Math.floor(+s.created_at / 1000) }], exp: now + 3600 })}.sig`; };
const claims = (t?: string) => { try { return JSON.parse(Buffer.from(t!.replace("Bearer ", "").split(".")[1], "base64url").toString()); } catch { return null; } };
const factors = async (id: string) => (await db.query("select id, friendly_name, status, 'totp' as factor_type, created_at, created_at as updated_at from auth.mfa_factors where user_id=$1", [id])).rows;
const give = async (s: any) => { const u = (await db.query("select * from auth.users where id=$1", [s.user_id])).rows[0]; return { access_token: jwt(s.user_id, s), token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: s.id, user: { id: s.user_id, email: u.email, aud: "authenticated", factors: await factors(s.user_id) } }; };
const who = (t?: string) => { try { return JSON.parse(Buffer.from(t!.replace("Bearer ", "").split(".")[1], "base64url").toString()).sub as string; } catch { return null; } };
const session = async (id: string, agent = "") => {
  const boss = EASY && (await db.query("select 1 from app.members where id=$1 and is_owner", [id]).catch(() => ({ rows: [] as any[] }))).rows[0]; if (boss) await db.query("insert into auth.mfa_factors(user_id,friendly_name,status,secret) values($1,'test','verified','x') on conflict do nothing", [id]);
  return give((await db.query("insert into auth.sessions(user_id,user_agent,aal,code_at) values($1,$2,$3,$4) returning *", [id, agent, boss ? "aal2" : "aal1", boss ? new Date() : null])).rows[0]);
};
const types: Record<string, Record<string, string>> = {}, links = new Map<string, string>(); let down = false; export const pushes: any[] = [];
async function rpc(fn: string, args: any, role: string, sub: string | null, cl: any = null) {
  types[fn] ??= Object.fromEntries((await db.query("select unnest(proargnames) n, format_type(unnest(proargtypes::oid[]),null) t from pg_proc where proname=$1 and pronamespace='public'::regnamespace", [fn])).rows.map((r) => [r.n, r.t]));
  if (!Object.keys(types[fn]).length && !(await db.query("select 1 from pg_proc where proname=$1 and pronamespace='public'::regnamespace", [fn])).rows[0]) throw Object.assign(new Error("no function"), { code: "42883" });
  const k = Object.keys(args), c = await db.connect();
  try { await c.query("begin"); await c.query(`set local role ${role}`); if (sub) await c.query("select set_config('request.jwt.sub',$1,true), set_config('request.jwt.claims',$2,true)", [sub, JSON.stringify(cl ?? {})]);
    const r = await c.query(`select public.${fn}(${k.map((x, i) => `${x} => $${i + 1}::${types[fn][x]}`).join(",")}) as v`, k.map((x) => (types[fn][x] === "jsonb" && args[x] !== null ? JSON.stringify(args[x]) : args[x]))); await c.query("commit"); return r.rows[0].v; }
  catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}
const srv = http.createServer(async (q, s) => {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  const send = (b: any, st = 200) => { s.writeHead(st, { ...cors, "content-type": "application/json" }); s.end(b === undefined ? "" : JSON.stringify(b)); };
  if (q.method === "OPTIONS") return send({});
  const u = new URL(q.url!, "http://x"), chunks: any[] = []; for await (const c of q) chunks.push(c); const raw = Buffer.concat(chunks).toString(), b = raw ? JSON.parse(raw) : {}, p = u.pathname;
  if (p === "/_down") { down = b.on; if (down) wss.clients.forEach((c) => c.terminate()); return send({}); }
  if (p === "/_pushes") return send(pushes);
  if (down) return q.socket.destroy();
  try {
    if (p.startsWith("/functions/v1/gate")) { const r = await handle(new Request("http://x/", { method: "POST", headers: q.headers as any, body: raw }), { url: `http://127.0.0.1:${PORT}`, key: KEY, vapidKeys: () => webpush.generateVAPIDKeys(), send: async (sub, body, k) => { webpush.generateRequestDetails(sub, body, { vapidDetails: { subject: "https://x.y", ...k } }); pushes.push({ sub, body: JSON.parse(body) }); return sub.endpoint.includes("gone") ? 410 : 201; } }); return send(await r.json(), r.status); }
    if (p === "/auth/v1/token") { if (u.searchParams.get("grant_type") === "password") { const r = (await db.query("select id from auth.users where email=$1 and pw=$2", [b.email, b.password])).rows[0]; return r ? send(await session(r.id, String(q.headers["user-agent"] ?? ""))) : send({ code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400); } const r = (await db.query("update auth.sessions set refreshed_at=now() where id::text=$1 returning *", [b.refresh_token])).rows[0]; return r ? send(await give(r)) : send({ code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }, 400); }
    if (p === "/auth/v1/signup") { await db.query("insert into auth.users(email,pw) values($1,$2)", [b.email ?? null, b.password ?? null]); return send({}); }
    if (p === "/auth/v1/user") { const id = who(q.headers.authorization); return id ? send({ id, email: "x", factors: await factors(id) }) : send({}, 401); }
    if (p.startsWith("/auth/v1/factors")) {
      const c = claims(q.headers.authorization); if (!c) return send({}, 401); const [, , , , fid, what] = p.split("/"), had = (await factors(c.sub)).some((f: any) => f.status === "verified");
      if (!fid) { if (had && c.aal !== "aal2") return send({ code: 403, error_code: "insufficient_aal", msg: "AAL2 required" }, 403); const secret = newSecret(), f = (await db.query("insert into auth.mfa_factors(user_id,friendly_name,secret) values($1,$2,$3) returning id", [c.sub, b.friendly_name, secret])).rows[0]; return send({ id: f.id, type: "totp", friendly_name: b.friendly_name, totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h3v3H0zM6 0h3v3H6zM0 6h3v3H0zM4 4h2v2H4z"/></svg>', secret, uri: `otpauth://totp/Hearth:x?secret=${secret}&issuer=Hearth` } }); }
      const f = (await db.query("select * from auth.mfa_factors where id=$1 and user_id=$2", [fid, c.sub])).rows[0]; if (!f) return send({ code: 404, error_code: "mfa_factor_not_found", msg: "no" }, 404);
      if (q.method === "DELETE") { if (f.status === "verified" && c.aal !== "aal2") return send({ code: 403, error_code: "insufficient_aal", msg: "AAL2 required" }, 403); await db.query("delete from auth.mfa_factors where id=$1", [fid]); await db.query("update auth.sessions set aal='aal1', code_at=null where user_id=$1", [c.sub]); return send({ id: fid }); }
      if (what === "challenge") return send({ id: crypto.randomUUID(), type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 });
      if (![totp(f.secret), totp(f.secret, Date.now() - 30000)].includes(b.code)) return send({ code: 422, error_code: "mfa_verification_failed", msg: "Invalid TOTP code entered" }, 422);
      await db.query("update auth.mfa_factors set status='verified' where id=$1", [fid]); return send(await give((await db.query("update auth.sessions set aal='aal2', code_at=now() where id=$1 returning *", [c.session_id])).rows[0]));
    }
    if (p === "/auth/v1/logout") { const c = claims(q.headers.authorization); if (c?.session_id) await db.query("delete from auth.sessions where id=$1", [c.session_id]); s.writeHead(204, cors); return s.end(); }
    if (p === "/auth/v1/verify") { const id = links.get(b.token_hash); links.delete(b.token_hash); return id ? send(await session(id)) : send({ msg: "bad" }, 403); }
    if (p.startsWith("/auth/v1/admin/") && q.headers.apikey !== KEY) return send({}, 401);
    if (p === "/auth/v1/admin/users") { const r = await db.query("insert into auth.users(email,pw) values($1,$2) on conflict do nothing returning id", [b.email, b.password]); return r.rows[0] ? send(r.rows[0]) : send({ msg: "already registered" }, 422); }
    if (p === "/auth/v1/admin/generate_link") { const id = (await db.query("select id from auth.users where email=$1", [b.email])).rows[0].id, t = crypto.randomUUID(); links.set(t, id); return send({ hashed_token: t }); }
    const fm = /^\/auth\/v1\/admin\/users\/([^/]+)\/factors(?:\/([^/]+))?$/.exec(p); if (fm) { if (q.method === "DELETE") { await db.query("delete from auth.mfa_factors where id=$1 and user_id=$2", [fm[2], fm[1]]); return send({ id: fm[2] }); } return send(await factors(fm[1])); }
    if (p.startsWith("/auth/v1/admin/users/")) { const id = p.split("/").pop(); await db.query(q.method === "DELETE" ? "delete from auth.users where id=$1" : "update auth.users set pw=$2 where id=$1", q.method === "DELETE" ? [id] : [id, b.password]); return send({ id }); }
    if (p.startsWith("/rest/v1/rpc/")) { const svc = q.headers.apikey === KEY, id = who(q.headers.authorization); return send(await rpc(p.split("/").pop()!, b, svc ? "service_role" : id ? "authenticated" : "anon", id, claims(q.headers.authorization)) ?? null); }
    send({}, 404);
  } catch (e: any) { if (e.code === "42883" && p.includes("/rpc/")) return send({ code: "PGRST202", message: "no function" }, 404); send({ code: e.code, message: e.message }, e.code === "42501" ? 403 : e.code === "P0001" || /^2/.test(e.code) ? 400 : 500); if (!["42501", "P0001"].includes(e.code)) console.error(p, e.message); }
});
const wss = new WebSocketServer({ server: srv }); const joined = new Map<any, { topic: string; ref: string }[]>();
wss.on("connection", (w) => { if (down) return w.terminate(); joined.set(w, []); w.on("close", () => joined.delete(w)); w.on("message", (d) => { const [jr, ref, topic, ev, pl] = JSON.parse(d.toString()); const ok = () => w.send(JSON.stringify([jr, ref, topic, "phx_reply", { status: "ok", response: { postgres_changes: [] } }])); if (ev === "phx_join") { const id = who(pl.access_token); if (topic !== `realtime:user:${id}`) return w.send(JSON.stringify([jr, ref, topic, "phx_reply", { status: "error", response: { reason: "Unauthorized" } }])); joined.get(w)!.push({ topic, ref: jr }); ok(); } else if (ev === "phx_leave") { joined.set(w, joined.get(w)!.filter((x) => x.topic !== topic)); ok(); } else if (ev === "heartbeat") ok(); }); });
const l = new pg.Client({ connectionString: "postgres://postgres:pg@localhost/hearth" }); await l.connect(); await l.query("listen rt");
l.on("notification", async (n) => { const r = (await db.query("select * from realtime.out where id=$1", [n.payload])).rows[0]; for (const [w, t] of joined) if (t.some((x) => x.topic === `realtime:${r.topic}`)) w.send(JSON.stringify([null, null, `realtime:${r.topic}`, "broadcast", { type: "broadcast", event: r.event, payload: r.payload }])); });
srv.listen(PORT, () => console.log("fake supabase ready"));
