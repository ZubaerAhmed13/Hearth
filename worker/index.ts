// File storage for Hearth. Every byte that enters or leaves storage passes the
// Vault below, which refuses anything that would go past the free limits.
import { DurableObject } from "cloudflare:workers";
import { type Meeting, type Report, Room, ping, until } from "./room";
import { type Plan, nextAt } from "../src/meet/when";
import { type Arcade, arcadeOf } from "./arcade";
import { type Cup, cupOf, isCup, newCup, newTable, wishCup } from "./cup";
import { type Table, callOut, setup } from "./table";
export { Room } from "./room";
export { Arcade } from "./arcade";
export { Table } from "./table";
export { Cup } from "./cup";
import { type Ask, type Keeper, keeperOf } from "./keeper";
export { Keeper } from "./keeper";

export interface Env {
  FILES: R2Bucket;
  VAULT: DurableObjectNamespace<Vault>;
  ROOM: DurableObjectNamespace<Room>;
  TABLE: DurableObjectNamespace<Table>;
  ARCADE: DurableObjectNamespace<Arcade>;
  CUP: DurableObjectNamespace<Cup>;
  KEEPER: DurableObjectNamespace<Keeper>;
  CALLS_APP_ID?: string;
  CALLS_SECRET?: string;
  CALLS_URL?: string; // only for tests
  AI?: Ai;
  AI_URL?: string; // only for tests
  ASSETS: Fetcher;
  SUPABASE_URL: string;
  SUPABASE_KEY: string;
  TEST_CAPS?: string; // only ever lowers the limits, for tests
}

// Cloudflare R2 free tier: 10 GB stored, 1,000,000 writes, 10,000,000 reads a month.
// These stay under it on purpose. Raising them can cost money. What is left, 0.15 GB of it, is for the backups (keeper.ts).
const GB = 1_000_000_000;
// Captions: Workers AI gives 10,000 units a day for free, and one minute of speech costs about 47. This stops at 180 minutes a day.
// Meetings: Cloudflare Realtime sends 1,000 GB a month for free. The count here is on the high side, and stops at 800.
const HARD = { chat: 4.9 * GB, link: 4.9 * GB, writes: 900_000, reads: 9_000_000, meet: 800 * GB, ai: 180 * 60 };
const MAX_FILE = { chat: 100 * 1024 * 1024, link: 3 * 1024 ** 3 };
const PART = 8 * 1024 * 1024;
const DAY = 86_400_000;

type Pool = "chat" | "link";
type Member = { id: string; name: string; owner: boolean; avatar?: string | null };
type Row = { id: string; pool: Pool; owner: string; owner_name: string; name: string; mime: string; size: number; parts: number; upload_id: string | null; token: string; state: "up" | "ok"; created: number; expires: number | null; downloads: number; once: number; drop_id: string | null; sender: string | null; fresh: number };
/** A link with which somebody without an account may send files to one member, until it ends or is closed. */
type Drop = { id: string; code: string; owner: string; owner_name: string; note: string; created: number; expires: number; room: number; most: number; got: number; files: number; pin: string | null; tries: number; apps: number };
type Res<T> = ({ ok: true } & T) | { ok: false; error: string; status: number };

const no = (error: string, status = 400) => ({ ok: false as const, error, status });
const id = (n = 24) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

