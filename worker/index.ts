// File storage for Hearth. Every byte that enters or leaves storage passes the
// Vault below, which refuses anything that would go past the free limits.
import { DurableObject } from "cloudflare:workers";

export interface Env {
  FILES: R2Bucket;
  VAULT: DurableObjectNamespace<Vault>;
  ASSETS: Fetcher;
  SUPABASE_URL: string;
  SUPABASE_KEY: string;
  TEST_CAPS?: string; // only ever lowers the limits, for tests
}

// Cloudflare R2 free tier: 10 GB stored, 1,000,000 writes, 10,000,000 reads a month.
// These stay under it on purpose. Raising them can cost money.
const GB = 1_000_000_000;
const HARD = { chat: 4.9 * GB, link: 4.9 * GB, writes: 900_000, reads: 9_000_000 };
const MAX_FILE = { chat: 100 * 1024 * 1024, link: 3 * 1024 ** 3 };
const PART = 8 * 1024 * 1024;
const DAY = 86_400_000;

type Pool = "chat" | "link";
type Member = { id: string; name: string; owner: boolean };
type Row = { id: string; pool: Pool; owner: string; owner_name: string; name: string; mime: string; size: number; parts: number; upload_id: string | null; token: string; state: "up" | "ok"; created: number; expires: number | null; downloads: number };
type Res<T> = ({ ok: true } & T) | { ok: false; error: string; status: number };

const no = (error: string, status = 400) => ({ ok: false as const, error, status });
const id = (n = 24) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

