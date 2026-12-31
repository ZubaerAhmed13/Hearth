// Local stand-in for Supabase, for tests only. Runs the real SQL and the real gate function.
import http from "node:http"; import crypto from "node:crypto"; import pg from "pg"; import { WebSocketServer } from "ws"; import webpush from "web-push";
import { handle } from "../supabase/functions/gate/core.ts";
const PORT = 9999, KEY = "service", db = new pg.Pool({ connectionString: "postgres://postgres:pg@localhost/hearth", max: 12 });
const jwt = (sub: string) => { const b = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url"); return `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`; };
const who = (t?: string) => { try { return JSON.parse(Buffer.from(t!.replace("Bearer ", "").split(".")[1], "base64url").toString()).sub as string; } catch { return null; } };
const session = async (id: string) => { const u = (await db.query("select * from auth.users where id=$1", [id])).rows[0]; const sid = (await db.query("insert into auth.sessions(user_id) values($1) returning id", [id])).rows[0].id; return { access_token: jwt(id), token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: sid, user: { id, email: u.email, aud: "authenticated" } }; };
const types: Record<string, Record<string, string>> = {}, links = new Map<string, string>(); let down = false; export const pushes: any[] = [];
async function rpc(fn: string, args: any, role: string, sub: string | null) {
  types[fn] ??= Object.fromEntries((await db.query("select unnest(proargnames) n, format_type(unnest(proargtypes::oid[]),null) t from pg_proc where proname=$1 and pronamespace='public'::regnamespace", [fn])).rows.map((r) => [r.n, r.t]));
  const k = Object.keys(args), c = await db.connect();
  try { await c.query("begin"); await c.query(`set local role ${role}`); if (sub) await c.query("select set_config('request.jwt.sub',$1,true)", [sub]);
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
    if (p === "/auth/v1/token") { if (u.searchParams.get("grant_type") === "password") { const r = (await db.query("select id from auth.users where email=$1 and pw=$2", [b.email, b.password])).rows[0]; return r ? send(await session(r.id)) : send({ code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400); } const r = (await db.query("select user_id from auth.sessions where id=$1", [b.refresh_token])).rows[0]; return r ? send(await session(r.user_id)) : send({ code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }, 400); }
    if (p === "/auth/v1/signup") { await db.query("insert into auth.users(email,pw) values($1,$2)", [b.email ?? null, b.password ?? null]); return send({}); }
    if (p === "/auth/v1/user") { const id = who(q.headers.authorization); return id ? send({ id, email: "x" }) : send({}, 401); }
    if (p === "/auth/v1/logout") { s.writeHead(204, cors); return s.end(); }
    if (p === "/auth/v1/verify") { const id = links.get(b.token_hash); links.delete(b.token_hash); return id ? send(await session(id)) : send({ msg: "bad" }, 403); }
    if (p.startsWith("/auth/v1/admin/") && q.headers.apikey !== KEY) return send({}, 401);
    if (p === "/auth/v1/admin/users") { const r = await db.query("insert into auth.users(email,pw) values($1,$2) on conflict do nothing returning id", [b.email, b.password]); return r.rows[0] ? send(r.rows[0]) : send({ msg: "already registered" }, 422); }
    if (p === "/auth/v1/admin/generate_link") { const id = (await db.query("select id from auth.users where email=$1", [b.email])).rows[0].id, t = crypto.randomUUID(); links.set(t, id); return send({ hashed_token: t }); }
    if (p.startsWith("/auth/v1/admin/users/")) { const id = p.split("/").pop(); await db.query(q.method === "DELETE" ? "delete from auth.users where id=$1" : "update auth.users set pw=$2 where id=$1", q.method === "DELETE" ? [id] : [id, b.password]); return send({ id }); }
    if (p.startsWith("/rest/v1/rpc/")) { const svc = q.headers.apikey === KEY, id = who(q.headers.authorization); return send(await rpc(p.split("/").pop()!, b, svc ? "service_role" : id ? "authenticated" : "anon", id) ?? null); }
    send({}, 404);
  } catch (e: any) { send({ code: e.code, message: e.message }, e.code === "42501" ? 403 : e.code === "P0001" || /^2/.test(e.code) ? 400 : 500); if (!["42501", "P0001"].includes(e.code)) console.error(p, e.message); }
});
const wss = new WebSocketServer({ server: srv }); const joined = new Map<any, { topic: string; ref: string }[]>();
wss.on("connection", (w) => { if (down) return w.terminate(); joined.set(w, []); w.on("close", () => joined.delete(w)); w.on("message", (d) => { const [jr, ref, topic, ev, pl] = JSON.parse(d.toString()); const ok = () => w.send(JSON.stringify([jr, ref, topic, "phx_reply", { status: "ok", response: { postgres_changes: [] } }])); if (ev === "phx_join") { const id = who(pl.access_token); if (topic !== `realtime:user:${id}`) return w.send(JSON.stringify([jr, ref, topic, "phx_reply", { status: "error", response: { reason: "Unauthorized" } }])); joined.get(w)!.push({ topic, ref: jr }); ok(); } else if (ev === "phx_leave") { joined.set(w, joined.get(w)!.filter((x) => x.topic !== topic)); ok(); } else if (ev === "heartbeat") ok(); }); });
const l = new pg.Client({ connectionString: "postgres://postgres:pg@localhost/hearth" }); await l.connect(); await l.query("listen rt");
l.on("notification", async (n) => { const r = (await db.query("select * from realtime.out where id=$1", [n.payload])).rows[0]; for (const [w, t] of joined) if (t.some((x) => x.topic === `realtime:${r.topic}`)) w.send(JSON.stringify([null, null, `realtime:${r.topic}`, "broadcast", { type: "broadcast", event: r.event, payload: r.payload }])); });
srv.listen(PORT, () => console.log("fake supabase ready"));