/** Names come from other people: no control characters, nothing that turns the writing direction around to hide an ending, no folders. */
const clean = (s: string, n: number) => s.normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, "").replace(/[\\/]/g, "-").replace(/\s+/g, " ").trim().slice(0, n);
const hash = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, "0")).join("");
/** Things that run when they are opened. */
const PROGRAM = /\.(exe|msi|msix|msixbundle|appx|bat|cmd|com|scr|pif|ps1|psm1|vbs|vbe|js|jse|mjs|wsf|wsh|hta|cpl|dll|sys|lnk|url|reg|jar|apk|aab|xapk|ipa|app|dmg|pkg|deb|rpm|run|sh|bash|command|workflow|scpt|gadget|msc|inf|chm|docm|dotm|xlsm|xltm|xlam|pptm|potm|ppam|one|iso|img|vhd|vhdx|html?|xhtml|mhtml?|svg|swf)[. ]*$/i;
/** A program that was given another name still begins like one. */
function runs(b: Uint8Array) { const h = (...x: number[]) => x.every((v, i) => b[i] === v), t = new TextDecoder("latin1").decode(b.subarray(0, 64)); return h(0x4d, 0x5a) || h(0x7f, 0x45, 0x4c, 0x46) || h(0xca, 0xfe, 0xba, 0xbe) || h(0xcf, 0xfa, 0xed, 0xfe) || h(0xce, 0xfa, 0xed, 0xfe) || h(0xfe, 0xed, 0xfa, 0xcf) || h(0x4c, 0, 0, 0, 1, 0x14, 2, 0) || /^#!/.test(t) || /^\s*<(!doctype html|html|script)/i.test(t) || (h(0x50, 0x4b, 3, 4) && /AndroidManifest\.xml|META-INF\/MANIFEST\.MF/.test(new TextDecoder("latin1").decode(b.subarray(0, 4096)))); }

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
      create table if not exists meter(month text primary key, writes integer not null default 0, reads integer not null default 0);
      create table if not exists meet_meter(month text primary key, bytes integer not null default 0);
      create table if not exists meetings(id text primary key, title text not null, owner text not null, by_name text not null, created integer not null, expires integer not null);`);
    if (!this.sql.exec("select 1 from pragma_table_info('meetings') where name='call'").toArray().length) this.sql.exec("alter table meetings add column call integer not null default 0");
    if (!this.sql.exec("select 1 from pragma_table_info('meetings') where name='info'").toArray().length) this.sql.exec("alter table meetings add column info text not null default '{}'");
    this.sql.exec(`create table if not exists ai_meter(day text primary key, secs real not null default 0);
      create table if not exists reports(id text primary key, owner text not null, at integer not null, data text not null);`);
    if (!this.sql.exec("select 1 from pragma_table_info('files') where name='once'").toArray().length) this.sql.exec("alter table files add column once integer not null default 0");
    if (!this.sql.exec("select 1 from pragma_table_info('files') where name='drop_id'").toArray().length) for (const c of ["drop_id text", "sender text", "fresh integer not null default 0"]) this.sql.exec(`alter table files add column ${c}`);
    this.sql.exec(`create table if not exists drops(id text primary key, code text not null unique, owner text not null, owner_name text not null, note text not null, created integer not null, expires integer not null,
      room integer not null, most integer not null, got integer not null default 0, files integer not null default 0, pin text, tries integer not null default 0, apps integer not null default 0); create index if not exists files_drop on files(drop_id);`);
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
  /** For the backups, which share the same free limits. */
  pay(kind: "writes" | "reads", n: number) { return this.spend(kind, n); }
  private get(fid: string) { return this.sql.exec<Row>("select * from files where id=?", fid).toArray()[0]; }
  private key(f: Row) { return `${f.pool}/${f.id}`; }

  async reserve(m: Member, pool: Pool, name: string, size: number, mime: string, days: number, keep = 0, once = false, from?: { drop: string; sender: string }): Promise<Res<{ id: string; token: string; part: number; parts: number; expires: number | null }>> {
    if (!Number.isSafeInteger(size) || size < 1) return no("empty_file");
    if (size > MAX_FILE[pool]) return no("too_big", 413);
    if (this.used(pool) + size > this.caps[pool]) return no(pool === "chat" ? "chat_full" : "link_full", 507);
    const parts = Math.ceil(size / PART);
    if (this.meter().writes + parts + 2 > this.caps.writes) return no("month_full", 507);
    const now = Date.now();
    const f: Row = { id: id(), pool, owner: m.id, owner_name: m.name, name: clean(name, 200) || "file", mime: mime.slice(0, 100), size, parts, upload_id: null, token: id(), state: "up", created: now,
      expires: pool === "link" ? now + Math.min(Math.max(Math.round(days) || 3, 1), 7) * DAY : once ? now + 14 * DAY : keep >= 1 ? now + Math.min(Math.ceil(keep), 91) * DAY : null, downloads: 0, once: +(once && pool === "chat"), drop_id: from?.drop ?? null, sender: from?.sender ?? null, fresh: +!!from };
    // Space is taken now, before the first byte, so parallel uploads cannot slip past the cap.
    this.sql.exec("insert into files(id,pool,owner,owner_name,name,mime,size,parts,upload_id,token,state,created,expires,once,drop_id,sender,fresh) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      f.id, f.pool, f.owner, f.owner_name, f.name, f.mime, f.size, f.parts, null, f.token, f.state, f.created, f.expires, f.once, f.drop_id, f.sender, f.fresh);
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

  startPart(fid: string, token: string, n: number, len: number): Res<{ key: string; upload: string | null; look: boolean }> {
    const f = this.get(fid);
    if (!f || f.token !== token) return no("not_found", 404);
    if (f.state !== "up") return no("already_done", 409);
    const d = f.drop_id ? this.dropOf(f.drop_id) : null; if (f.drop_id && !d) return no("drop_over", 410);
    const want = n === f.parts ? f.size - PART * (f.parts - 1) : PART;
    if (!Number.isInteger(n) || n < 1 || n > f.parts || len !== want) return no("bad_part");
    if (!this.spend("writes", 1)) return no("month_full", 507);
    return { ok: true, key: this.key(f), upload: f.upload_id, look: n === 1 && !!d && !d.apps };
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
    if (f.drop_id && !this.dropOf(f.drop_id)) return no("drop_over", 410);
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

  /** What somebody has to prove before a file is read. Files sent by link are open to whoever has the link. */
  peek(fid: string) { const f = this.get(fid); return f && f.state === "ok" && !(f.expires && f.expires < Date.now()) ? { pool: f.pool, owner: f.owner, once: !!f.once, mine: !!f.drop_id } : null; }
  open(fid: string, count: boolean): Res<{ key: string; name: string; mime: string; size: number; pool: Pool; once: boolean; safe: boolean }> {
    const f = this.get(fid);
    if (!f || f.state !== "ok" || (f.expires && f.expires < Date.now())) return no("not_found", 404);
    if (!this.spend("reads", 1)) return no("month_full", 507);
    if (count && f.pool === "link") this.sql.exec("update files set downloads=downloads+1, fresh=0 where id=?", fid);
    return { ok: true, key: this.key(f), name: f.name, mime: f.mime, size: f.size, pool: f.pool, once: !!f.once, safe: !f.sender };
  }
  info(fid: string): Res<{ name: string; size: number; mime: string; from: string; expires: number | null }> {
    const f = this.get(fid);
    if (!f || f.pool !== "link" || f.drop_id || f.state !== "ok" || (f.expires && f.expires < Date.now())) return no("not_found", 404);
    return { ok: true, name: f.name, size: f.size, mime: f.mime, from: f.owner_name, expires: f.expires };
  }

  overview(m: Member) {
    const t = this.meter();
    const list = (pool: Pool, order: string, all: boolean) => this.sql.exec<Row & { rowid: number }>(`select rowid, * from files where pool=? and state='ok' ${all ? "" : "and owner=?"} order by ${order} limit 100`, ...(all ? [pool] : [pool, m.id])).toArray()
      .filter((f) => !f.expires || f.expires > Date.now())
      .map((f) => { // Someone else's file from a chat: the manager can see how big it is and delete it, but not what it is.
        const hide = (pool === "chat" || !!f.drop_id) && f.owner !== m.id;
        return { id: hide ? `~${f.rowid}` : f.id, name: hide ? { image: "Photo", video: "Video", audio: "Voice message" }[f.mime.split("/")[0]] ?? "File" : f.name, size: f.size, mime: f.mime, created: f.created, expires: f.expires, downloads: f.downloads, by: f.owner_name, mine: f.owner === m.id, private: !!f.drop_id };
      });
    if (!m.owner) return { links: list("link", "created desc", false).filter((f) => !f.private) }; // how full everything is, is the manager's business
    return { chat: { used: this.used("chat"), cap: this.caps.chat }, link: { used: this.used("link"), cap: this.caps.link }, writes: { used: t.writes, cap: this.caps.writes }, reads: { used: t.reads, cap: this.caps.reads }, meet: { used: this.meetUsed(), cap: this.caps.meet },
      links: list("link", "created desc", m.owner).filter((f) => !f.private), drops: this.sql.exec<Drop>("select * from drops where expires>? order by created desc limit 100", Date.now()).toArray().map((d) => ({ id: d.id, by: d.owner_name, mine: d.owner === m.id, until: d.expires, files: d.files, got: d.got })), big: [...list("chat", "size desc", true), ...list("link", "size desc", true).filter((f) => f.private && !f.mine)].sort((x, y) => y.size - x.size) };
  }

  // ---- files from guests
  private dropOf(i: string) { return this.sql.exec<Drop>("select * from drops where id=? and expires>?", i, Date.now()).toArray()[0]; }
  private byCode(code: string) { return this.sql.exec<Drop>("select * from drops where code=? and expires>?", code, Date.now()).toArray()[0]; }
  async dropNew(m: Member, b: any): Promise<Res<{ id: string; code: string; until: number }>> {
    const now = Date.now(); if (this.sql.exec<{ c: number }>("select count(*) c from drops where owner=? and expires>?", m.id, now).one().c >= 5) return no("many_drops");
    const hours = [1, 6, 24, 72, 168].includes(b.hours) ? b.hours : 24, room = Math.min(Math.max(Number(b.room) || GB, 1e6), MAX_FILE.link), most = Math.min(Math.max(Math.round(Number(b.most)) || 10, 1), 50), pin = /^\d{4,8}$/.test(String(b.pin ?? "")) ? String(b.pin) : null;
    const d = { id: id(), code: [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, "0")).join(""), until: now + hours * 3_600_000 };
    this.sql.exec("insert into drops(id,code,owner,owner_name,note,created,expires,room,most,pin,apps) values(?,?,?,?,?,?,?,?,?,?,?)", d.id, d.code, m.id, m.name, clean(String(b.note ?? ""), 80), now, d.until, room, most, pin && (await hash(d.id + pin)), +(b.apps === true));
    await this.schedule(); return { ok: true, ...d };
  }
  drops(m: Member) {
    const now = Date.now();
    return { open: this.sql.exec<Drop>("select * from drops where owner=? and expires>? order by created desc", m.id, now).toArray().map((d) => ({ id: d.id, code: d.code, note: d.note, until: d.expires, room: d.room, most: d.most, got: d.got, files: d.files, pin: !!d.pin, apps: !!d.apps, busy: this.sql.exec<{ c: number }>("select count(*) c from files where drop_id=? and state='up'", d.id).one().c })),
      got: this.sql.exec<Row>("select * from files where owner=? and drop_id is not null and state='ok' and expires>? order by created desc limit 200", m.id, now).toArray().map((f) => ({ id: f.id, name: f.name, size: f.size, mime: f.mime, created: f.created, expires: f.expires!, from: f.sender ?? "", fresh: !!f.fresh })) };
  }
  dropSeen(m: Member) { this.sql.exec("update files set fresh=0 where owner=? and fresh=1 and state='ok'", m.id); }
  /** Closes a link at once. What is still on its way is stopped and thrown away; what has arrived stays. */
  async dropGone(m: Member, i: string): Promise<Res<{}>> {
    const d = this.sql.exec<Drop>("select * from drops where id=?", i).toArray()[0]; if (!d) return { ok: true }; if (d.owner !== m.id && !m.owner) return no("not_yours", 403);
    await this.dropEnd(d.id); return { ok: true };
  }
  /** All links of somebody who no longer has access. */
  async dropsOff(uid: string) { for (const d of this.sql.exec<Drop>("select * from drops where owner=?", uid).toArray()) await this.dropEnd(d.id); }
  private async dropEnd(i: string) { this.sql.exec("delete from drops where id=?", i); for (const f of this.sql.exec<Row>("select * from files where drop_id=? and state='up'", i).toArray()) await this.erase(f); }
  dropInfo(code: string): Res<{ by: string; note: string; until: number; left: number; files: number; pin: boolean; apps: boolean }> { const d = this.byCode(code); return d ? { ok: true, by: d.owner_name, note: d.note, until: d.expires, left: Math.max(0, d.room - d.got), files: Math.max(0, d.most - d.files), pin: !!d.pin, apps: !!d.apps } : no("drop_over", 410); }
  /** A guest wants to send something. Without a size this only checks the PIN. */
  async dropPut(code: string, b: any): Promise<Res<object>> {
    let d = this.byCode(code); if (!d) return no("drop_over", 410);
    if (d.pin) { const given = await hash(d.id + String(b.pin ?? "").slice(0, 12)); d = this.byCode(code); if (!d) return no("drop_over", 410); if (given !== d.pin) { if (d.tries + 1 >= 8) { await this.dropEnd(d.id); return no("drop_over", 410); } this.sql.exec("update drops set tries=tries+1 where id=?", d.id); return no("bad_pin", 403); } }
    if (b.size === undefined) return { ok: true };
    const name = clean(String(b.name ?? ""), 200) || "file", size = Number(b.size), sender = clean(String(b.from ?? ""), 40); if (!sender) return no("bad_name");
    if (!d.apps && PROGRAM.test(name)) return no("no_programs"); if (!Number.isSafeInteger(size) || size < 1) return no("empty_file"); if (d.files >= d.most) return no("drop_count"); if (d.got + size > d.room) return no("drop_big", 413);
    // Counted before the first byte, so many uploads at once can't go past what the member allowed.
    this.sql.exec("update drops set got=got+?, files=files+1 where id=?", size, d.id);
    const r = await this.reserve({ id: d.owner, name: d.owner_name, owner: false }, "link", name, size, String(b.mime ?? ""), 7, 0, false, { drop: d.id, sender });
    if (!r.ok) this.sql.exec("update drops set got=got-?, files=files-1 where id=?", size, d.id); return r;
  }
  /** The member decides that a file from a guest may be passed on by link. */
  dropPass(m: Member, fid: string): Res<{}> { const f = this.get(fid); if (!f || f.owner !== m.id || !f.drop_id || f.state !== "ok") return no("not_found", 404); this.sql.exec("update files set drop_id=null, fresh=0 where id=?", fid); return { ok: true }; }
  /** Who should hear about a file that has just arrived. */
  arrived(fid: string) { const f = this.get(fid); return f?.drop_id && f.state === "ok" ? f.drop_id : null; }

  private meetUsed() { return this.sql.exec<{ bytes: number }>("select bytes from meet_meter where month=?", this.month()).toArray()[0]?.bytes ?? 0; }
  meetSpend(bytes: number) {
    if (this.meetUsed() + bytes > this.caps.meet) return false;
    this.sql.exec("insert into meet_meter(month,bytes) values(?,?) on conflict(month) do update set bytes=bytes+excluded.bytes", this.month(), bytes);
    return true;
  }
  private aiUsed() { return this.sql.exec<{ secs: number }>("select secs from ai_meter where day=?", new Date().toISOString().slice(0, 10)).toArray()[0]?.secs ?? 0; }
  /** Seconds of speech that can still become captions today. */
  aiLeft() { return Math.max(0, Math.floor(this.caps.ai - this.aiUsed())); }
  aiSpend(secs: number) {
    if (this.aiUsed() + secs > this.caps.ai) return false; const day = new Date().toISOString().slice(0, 10);
    this.sql.exec("delete from ai_meter where day<>?", day); this.sql.exec("insert into ai_meter(day,secs) values(?,?) on conflict(day) do update set secs=secs+excluded.secs", day, secs);
    return true;
  }
  /** A call from a chat is not listed, and is gone when everyone has left. */
  async meetNew(m: Member, title: string, call = false, more: Partial<Meeting> = {}): Promise<Res<{ id: string }>> {
    const now = Date.now();
    this.sql.exec("delete from meetings where expires<=?", now);
    if (this.meetUsed() >= this.caps.meet * 0.995) return no("meet_full", 507);
    if (this.sql.exec<{ c: number }>("select count(*) c from meetings where owner=? and call=?", m.id, +call).one().c >= (call ? 60 : 40)) return no(call ? "busy" : "too_many");
    const x: Meeting = { ...more, id: id(16), title: title.replace(/\s+/g, " ").trim().slice(0, 80) || `${m.name}'s meeting`, owner: m.id, by: m.name, created: now, expires: call ? now + DAY / 2 : until(more, now), call };
    await this.env.ROOM.get(this.env.ROOM.idFromName(x.id)).create(x);
    this.sql.exec("insert into meetings(id,title,owner,by_name,created,expires,call,info) values(?,?,?,?,?,?,?,?)", x.id, x.title, x.owner, x.by, x.created, x.expires, +call, JSON.stringify(more));
    return { ok: true, id: x.id };
  }
  private info_(mid: string) { return this.sql.exec<{ title: string; by_name: string; info: string; created: number; expires: number; owner: string }>("select title, by_name, info, created, expires, owner from meetings where id=? and expires>?", mid, Date.now()).toArray()[0]; }
  /** What anyone with the link may know before they are let in. */
  meetInfo(mid: string): Res<{ title: string; by: string; access?: string } & Partial<Plan>> {
    const x = this.info_(mid); if (!x) return no("not_found", 404);
    const { start, mins, tz, rep, until, access } = JSON.parse(x.info) as Partial<Meeting>; return { ok: true, title: x.title, by: x.by_name, start, mins, tz, rep, until, access };
  }
  /** Settings of several meetings at once, for the person's own list. */
  meetMany(ids: string[]) { return Object.fromEntries(ids.slice(0, 200).map((i) => [i, this.info_(i)]).filter(([, x]) => x).map(([i, x]: any) => { const { access, guests, allow } = JSON.parse(x.info); return [i, { access: access ?? "members", guests: guests ?? "lobby", allow, expires: x.expires }]; })); }
  /** Meetings from before the list moved to the database. */
  meetOld(m: Member) { return this.sql.exec<{ id: string; title: string; created: number; expires: number; info: string }>("select id,title,created,expires,info from meetings where owner=? and call=0 and expires>? order by created desc", m.id, Date.now()).toArray(); }
  meetSet(mid: string, p: Partial<Meeting>, title?: string) { const x = this.info_(mid); if (!x) return; const info = { ...JSON.parse(x.info), ...p }; this.sql.exec("update meetings set info=?, title=?, expires=? where id=?", JSON.stringify(info), title ?? x.title, until(info, x.created), mid); return until(info, x.created); }
  meetOwned(m: Member, mid: string, only = false) { return (m.owner && !only) || !!this.sql.exec("select 1 from meetings where id=? and owner=?", mid, m.id).toArray().length; }
  meetGone(mid: string) { this.sql.exec("delete from meetings where id=?", mid); }
  /** Who was there, for the organizer only. Kept for 90 days. */
  meetReport(owner: string, r: Report) {
    this.sql.exec("delete from reports where at<?", Date.now() - 90 * DAY); this.sql.exec("insert into reports(id,owner,at,data) values(?,?,?,?)", id(12), owner, r.from, JSON.stringify(r));
    this.sql.exec("delete from reports where owner=? and id not in (select id from reports where owner=? order by at desc limit 100)", owner, owner);
  }
  reports(m: Member) { return this.sql.exec<{ id: string; at: number; data: string }>("select id,at,data from reports where owner=? and at>? order by at desc", m.id, Date.now() - 90 * DAY).toArray().map((x) => ({ id: x.id, ...(JSON.parse(x.data) as Report) })); }
  reportGone(m: Member, rid: string) { this.sql.exec("delete from reports where owner=? and (id=? or ?='all')", m.id, rid, rid); }

  async remove(fid: string, m: Member | null, token: string | null): Promise<Res<{}>> {
    const f = fid[0] === "~" && m?.owner ? this.sql.exec<Row>("select * from files where rowid=?", Number(fid.slice(1)) || 0).toArray()[0] : this.get(fid);
    if (!f) return { ok: true };
    // A view-once file is only known to people who just opened it, and is deleted when the last one has seen it.
    if (!(m && (m.owner || m.id === f.owner || f.once)) && token !== f.token) return no("not_yours", 403);
    if (f.drop_id) { if (f.state === "ok" && !(m && (m.owner || m.id === f.owner))) return no("not_yours", 403); if (f.state === "up") this.sql.exec("update drops set got=got-?, files=files-1 where id=?", f.size, f.drop_id); }
    await this.erase(f);
    return { ok: true };
  }
  /** Everything a deleted person stored, except files that are still shown in a chat. */
  async removeOwner(uid: string, keep: string[]) {
    const stay = new Set(keep); await this.dropsOff(uid);
    for (const x of this.sql.exec<{ id: string }>("select id from meetings where owner=?", uid).toArray()) { await this.env.ROOM.get(this.env.ROOM.idFromName(x.id)).end("ended"); this.meetGone(x.id); }
    this.sql.exec("delete from reports where owner=?", uid);
    const all = this.sql.exec<Row>("select * from files where owner=?", uid).toArray().filter((f) => !stay.has(f.id));
    for (const f of all.filter((f) => f.upload_id)) await this.erase(f);
    const done = all.filter((f) => !f.upload_id);
    for (let i = 0; i < done.length; i += 500) {
      const some = done.slice(i, i + 500);
      await this.env.FILES.delete(some.map((f) => this.key(f)));
      for (const f of some) { this.sql.exec("delete from parts where id=?", f.id); this.sql.exec("delete from files where id=?", f.id); }
    }
    return { ok: true as const, removed: all.length };
  }
  /** Storage first, then the record: if storage fails, the space stays counted. */
  private async erase(f: Row) {
    if (f.upload_id) await this.env.FILES.resumeMultipartUpload(this.key(f), f.upload_id).abort().catch((e) => { if (!/not exist|no such|not found|10024/i.test(String(e))) throw e; });
    await this.env.FILES.delete(this.key(f));
    this.sql.exec("delete from parts where id=?", f.id);
    this.sql.exec("delete from files where id=?", f.id);
  }

  private async schedule() {
    const t = this.sql.exec<{ t: number | null }>("select min(case when state='up' then created + ? else expires end) t from files", DAY).one().t, d = this.sql.exec<{ t: number | null }>("select min(expires) t from drops").one().t; const next = t && d ? Math.min(t, d) : t ?? d;
    if (next) await this.ctx.storage.setAlarm(Math.max(next + 1000, Date.now() + 1000)); else await this.ctx.storage.deleteAlarm();
  }
  async alarm() {
    const now = Date.now();
    const old = this.sql.exec<Row>("select * from files where (state='up' and created + ? <= ?) or (expires is not null and expires <= ?) limit 50", DAY, now, now).toArray();
    let failed = false; for (const d of this.sql.exec<Drop>("select * from drops where expires <= ?", now).toArray()) await this.dropEnd(d.id).catch((e) => { failed = true; console.error("cleanup", e); });
    for (const f of old) await this.erase(f).catch((e) => { failed = true; console.error("cleanup", e); });
    if (failed) await this.ctx.storage.setAlarm(now + 600_000); else await this.schedule();
  }
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, x-key, x-pass, x-code", "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" } });
const reply = (r: Res<object>) => (r.ok ? json(r) : json({ error: r.error }, r.status));