export class Vault extends DurableObject<Env> {
  sql = this.ctx.storage.sql;
  caps = { ...HARD };
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    if (env.TEST_CAPS) {
      const t = JSON.parse(env.TEST_CAPS);
      for (const k of Object.keys(HARD) as (keyof typeof HARD)[]) if (t[k] !== undefined) this.caps[k] = Math.min(HARD[k], t[k]);
    }
    this.sql.exec(`create table if not exists files(id text primary key, pool text not null, owner text not null, owner_name text not null, name text not null, mime text not null,
        size integer not null, parts integer not null, upload_id text, token text not null, state text not null, created integer not null, expires integer, downloads integer not null default 0);
      create index if not exists files_pool on files(pool, size);
      create index if not exists files_owner on files(owner, created);
      create table if not exists parts(id text not null, n integer not null, etag text not null, primary key(id, n));
      create table if not exists meter(month text primary key, writes integer not null default 0, reads integer not null default 0);`);
  }

  private month() { return new Date().toISOString().slice(0, 7); }
  private used(pool: Pool) { return this.sql.exec<{ s: number }>("select coalesce(sum(size),0) s from files where pool=?", pool).one().s; }
  private meter() { return this.sql.exec<{ writes: number; reads: number }>("select writes, reads from meter where month=?", this.month()).toArray()[0] ?? { writes: 0, reads: 0 }; }
  /** Counts operations before they happen. False means the monthly cap is reached. */
  private spend(kind: "writes" | "reads", n: number) {
    if (this.meter()[kind] + n > this.caps[kind]) return false;
    this.sql.exec(`insert into meter(month, ${kind}) values(?, ?) on conflict(month) do update set ${kind} = ${kind} + excluded.${kind}`, this.month(), n);
    return true;
  }
  private get(fid: string) { return this.sql.exec<Row>("select * from files where id=?", fid).toArray()[0]; }
  private key(f: Row) { return `${f.pool}/${f.id}`; }

  async reserve(m: Member, pool: Pool, name: string, size: number, mime: string, days: number): Promise<Res<{ id: string; token: string; part: number; parts: number; expires: number | null }>> {
    if (!Number.isSafeInteger(size) || size < 1) return no("empty_file");
    if (size > MAX_FILE[pool]) return no("too_big", 413);
    if (this.used(pool) + size > this.caps[pool]) return no(pool === "chat" ? "chat_full" : "link_full", 507);
    const parts = Math.ceil(size / PART);
    if (this.meter().writes + parts + 2 > this.caps.writes) return no("month_full", 507);
    const now = Date.now();
    const f: Row = { id: id(), pool, owner: m.id, owner_name: m.name, name: name.slice(0, 200) || "file", mime: mime.slice(0, 100), size, parts, upload_id: null, token: id(), state: "up", created: now,
      expires: pool === "link" ? now + Math.min(Math.max(Math.round(days) || 3, 1), 7) * DAY : null, downloads: 0 };
    // Space is taken now, before the first byte, so parallel uploads cannot slip past the cap.
    this.sql.exec("insert into files(id,pool,owner,owner_name,name,mime,size,parts,upload_id,token,state,created,expires) values(?,?,?,?,?,?,?,?,?,?,?,?,?)",
      f.id, f.pool, f.owner, f.owner_name, f.name, f.mime, f.size, f.parts, null, f.token, f.state, f.created, f.expires);
    if (parts > 1) {
      if (!this.spend("writes", 1)) { this.sql.exec("delete from files where id=?", f.id); return no("month_full", 507); }
      try {
        const up = await this.env.FILES.createMultipartUpload(this.key(f));
        this.sql.exec("update files set upload_id=? where id=?", up.uploadId, f.id);
      } catch { this.sql.exec("delete from files where id=?", f.id); return no("storage_error", 502); }
    }
    await this.schedule();
    return { ok: true, id: f.id, token: f.token, part: PART, parts, expires: f.expires };
  }

  startPart(fid: string, token: string, n: number, len: number): Res<{ key: string; upload: string | null }> {
    const f = this.get(fid);
    if (!f || f.token !== token) return no("not_found", 404);
    if (f.state !== "up") return no("already_done", 409);
    const want = n === f.parts ? f.size - PART * (f.parts - 1) : PART;
    if (!Number.isInteger(n) || n < 1 || n > f.parts || len !== want) return no("bad_part");
    if (!this.spend("writes", 1)) return no("month_full", 507);
    return { ok: true, key: this.key(f), upload: f.upload_id };
  }
  endPart(fid: string, n: number, etag: string) {
    if (!this.get(fid)) return false;
    this.sql.exec("insert or replace into parts(id,n,etag) values(?,?,?)", fid, n, etag);
    return true;
  }
  status(fid: string, token: string): Res<{ done: number[]; parts: number; part: number; state: string }> {
    const f = this.get(fid);
    if (!f || f.token !== token) return no("not_found", 404);
    return { ok: true, state: f.state, parts: f.parts, part: PART, done: this.sql.exec<{ n: number }>("select n from parts where id=? order by n", fid).toArray().map((r) => r.n) };
  }
  async finish(fid: string, token: string): Promise<Res<{ id: string; expires: number | null }>> {
    const f = this.get(fid);
    if (!f || f.token !== token) return no("not_found", 404);
    if (f.state === "ok") return { ok: true, id: f.id, expires: f.expires };
    const done = this.sql.exec<{ n: number; etag: string }>("select n, etag from parts where id=? order by n", fid).toArray();
    if (done.length !== f.parts) return no("missing_parts", 409);
    if (f.upload_id) {
      if (!this.spend("writes", 1)) return no("month_full", 507);
      try { await this.env.FILES.resumeMultipartUpload(this.key(f), f.upload_id).complete(done.map((d) => ({ partNumber: d.n, etag: d.etag }))); }
      catch (e) {
        if (this.get(fid)?.state !== "ok") { console.error("complete", e); return no("storage_error", 502); }
      }
    }
    this.sql.exec("update files set state='ok', upload_id=null where id=?", fid);
    this.sql.exec("delete from parts where id=?", fid);
    return { ok: true, id: f.id, expires: f.expires };
  }

  open(fid: string, count: boolean): Res<{ key: string; name: string; mime: string; size: number; pool: Pool }> {
    const f = this.get(fid);
    if (!f || f.state !== "ok" || (f.expires && f.expires < Date.now())) return no("not_found", 404);
    if (!this.spend("reads", 1)) return no("month_full", 507);
    if (count && f.pool === "link") this.sql.exec("update files set downloads=downloads+1 where id=?", fid);
    return { ok: true, key: this.key(f), name: f.name, mime: f.mime, size: f.size, pool: f.pool };
  }
  info(fid: string): Res<{ name: string; size: number; mime: string; from: string; expires: number | null }> {
    const f = this.get(fid);
    if (!f || f.pool !== "link" || f.state !== "ok" || (f.expires && f.expires < Date.now())) return no("not_found", 404);
    return { ok: true, name: f.name, size: f.size, mime: f.mime, from: f.owner_name, expires: f.expires };
  }

  overview(m: Member) {
    const t = this.meter();
    const list = (pool: Pool, order: string, all: boolean) => this.sql.exec<Row>(`select * from files where pool=? and state='ok' ${all ? "" : "and owner=?"} order by ${order} limit 100`, ...(all ? [pool] : [pool, m.id])).toArray()
      .filter((f) => !f.expires || f.expires > Date.now())
      .map((f) => ({ id: f.id, name: f.name, size: f.size, mime: f.mime, created: f.created, expires: f.expires, downloads: f.downloads, by: f.owner_name, mine: f.owner === m.id }));
    return { chat: { used: this.used("chat"), cap: this.caps.chat }, link: { used: this.used("link"), cap: this.caps.link }, writes: { used: t.writes, cap: this.caps.writes }, reads: { used: t.reads, cap: this.caps.reads },
      links: list("link", "created desc", m.owner), big: list("chat", "size desc", m.owner) };
  }

  async remove(fid: string, m: Member | null, token: string | null): Promise<Res<{}>> {
    const f = this.get(fid);
    if (!f) return { ok: true };
    if (!(m && (m.owner || m.id === f.owner)) && token !== f.token) return no("not_yours", 403);
    await this.erase(f);
    return { ok: true };
  }
  /** Storage first, then the record: if storage fails, the space stays counted. */
  private async erase(f: Row) {
    if (f.upload_id) await this.env.FILES.resumeMultipartUpload(this.key(f), f.upload_id).abort().catch((e) => { if (!/not exist|no such|not found|10024/i.test(String(e))) throw e; });
    await this.env.FILES.delete(this.key(f));
    this.sql.exec("delete from parts where id=?", f.id);
    this.sql.exec("delete from files where id=?", f.id);
  }

  private async schedule() {
    const next = this.sql.exec<{ t: number | null }>("select min(case when state='up' then created + ? else expires end) t from files", DAY).one().t;
    if (next) await this.ctx.storage.setAlarm(Math.max(next + 1000, Date.now() + 1000)); else await this.ctx.storage.deleteAlarm();
  }
  async alarm() {
    const now = Date.now();
    const old = this.sql.exec<Row>("select * from files where (state='up' and created + ? <= ?) or (expires is not null and expires <= ?) limit 50", DAY, now, now).toArray();
    let failed = false;
    for (const f of old) await this.erase(f).catch((e) => { failed = true; console.error("cleanup", e); });
    if (failed) await this.ctx.storage.setAlarm(now + 600_000); else await this.schedule();
  }
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });
const reply = (r: Res<object>) => (r.ok ? json(r) : json({ error: r.error }, r.status));