const seen = new Map<string, { m: Member; until: number }>();
export const vaultOf = (env: Env) => env.VAULT.get(env.VAULT.idFromName("main"));
const member = (req: Request, env: Env) => memberByToken(req.headers.get("authorization")?.replace(/^Bearer /, ""), env);
export async function memberByToken(t: string | undefined, env: Env): Promise<Member | null> {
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

/** Who wants to come into this room, and what they are there: asked with that person's own sign-in. */
export type Pass = { id: string; name: string; avatar?: string | null; call: boolean; role: "cohost" | "presenter" | "participant" | null; near: boolean };
const ask = (fn: string, t: string, args: object, env: Env) => fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: env.SUPABASE_KEY, authorization: `Bearer ${t}`, "content-type": "application/json" }, body: JSON.stringify(args) });
export async function passByToken(t: string, room: string, env: Env): Promise<Pass | null> { const r = await ask("room_pass", t, { p_room: room }, env); if (!r.ok) return null; const p = (await r.json()) as Pass | null; return p?.id ? p : null; }

const sqlError = async (r: Response) => { const d = (await r.json().catch(() => ({}))) as any; return json({ error: /^[a-z_]{3,30}$/.test(d?.message ?? "") ? d.message : "server_error" }, r.status === 401 || r.status === 403 ? 403 : 400); };

const tellDrop = (id: string, env: Env) => fetch(`${env.SUPABASE_URL}/functions/v1/gate`, { method: "POST", headers: { apikey: env.SUPABASE_KEY, "content-type": "application/json" }, body: JSON.stringify({ a: "drop", id }) }).then(() => {}).catch((e) => console.error("drop", e));

/** Somebody who plays, and the people they may know. */
export type Gamer = { id: string; name: string; avatar?: string | null; sees: string[] };
const gamers = new Map<string, { g: Gamer; until: number }>();
export async function gamerByToken(t: string, env: Env): Promise<Gamer | null> { const hit = gamers.get(t); if (hit && hit.until > Date.now()) return hit.g; const r = await ask("game_pass", t, {}, env); if (!r.ok) return null; const g = (await r.json()) as Gamer | null; if (!g?.id) return null; if (gamers.size > 300) gamers.clear(); gamers.set(t, { g, until: Date.now() + 30_000 }); return g; }

async function games(req: Request, url: URL, p: string[], env: Env, ctx: ExecutionContext): Promise<Response> {
  const arcade = arcadeOf(env), table = (i: string) => env.TABLE.get(env.TABLE.idFromName(i)), good = (i?: string) => !!i && /^[A-Za-z0-9_-]{22}$/.test(i);
  if (good(p[2]) && p[3] === "ws") { if (req.headers.get("upgrade") !== "websocket" || req.headers.get("origin") !== url.origin) return json({ error: "bad_request" }, 400); return isCup(p[2]) ? cupOf(env, p[2]).fetch(req) : table(p[2]).fetch(req); }
  if (good(p[2]) && !p[3] && req.method === "GET") return isCup(p[2]) ? reply(await cupOf(env, p[2]).info()) : reply(await table(p[2]).info());
  if (p[2] === "pass" && p[3] && req.method === "GET") { const x = /^[0-9a-f]{24}$/.test(p[3]) ? await arcade.passOk(p[3]) : null; return x ? json({ by: x.name, until: x.until }) : json({ error: "not_found" }, 404); }
  const t = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "", me = t ? await gamerByToken(t, env) : null, body = async () => ((await req.json().catch(() => ({}))) ?? {}) as any;
  const make = async (s: ReturnType<typeof setup>, host: { uid?: string; name: string; avatar?: string | null }) => { const i = newTable(); return { id: i, key: await table(i).create(i, s, host) }; };
  if (!me) { // a guest with a link that somebody gave them
    const code = req.headers.get("x-pass") ?? "", x = /^[0-9a-f]{24}$/.test(code) ? await arcade.passOk(code) : null; if (!x) return json({ error: "not_signed_in" }, 401); if (p[2] === "cups" && req.method === "GET") return json(await arcade.cupsOf(x.uid));
    if (!p[2] && req.method === "POST") { const b = await body(), name = String(b.name ?? "").replace(/\s+/g, " ").trim().slice(0, 40); if (!name) return json({ error: "bad_name" }, 400); return json(await make({ ...setup(b), open: false }, { name })); } return json({ error: "not_signed_in" }, 401);
  }
  if (!p[2] && req.method === "GET") return json(await arcade.lobby(me.id, me.sees));
  if (!p[2] && req.method === "POST") { if ((await arcade.many(me.id)) >= 20) return json({ error: "too_many_tables" }, 400); return json(await make(setup(await body()), { uid: me.id, name: me.name, avatar: me.avatar })); }
  if (p[2] === "cups" && req.method === "POST") { if ((await arcade.cupMany(me.id)) >= 10) return json({ error: "too_many_tables" }, 400); const i = newCup(); return json({ id: i, key: await cupOf(env, i).create(i, wishCup(await body()), { uid: me.id, name: me.name, avatar: me.avatar }) }); }
  if (p[2] === "quick" && req.method === "POST") { const b = await body(), s = setup({ ...b, open: true, at: null }), i = await arcade.find(s.game, me.id, me.sees); if (i) return json({ id: i, found: true }); if ((await arcade.many(me.id)) >= 20) return json({ error: "too_many_tables" }, 400); return json(await make(s, { uid: me.id, name: me.name, avatar: me.avatar })); }
  if (p[2] === "ping" && good(p[3]) && req.method === "POST") { ctx.waitUntil(callOut(p[3], env)); return json({ ok: true }); }
  if (p[2] === "board" && req.method === "GET") return json(await arcade.board(me.id, me.sees, url.searchParams.get("g") ?? "", Number(url.searchParams.get("d")) || 0));
  if (p[2] === "player" && p[3] && req.method === "GET") return p[3] === me.id || me.sees.includes(p[3]) ? json(await arcade.player(p[3], p[3] === me.id ? me.sees : [me.id, ...me.sees])) : json({ error: "not_found" }, 404);
  if (p[2] === "solo" && req.method === "POST") { const b = await body(), s = setup({ game: b.game }), v = Math.max(1, Math.min(3, Number(b.level) | 0)); return json(await arcade.solo(me.id, s.game, v, b.won === true)); }
  if (p[2] === "pass" && !p[3] && req.method === "POST") return json({ code: await arcade.pass(me.id, me.name) });
  if (p[2] === "pass" && !p[3] && req.method === "DELETE") { await arcade.passOff(me.id); return json({ ok: true }); }
  return json({ error: "not_found" }, 404);
}