const seen = new Map<string, { m: Member; until: number }>();
async function member(req: Request, env: Env): Promise<Member | null> {
  const t = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!t) return null;
  const hit = seen.get(t);
  if (hit && hit.until > Date.now()) return hit.m;
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/whoami`, { method: "POST", headers: { apikey: env.SUPABASE_KEY, authorization: `Bearer ${t}`, "content-type": "application/json" }, body: "{}" });
  if (!r.ok) return null;
  const m = (await r.json()) as Member | null;
  if (!m?.id) return null;
  if (seen.size > 500) seen.clear();
  seen.set(t, { m, until: Date.now() + 60_000 });
  return m;
}

const INLINE = /^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|quicktime|ogg)|audio\/[a-z0-9.+-]+)$/;

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url), p = url.pathname.split("/").filter(Boolean);
    if (p[0] !== "api" && p[0] !== "f") return env.ASSETS.fetch(req);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const vault = env.VAULT.get(env.VAULT.idFromName("main"));
    try {
      if (p[0] === "f" && p[1]) return await download(req, url, p[1], vault, env);
      const k = url.searchParams.get("k") ?? "";
      if (p[1] === "share" && p[2] && req.method === "GET") return reply(await vault.info(p[2]));
      if (p[1] === "storage" && req.method === "GET") {
        const m = await member(req, env);
        return m ? json(await vault.overview(m)) : json({ error: "not_signed_in" }, 401);
      }
      if (p[1] === "files") {
        if (!p[2] && req.method === "POST") {
          const m = await member(req, env);
          if (!m) return json({ error: "not_signed_in" }, 401);
          const b = (await req.json()) as any;
          return reply(await vault.reserve(m, b.pool === "link" ? "link" : "chat", String(b.name ?? ""), Number(b.size), String(b.mime ?? ""), Number(b.days)));
        }
        if (p[2] && !p[3] && req.method === "DELETE") return reply(await vault.remove(p[2], await member(req, env), k || null));
        if (p[2] && p[3] === "status" && req.method === "GET") return reply(await vault.status(p[2], k));
        if (p[2] && p[3] === "done" && req.method === "POST") return reply(await vault.finish(p[2], k));
        if (p[2] && p[3] && req.method === "PUT") {
          const n = Number(p[3]), len = Number(req.headers.get("content-length"));
          const s = await vault.startPart(p[2], k, n, len);
          if (!s.ok) return reply(s);
          if (!req.body) return json({ error: "bad_part" }, 400);
          const etag = s.upload ? (await env.FILES.resumeMultipartUpload(s.key, s.upload).uploadPart(n, req.body)).etag : (await env.FILES.put(s.key, req.body))!.etag;
          // Cancelled while this part was in flight: leave nothing behind uncounted.
          if (!(await vault.endPart(p[2], n, etag))) { await env.FILES.delete(s.key); return json({ error: "not_found" }, 404); }
          return json({ ok: true });
        }
      }
      return json({ error: "not_found" }, 404);
    } catch (e) {
      // If the free daily allowance runs out Cloudflare throws here, so nothing gets through.
      console.error(e);
      return json({ error: "busy" }, 503);
    }
  },
} satisfies ExportedHandler<Env>;

async function download(req: Request, url: URL, fid: string, vault: DurableObjectStub<Vault>, env: Env) {
  if (req.method !== "GET" && req.method !== "HEAD") return json({ error: "not_found" }, 405);
  if (req.headers.get("if-none-match") === `"${fid}"`) return new Response(null, { status: 304 });
  const range = req.headers.get("range");
  const r = await vault.open(fid, req.method === "GET" && (!range || /^bytes=0-/.test(range)));
  if (!r.ok) return reply(r);
  const inline = INLINE.test(r.mime) && !url.searchParams.has("dl");
  const h = new Headers({
    "content-type": inline ? r.mime : "application/octet-stream",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(r.name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`,
    "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "referrer-policy": "no-referrer",
    "cache-control": r.pool === "chat" ? "private, max-age=31536000, immutable" : "private, no-cache",
    "accept-ranges": "bytes", etag: `"${fid}"`, "access-control-allow-origin": "*",
  });
  let from = 0, to = r.size - 1, status = 200;
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  const ifRange = req.headers.get("if-range");
  if (m && (m[1] || m[2]) && (!ifRange || ifRange === `"${fid}"`)) {
    if (m[1]) { from = Number(m[1]); if (m[2]) to = Math.min(Number(m[2]), to); } else from = Math.max(0, r.size - Number(m[2]));
    if (from > to) return new Response(null, { status: 416, headers: { "content-range": `bytes */${r.size}` } });
    status = 206; h.set("content-range", `bytes ${from}-${to}/${r.size}`);
  }
  h.set("content-length", String(to - from + 1));
  if (req.method === "HEAD") return new Response(null, { status, headers: h });
  const o = await env.FILES.get(r.key, { range: { offset: from, length: to - from + 1 } });
  if (!o) return json({ error: "not_found" }, 404);
  return new Response(o.body, { status, headers: h });
}