/** Reads what the person chose for a meeting. */
function wish(b: any): Partial<Meeting> {
  const start = Math.floor((Number(b.start) || 0) / 60_000) * 60_000 || null, tz = String(b.tz ?? "UTC").slice(0, 60); try { new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { throw { code: "bad_time" }; }
  const p: Partial<Meeting> = { access: ["open", "members", "lobby", "restricted"].includes(b.access) ? b.access : "members", guests: b.guests === "no" ? "no" : "lobby", start, mins: Math.max(5, Math.min(720, Math.round(Number(b.mins)) || 60)), tz, rep: start && ["day", "weekday", "week", "month"].includes(b.rep) ? b.rep : "", until: /^\d{4}-\d\d-\d\d$/.test(b.until ?? "") ? b.until : null, allow: b.allow && typeof b.allow === "object" ? Object.fromEntries(["mic", "cam", "share", "chat", "react"].map((k) => [k, b.allow[k] !== false])) : undefined };
  if (start && nextAt(p as Plan, Date.now() - 3_600_000) === null) throw { code: "bad_time" }; return p;
}

// Pictures are loaded by the browser itself, which can't send a token. So the token also sits in a cookie that scripts can't read and that only file addresses get.
const cookie = (req: Request) => /(?:^|;\s*)hs=([^;]+)/.exec(req.headers.get("cookie") ?? "")?.[1];
const fine = new Map<string, number>();
async function mayOpen(m: Member, t: string, fid: string, env: Env): Promise<boolean> {
  const k = `${m.id}|${fid}`; if ((fine.get(k) ?? 0) > Date.now()) return true;
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/file_ok`, { method: "POST", headers: { apikey: env.SUPABASE_KEY, authorization: `Bearer ${t}`, "content-type": "application/json" }, body: JSON.stringify({ p_id: fid }) });
  const ok = r.ok && (await r.json()) === true;
  if (ok) { if (fine.size > 5000) fine.clear(); fine.set(k, Date.now() + 300_000); }
  return ok;
}
const INLINE = /^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|quicktime|ogg)|audio\/[a-z0-9.+-]+)$/;

/** Backups belong to the manager alone. What changes something in the database is asked there with the manager's own sign-in and a fresh code. */
async function backup(req: Request, p: string[], env: Env): Promise<Response> {
  const k = keeperOf(env), post = req.method === "POST";
  if (p[2] === "mark" && req.method === "GET") return json({ mark: await k.mark() }); // for building Hearth again from nothing, see supabase/REBUILD.md
  if (p[2] === "rebuild" && post) return reply(await k.rebuild());
  const t = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "", m = await memberByToken(t, env);
  if (!m) return json({ error: "not_signed_in" }, 401);
  if (!m.owner) return json({ error: "not_yours" }, 403);
  const asked = async (fn: string, args: object) => { const r = await ask(fn, t, args, env); return r.ok ? null : sqlError(r); };
  if (!p[2] && req.method === "GET") return json(await k.state());
  if (p[2] === "on" && post) return (await asked("backup_on", { p_mark: await k.prepare() })) ?? reply(await k.begin());
  if (p[2] === "off" && post) return (await asked("backup_off", {})) ?? reply(await k.stop());
  if (p[2] === "now" && post) return reply(await k.now());
  const id = p[3] ?? ""; if (!/^[\d-]{11}[0-9a-f]{12}$/.test(id)) return json({ error: "not_found" }, 404);
  if (p[2] === "copy" && !p[4] && req.method === "GET") return reply(await k.missing(id));
  if (p[2] === "copy" && p[4] === "check" && post) return reply(await k.check(id));
  if (p[2] === "copy" && p[4] === "restore" && post) {
    const b = ((await req.json().catch(() => null)) ?? {}) as Ask, people = (Array.isArray(b.people) ? b.people : []).map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 200), everything = b.everything === true; if ((await k.state()).job) return json({ error: "busy" }, 409);
    return (await asked("restore_open", { p_people: people, p_everything: everything })) ?? reply(await k.restore(id));
  }
  return json({ error: "not_found" }, 404);
}

export default {
  async fetch(req, env, ctx): Promise<Response> {
    const url = new URL(req.url), p = url.pathname.split("/").filter(Boolean);
    if (p[0] !== "api" && p[0] !== "f") return env.ASSETS.fetch(req);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const vault = vaultOf(env);
    try {
      if (p[0] === "f" && p[1]) return await download(req, url, p[1], vault, env);
      const k = url.searchParams.get("k") ?? "";
      if (p[1] === "share" && p[2] && req.method === "GET") return reply(await vault.info(p[2]));
      if (p[1] === "session") {
        if (req.method === "DELETE") return new Response(null, { status: 204, headers: { "set-cookie": "hs=; Path=/f; Max-Age=0; HttpOnly; Secure; SameSite=Strict", "clear-site-data": '"cache"' } });
        const t = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
        if (req.method !== "POST" || !/^[\w.-]{20,6000}$/.test(t) || !(await memberByToken(t, env))) return json({ error: "not_signed_in" }, 401);
        return new Response(null, { status: 204, headers: { "set-cookie": `hs=${t}; Path=/f; Max-Age=3600; HttpOnly; Secure; SameSite=Strict`, "cache-control": "no-store" } });
      }
      if (p[1] === "storage" && req.method === "GET") {
        const m = await member(req, env);
        return m ? json(await vault.overview(m)) : json({ error: "not_signed_in" }, 401);
      }
      if (p[1] === "meet") {
        if (p[2] && p[2] !== "reports" && !p[3] && req.method === "GET") return reply(await vault.meetInfo(p[2]));
        if (p[2] && p[3] === "trouble" && req.method === "POST") { console.warn("meeting connection:", (await req.text()).slice(0, 160).replace(/[^\w .,:()'-]/g, "")); return json({ ok: true }); }
        if (p[2] && p[3] === "ws") {
          if (req.headers.get("upgrade") !== "websocket" || req.headers.get("origin") !== url.origin) return json({ error: "bad_request" }, 400);
          return (await vault.meetInfo(p[2])).ok ? env.ROOM.get(env.ROOM.idFromName(p[2])).fetch(req) : json({ error: "not_found" }, 404);
        }
        if (p[2] && p[3] === "say" && req.method === "POST") { // a few seconds of speech, for captions
          const len = Number(req.headers.get("content-length")), key = req.headers.get("x-key") ?? ""; if (!(len > 44 && len < 600_000) || !/^[0-9a-f]{48}$/.test(key) || !(await vault.meetInfo(p[2])).ok) return json({ error: "bad_request" }, 400);
          return json({ state: await env.ROOM.get(env.ROOM.idFromName(p[2])).say(key, await req.arrayBuffer(), url.searchParams.get("l") ?? "") });
        }
        const m = await member(req, env);
        if (!m) return json({ error: "not_signed_in" }, 401);
        const t = req.headers.get("authorization")!.replace(/^Bearer /, ""), room = (i: string) => env.ROOM.get(env.ROOM.idFromName(i));
        if (!p[2] && req.method === "GET") {
          const r = await ask("meet_list", t, {}, env); if (!r.ok) return sqlError(r); const list = (await r.json()) as any[], mine = await vault.meetOld(m), all = await vault.meetMany([...list.map((x) => x.room), ...mine.map((x) => x.id)]);
          // Only rooms that are really there. A link made before meetings could be planned is shown like any other.
          return json([...list.filter((x) => all[x.room]), ...mine.filter((x) => !list.some((y) => y.room === x.id)).map((x) => ({ room: x.id, title: x.title, note: "", host: m.id, from: m.name, start: null, next: null, mins: 60, tz: "UTC", rep: "", until: null, made: x.created, answer: null, people: [] }))].map((x) => ({ ...x, ...(x.host === m.id ? all[x.room] : { access: all[x.room].access }), expires: all[x.room].expires })));
        }
        if (p[2] === "reports") { if (req.method === "GET") return json(await vault.reports(m)); if (p[3] && req.method === "DELETE") { await vault.reportGone(m, p[3]); return json({ ok: true }); } }
        if (!p[2] && req.method === "POST") {
          const b = (await req.json()) as any; if (b.call === true) return reply(await vault.meetNew(m, String(b.title ?? ""), true));
          const w = wish(b), made = await vault.meetNew(m, String(b.title ?? ""), false, w); if (!made.ok) return reply(made);
          const r = await ask("meet_save", t, { p_room: made.id, p: { ...w, title: String(b.title ?? "").trim() || `${m.name}'s meeting`, note: String(b.note ?? ""), people: b.people ?? [] } }, env);
          if (!r.ok) { await room(made.id).end("gone"); return sqlError(r); }
          ctx.waitUntil(ping(made.id, env)); return json({ id: made.id, meeting: await r.json() });
        }
        if (p[2] && p[3] === "ping" && req.method === "POST") { ctx.waitUntil(ping(p[2], env)); return json({ ok: true }); }
        if (p[2] && !p[3] && req.method === "PUT") {
          if (!(await vault.meetOwned(m, p[2], true))) return json({ error: "not_yours" }, 403);
          const b = (await req.json()) as any, w = wish(b), title = String(b.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || `${m.name}'s meeting`;
          const r = await ask("meet_save", t, { p_room: p[2], p: { ...w, title, note: String(b.note ?? ""), people: b.people ?? [] } }, env); if (!r.ok) return sqlError(r);
          const expires = await vault.meetSet(p[2], w, title); await room(p[2]).update({ ...w, title, ...(expires ? { expires } : {}) }); ctx.waitUntil(ping(p[2], env)); return json({ id: p[2], meeting: await r.json() });
        }
        if (p[2] && !p[3] && req.method === "DELETE") {
          if (!(await vault.meetOwned(m, p[2]))) return json({ error: "not_yours" }, 403);
          await ask("meet_cancel", t, { p_room: p[2] }, env); await ping(p[2], env); await room(p[2]).end("ended"); await vault.meetGone(p[2]); return json({ ok: true });
        }
      }
      if (p[1] === "backup") return await backup(req, p, env);
      if (p[1] === "games") return await games(req, url, p, env, ctx);
      if (p[1] === "members" && p[2] && req.method === "DELETE") {
        const m = await member(req, env);
        if (!m?.owner || m.id === p[2]) return json({ error: "not_yours" }, 403);
        const b = (await req.json()) as any;
        if (!Array.isArray(b.keep)) return json({ error: "bad_request" }, 400);
        for (const [t, x] of seen) if (x.m.id === p[2]) seen.delete(t); for (const [t, x] of gamers) if (x.g.id === p[2]) gamers.delete(t);
        for (const i of await arcadeOf(env).cupsWith(p[2])) await cupOf(env, i).forget(p[2]);
        for (const i of await arcadeOf(env).gone(p[2])) await env.TABLE.get(env.TABLE.idFromName(i)).close();
        return json(await vault.removeOwner(p[2], b.keep.map(String)));
      }
      if (p[1] === "preview" && req.method === "GET") {
        if (!(await member(req, env))) return json({ error: "not_signed_in" }, 401);
        return p[2] === "img" ? previewImage(url.searchParams.get("u") ?? "", env) : json(await previewPage(url.searchParams.get("u") ?? "", env));
      }
      if (p[1] === "drop") { // for guests: the code travels in a header, so it stays out of addresses and logs
        const code = req.headers.get("x-code") ?? ""; if (!/^[0-9a-f]{48}$/.test(code)) return json({ error: "drop_over" }, 410);
        if (req.method === "GET") return reply(await vault.dropInfo(code)); if (req.method === "POST") return reply(await vault.dropPut(code, (await req.json().catch(() => ({}))) ?? {}));
      }
      if (p[1] === "drops") {
        const m = await member(req, env); if (!m) return json({ error: "not_signed_in" }, 401);
        if (!p[2] && req.method === "GET") return json(await vault.drops(m));
        if (!p[2] && req.method === "POST") { const r = await vault.dropNew(m, (await req.json()) as any); if (r.ok) await ask("drop_save", req.headers.get("authorization")!.replace(/^Bearer /, ""), { p_id: r.id, p_until: new Date(r.until).toISOString() }, env).catch(() => {}); return reply(r); }
        if (p[2] === "seen" && req.method === "POST") { await vault.dropSeen(m); return json({ ok: true }); }
        if (p[2] === "pass" && p[3] && req.method === "POST") return reply(await vault.dropPass(m, p[3]));
        if (p[2] === "of" && p[3] && req.method === "DELETE") { if (!m.owner) return json({ error: "not_yours" }, 403); await vault.dropsOff(p[3]); return json({ ok: true }); }
        if (p[2] && req.method === "DELETE") return reply(await vault.dropGone(m, p[2]));
      }
      if (p[1] === "files") {
        if (!p[2] && req.method === "POST") {
          const m = await member(req, env);
          if (!m) return json({ error: "not_signed_in" }, 401);
          const b = (await req.json()) as any;
          return reply(await vault.reserve(m, b.pool === "link" ? "link" : "chat", String(b.name ?? ""), Number(b.size), String(b.mime ?? ""), Number(b.days), Number(b.keep) || 0, b.once === true));
        }
        if (p[2] && !p[3] && req.method === "DELETE") return reply(await vault.remove(p[2], await member(req, env), k || null));
        if (p[2] && p[3] === "status" && req.method === "GET") return reply(await vault.status(p[2], k));
        if (p[2] && p[3] === "done" && req.method === "POST") { const r = await vault.finish(p[2], k); if (r.ok) { const d = await vault.arrived(p[2]); if (d) ctx.waitUntil(tellDrop(d, env)); } return reply(r); }
        if (p[2] && p[3] && req.method === "PUT") {
          const n = Number(p[3]), len = Number(req.headers.get("content-length"));
          const s = await vault.startPart(p[2], k, n, len);
          if (!s.ok) return reply(s);
          if (!req.body) return json({ error: "bad_part" }, 400);
          let data: ReadableStream | ArrayBuffer = req.body; if (s.look) { data = await req.arrayBuffer(); if (runs(new Uint8Array(data))) { await vault.remove(p[2], null, k); return json({ error: "no_programs" }, 400); } }
          const etag = s.upload ? (await env.FILES.resumeMultipartUpload(s.key, s.upload).uploadPart(n, data)).etag : (await env.FILES.put(s.key, data))!.etag;
          // Cancelled while this part was in flight: leave nothing behind uncounted.
          if (!(await vault.endPart(p[2], n, etag))) { await env.FILES.delete(s.key); return json({ error: "not_found" }, 404); }
          return json({ ok: true });
        }
      }
      return json({ error: "not_found" }, 404);
    } catch (e: any) {
      if (["bad_time", "bad_request"].includes(e?.code)) return json({ error: e.code }, 400);
      // If the free daily allowance runs out Cloudflare throws here, so nothing gets through.
      console.error(e);
      return json({ error: "busy" }, 503);
    }
  },
} satisfies ExportedHandler<Env>;

// ---- previews of links. The website that is linked to sees Cloudflare, not the person.
function webUrl(t: string, env: Env) {
  try { const u = new URL(t); return /^https?:$/.test(u.protocol) && !u.username && (env.TEST_CAPS !== undefined || (!u.port && /\.[a-z]{2,}$/i.test(u.hostname) && !/\.(local|internal|localhost|workers\.dev)$/i.test(u.hostname))) ? u : null; } catch { return null; }
}
async function visit(t: string, env: Env, accept: string) {
  let u = webUrl(t, env);
  for (let i = 0; u && i < 4; i++) {
    const r: Response = await fetch(u.href, { redirect: "manual", headers: { accept, "user-agent": "Mozilla/5.0 (compatible; HearthPreview/1.0)", "accept-language": "en" }, signal: AbortSignal.timeout(6000) });
    const to = r.status >= 300 && r.status < 400 && r.headers.get("location");
    if (!to) return r.ok ? { r, u } : null;
    u = webUrl(new URL(to, u).href, env);
  }
  return null;
}
async function previewPage(t: string, env: Env) {
  const v = await visit(t, env, "text/html").catch(() => null);
  if (!v?.r.body || !/text\/html/.test(v.r.headers.get("content-type") ?? "")) return {};
  const got: Record<string, string> = {}; let title = "";
  let left = 400_000; // the head of a page is at the start
  const cut = new TransformStream<Uint8Array, Uint8Array>({ transform(c, x) { if (left <= 0) return x.terminate(); x.enqueue(c.length > left ? c.subarray(0, left) : c); left -= c.length; } });
  const page = new HTMLRewriter()
    .on("meta", { element(e) { const k = (e.getAttribute("property") || e.getAttribute("name") || "").toLowerCase(), c = e.getAttribute("content"); if (c && /^(og:(title|description|image|site_name)|description|twitter:image)$/.test(k)) got[k] ??= c; } })
    .on("head > title", { text(x) { if (title.length < 300) title += x.text; } }).transform(new Response(v.r.body.pipeThrough(cut), { headers: { "content-type": "text/html" } }));
  await page.arrayBuffer().catch(() => {});
  const plain = (s = "", n: number) => s.replace(/&(amp|lt|gt|quot|apos|nbsp|#x?[0-9a-f]+);/gi, (_, e: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " })[e.toLowerCase()] ?? (e[0] === "#" ? String.fromCodePoint(Math.min(0x10ffff, parseInt(e[1].toLowerCase() === "x" ? e.slice(2) : e.slice(1), e[1].toLowerCase() === "x" ? 16 : 10) || 32)) : "")).replace(/\s+/g, " ").trim().slice(0, n);
  let image = ""; try { const i = got["og:image"] || got["twitter:image"]; if (i) image = new URL(plain(i, 1000), v.u).href; } catch { /* not an address */ }
  return { title: plain(got["og:title"] || title, 160), text: plain(got["og:description"] || got.description, 240), site: plain(got["og:site_name"] || v.u.hostname.replace(/^www\./, ""), 60), image };
}
async function previewImage(t: string, env: Env) {
  const v = await visit(t, env, "image/*").catch(() => null), type = v?.r.headers.get("content-type") ?? "";
  if (!v || !/^image\/(jpeg|png|webp|gif|avif)/.test(type) || Number(v.r.headers.get("content-length") || 0) > 4_000_000) return json({ error: "not_found" }, 404);
  return new Response(v.r.body, { headers: { "content-type": type.split(";")[0], "cache-control": "private, max-age=600", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } });
}

async function download(req: Request, url: URL, fid: string, vault: DurableObjectStub<Vault>, env: Env) {
  if (req.method !== "GET" && req.method !== "HEAD") return json({ error: "not_found" }, 405);
  const range = req.headers.get("range");
  const f = await vault.peek(fid);
  if (!f) return json({ error: "not_found" }, 404);
  if (f.mine) { const m = await memberByToken(cookie(req) ?? req.headers.get("authorization")?.replace(/^Bearer /, ""), env); if (!m || m.id !== f.owner) return json({ error: "not_found" }, 404); }
  if (f.pool === "chat") {
    const t = cookie(req) ?? req.headers.get("authorization")?.replace(/^Bearer /, ""), m = await memberByToken(t, env);
    if (!m) return json({ error: "not_signed_in" }, 401);
    if (f.owner !== m.id && !f.once && !(await mayOpen(m, t!, fid, env))) return json({ error: "not_found" }, 404);
  }
  if (req.headers.get("if-none-match") === `"${fid}"`) return new Response(null, { status: 304 });
  const r = await vault.open(fid, req.method === "GET" && (!range || /^bytes=0-/.test(range)));
  if (!r.ok) return reply(r);
  const inline = r.safe && INLINE.test(r.mime) && !url.searchParams.has("dl"); // what guests send is only ever saved, never shown
  const h = new Headers({
    "content-type": inline ? r.mime : "application/octet-stream",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(r.name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`,
    "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "referrer-policy": "no-referrer",
    "cache-control": r.once || f.mine ? "private, no-store" : r.pool === "chat" ? "private, max-age=31536000, immutable" : "private, no-cache",
    "accept-ranges": "bytes", etag: `"${fid}"`, ...(r.pool === "link" && !f.mine ? { "access-control-allow-origin": "*" } : {}),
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
