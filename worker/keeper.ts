// Makes a copy of everything that is in the database once a night, and can put back what is missing.
// The copies are encrypted with a key that never leaves this object, and lie next to the files in storage.
// Long work is cut into small steps. After each one the place is written down, so it goes on where it stopped.
import { DurableObject } from "cloudflare:workers";
import { type Env, vaultOf } from "./index";
import { surplus } from "./keep";

/** The files may use 9.8 of the 10 free GB. The copies stay far below what is left. */
const ROOM = 150_000_000;
const MIN = 60_000;
/** In this order things can be put back: first the people, then what belongs to them. */
const TABLES = ["members", "circles", "circle_members", "chats", "chat_members", "messages", "reactions", "votes", "hidden", "stars", "opened", "pins", "meetings", "meeting_people"] as const;

type Copy = { id: string; at: number; state: "making" | "ok" | "bad"; raw: number; size: number; rows: string; checked: number; small: number };
type Page = { copy: string; n: number; tab: string; rows: number; size: number };
type Job = { k: "copy"; id: string; t: number; after: string | null; n: number } | { k: "check"; id: string; n: number; rows: Record<string, number> } | { k: "restore"; id: string; n: number; off: number; got: Record<string, number> };
export type Ask = { people?: string[]; everything?: boolean };
type Res<T> = ({ ok: true } & T) | { ok: false; error: string; status: number };
const no = (error: string, status = 400) => ({ ok: false as const, error, status });
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const mark = async (t: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))));
const through = async (b: BodyInit, s: ReadableWritablePair) => new Uint8Array(await new Response(new Response(b).body!.pipeThrough(s)).arrayBuffer());

export class Keeper extends DurableObject<Env> {
  sql = this.ctx.storage.sql; kv = this.ctx.storage.kv; room = ROOM; open: { k: string; rows: unknown[] } | null = null;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env); const t = env.TEST_CAPS ? JSON.parse(env.TEST_CAPS).backup : undefined; if (t !== undefined) this.room = Math.min(ROOM, t);
    this.sql.exec(`create table if not exists copies(id text primary key, at integer not null, state text not null, raw integer not null default 0, size integer not null default 0, rows text not null default '{}', checked integer not null default 0, small integer not null default 0);
      create table if not exists pages(copy text not null, n integer not null, tab text not null, rows integer not null, size integer not null, primary key(copy, n));`);
  }
  private job() { return this.kv.get<Job>("job") ?? null; }
  private copies(good = false) { return this.sql.exec<Copy>(`select * from copies ${good ? "where state='ok'" : ""} order by at desc`).toArray(); }
  private copy(id: string) { return this.sql.exec<Copy>("select * from copies where id=? and state='ok'", id).toArray()[0]; }
  private pages(id: string) { return this.sql.exec<Page>("select * from pages where copy=? order by n", id).toArray(); }

  // ------------------------------------------------------- what the manager's page asks for
  async state() {
    const j = this.job(), total = j && j.k !== "copy" ? this.pages(j.id).length : TABLES.length;
    return { on: !!this.kv.get("token"), next: this.kv.get<number>("next") ?? null, problem: this.kv.get<string>("problem") ?? null, used: this.copies().reduce((a, c) => a + c.size, 0), room: this.room,
      job: j && { k: j.k, done: j.k === "copy" ? j.t : j.n, total }, back: this.kv.get<{ at: number; failed: boolean; got: Record<string, number> }>("back") ?? null,
      copies: this.copies(true).map((c) => ({ id: c.id, at: c.at, size: c.size, checked: c.checked, small: !!c.small, rows: JSON.parse(c.rows) as Record<string, number> })) };
  }
  /** Makes the word with which this object reads the database. It only counts after the manager's own sign-in has put its mark there. */
  async prepare() { const t = hex(crypto.getRandomValues(new Uint8Array(32))); this.kv.put("soon", t); return mark(t); }
  async begin() {
    const t = this.kv.get<string>("soon"); if (!t) return no("bad_request"); this.kv.put("token", t); this.kv.delete("soon"); this.kv.delete("problem"); this.kv.put("tries", 0);
    if (this.job()) return { ok: true as const }; return this.now();
  }
  async now(): Promise<Res<object>> {
    if (!this.kv.get("token")) return no("bad_request"); if (this.job()) return no("busy", 409);
    this.kv.put("next", Date.now()); await this.ctx.storage.setAlarm(Date.now() + 200); return { ok: true };
  }
  async stop() {
    for (const k of ["token", "soon", "next", "job", "problem", "back", "tries"]) this.kv.delete(k); this.open = null;
    for (const c of this.copies()) await this.drop(c.id); await this.ctx.storage.deleteAlarm(); return { ok: true as const };
  }
  async check(id: string): Promise<Res<object>> { if (!this.copy(id)) return no("not_found", 404); return this.start({ k: "check", id, n: 0, rows: {} }); }
  /** People who are in this copy, but not in Hearth any more. */
  async missing(id: string): Promise<Res<{ people: { id: string; name: string; username: string }[] }>> {
    if (!this.copy(id)) return no("not_found", 404); const all: { id: string; name: string; username: string }[] = [];
    for (const p of this.pages(id).filter((p) => p.tab === "members")) for (const m of (await this.read(p)) as typeof all) all.push({ id: m.id, name: m.name, username: m.username });
    const gone = new Set((await this.db<string[]>("backup_missing", { p_ids: all.map((m) => m.id) })) ?? []); return { ok: true, people: all.filter((m) => gone.has(m.id)) };
  }
  /** The database has already noted what may come back, with the manager's sign-in. Without that it refuses. */
  async restore(id: string): Promise<Res<object>> { if (!this.copy(id)) return no("not_found", 404); this.kv.delete("back"); return this.start({ k: "restore", id, n: 0, off: 0, got: {} }); }
  /** After a disaster nobody can sign in. Then the new database itself says that it is waiting. */
  async mark() { const t = this.kv.get<string>("token"); return t ? mark(t) : null; }
  async rebuild(): Promise<Res<object>> {
    const last = this.kv.get<number>("asked") ?? 0; if (!this.kv.get("token") || Date.now() - last < 15_000) return no("slow_down", 429); this.kv.put("asked", Date.now());
    if ((await this.db<boolean>("restore_waiting", {})) !== true) return no("not_yours", 403); const c = this.copies(true).find((c) => !c.small) ?? this.copies(true)[0]; return c ? this.restore(c.id) : no("not_found", 404);
  }
  private async start(j: Job): Promise<Res<object>> { if (this.job()) return no("busy", 409); this.kv.put("job", j); this.kv.put("tries", 0); await this.ctx.storage.setAlarm(Date.now() + 100); return { ok: true }; }

  // ------------------------------------------------------- the work
  async alarm(): Promise<void> {
    let j: Job | null = this.job(); const now = Date.now();
    if (!j && this.kv.get("token") && now >= (this.kv.get<number>("next") ?? Infinity)) { const id = `${new Date(now).toISOString().slice(0, 10)}-${hex(crypto.getRandomValues(new Uint8Array(6)))}`; this.sql.exec("insert into copies(id,at,state) values(?,?,'making')", id, now); j = { k: "copy", id, t: 0, after: null, n: 0 }; this.kv.put("job", j); }
    if (j) { let at: Job = j; try {
      // One run may make 50 requests to the outside on the free plan. Two are made in a step at most.
      for (let i = 0; i < 20 && j; i++) { at = j; const next: Job | null = await this.step(at); if (!this.job()) return; /* turned off meanwhile */ if (next) this.kv.put("job", next); else this.kv.delete("job"); this.kv.put("tries", 0); j = next; }
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e), tries = (this.kv.get<number>("tries") ?? 0) + 1; console.error("backup", at.k, why); this.open = null; this.kv.put("tries", tries);
      if (tries < 4 && !/^(backup_full|month_full|not_allowed|broken|empty)/.test(why)) return void (await this.ctx.storage.setAlarm(now + [1, 5, 15][tries - 1] * (this.env.TEST_CAPS ? 500 : MIN)));
      this.kv.delete("job"); this.kv.put("tries", 0);
      if (at.k === "restore") { this.kv.put("back", { at: now, failed: true, got: at.got }); await this.db("restore_end", {}).catch(() => {}); }
      else { this.kv.put("problem", /^(backup_full|month_full|not_allowed|broken|empty)/.exec(why)?.[0] ?? "no_answer"); if (at.k === "copy") { await this.drop(at.id); this.kv.put("next", now + 3 * 60 * MIN); } else this.sql.exec("update copies set state='bad' where id=?", at.id); }
      j = null;
    } }
    if (j) return void (await this.ctx.storage.setAlarm(Date.now() + 50)); await this.tidy(); const next = this.kv.get<number>("next"); if (next) await this.ctx.storage.setAlarm(Math.max(next, Date.now() + 1000));
  }
  private async step(j: Job): Promise<Job | null> {
    if (j.k === "copy") {
      const tab = TABLES[j.t], p = (await this.db<{ rows: unknown[]; next: string | null }>("backup_page", { p_table: tab, p_after: j.after }))!;
      if (p.rows.length || !j.after) await this.write({ copy: j.id, n: j.n, tab, rows: p.rows.length, size: 0 }, p.rows);
      if (p.next) return { ...j, after: p.next, n: j.n + 1 }; if (j.t + 1 < TABLES.length) return { ...j, t: j.t + 1, after: null, n: j.n + 1 };
      return { k: "check", id: j.id, n: 0, rows: {} }; // a copy only counts after it could be opened again
    }
    const pages = this.pages(j.id), page = pages[j.n];
    if (j.k === "check") {
      if (page) { const r = await this.read(page); if (r.length !== page.rows) throw new Error("broken"); return { ...j, n: j.n + 1, rows: { ...j.rows, [page.tab]: (j.rows[page.tab] ?? 0) + r.length } }; }
      if (!j.rows.members || TABLES.some((t) => j.rows[t] === undefined)) throw new Error("empty");
      const was = this.sql.exec<Copy>("select * from copies where id=?", j.id).one(), now = Date.now(); if (was.state === "ok") { this.sql.exec("update copies set checked=? where id=?", now, j.id); return null; }
      const most = (k: string) => Math.max(0, ...this.copies(true).map((c) => JSON.parse(c.rows)[k] ?? 0)), small = j.rows.members * 2 < most("members") || j.rows.messages * 2 < most("messages");
      this.sql.exec("update copies set state='ok', rows=?, checked=?, small=? where id=?", JSON.stringify(j.rows), now, +small, j.id); this.kv.delete("problem");
      // The database may send 5 GB a month for free. Large ones are copied less often.
      const gap = Math.min(7, Math.max(1, Math.ceil(was.raw / 30_000_000))), d = new Date(now); this.kv.put("next", Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + gap, 2, 10)); return null;
    }
    if (!page) { await this.db("restore_end", {}); this.kv.put("back", { at: Date.now(), failed: false, got: j.got }); return null; }
    const k = `${j.id}/${j.n}`; if (this.open?.k !== k) this.open = { k, rows: await this.read(page) }; const some = this.open.rows.slice(j.off, j.off + 500);
    const n = some.length ? ((await this.db<number>("restore_put", { p_table: page.tab, p_rows: some })) ?? 0) : 0, got = { ...j.got, [page.tab]: (j.got[page.tab] ?? 0) + n }, more = j.off + 500 < this.open.rows.length; if (!more) this.open = null;
    return more ? { ...j, off: j.off + 500, got } : { ...j, n: j.n + 1, off: 0, got };
  }
  private async db<T>(fn: string, args: object): Promise<T | null> {
    const r = await fetch(`${this.env.SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: this.env.SUPABASE_KEY, "content-type": "application/json" }, body: JSON.stringify({ p_token: this.kv.get("token") ?? "", ...args }) }), t = await r.text();
    if (!r.ok) throw new Error(/not_allowed/.test(t) ? "not_allowed" : `database ${r.status} ${t.slice(0, 200)}`); return t ? (JSON.parse(t) as T) : null;
  }

  // ------------------------------------------------------- storage
  private async key() { let k = this.kv.get<string>("key"); if (!k) this.kv.put("key", (k = hex(crypto.getRandomValues(new Uint8Array(32))))); return crypto.subtle.importKey("raw", Uint8Array.from(k.match(/../g)!, (x) => parseInt(x, 16)), "AES-GCM", false, ["encrypt", "decrypt"]); }
  private seal(p: Page) { return new TextEncoder().encode(`${p.copy}/${p.n}/${p.tab}`); } // a page can't be passed off as another one
  private where(p: Page) { return `backup/${p.copy}/${p.n}`; }
  private async write(p: Page, rows: unknown[]) {
    const text = JSON.stringify(rows), iv = crypto.getRandomValues(new Uint8Array(12)), box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: this.seal(p) }, await this.key(), await through(text, new CompressionStream("gzip"))));
    const all = new Uint8Array(12 + box.length); all.set(iv); all.set(box, 12);
    for (;;) { // the oldest copy makes room, but never the last good one
      const used = this.sql.exec<{ s: number }>("select coalesce(sum(size),0) s from pages where not (copy=? and n=?)", p.copy, p.n).one().s; if (used + all.length <= this.room) break;
      const old = this.copies(true); if (old.length < 2) throw new Error("backup_full"); await this.drop(old.at(-1)!.id);
    }
    if (!(await vaultOf(this.env).pay("writes", 1))) throw new Error("month_full");
    this.sql.exec("insert or replace into pages(copy,n,tab,rows,size) values(?,?,?,?,?)", p.copy, p.n, p.tab, rows.length, all.length); await this.env.FILES.put(this.where(p), all);
    this.sql.exec("update copies set raw=raw+?, size=(select sum(size) from pages where copy=?) where id=?", text.length, p.copy, p.copy);
  }
  private async read(p: Page): Promise<unknown[]> {
    if (!(await vaultOf(this.env).pay("reads", 1))) throw new Error("month_full"); const o = await this.env.FILES.get(this.where(p)); if (!o) throw new Error("broken"); const all = new Uint8Array(await o.arrayBuffer());
    const box = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.subarray(0, 12), additionalData: this.seal(p) }, await this.key(), all.subarray(12)).catch(() => { throw new Error("broken"); });
    return JSON.parse(new TextDecoder().decode(await through(box, new DecompressionStream("gzip")))) as unknown[];
  }
  private async drop(id: string) {
    const l = this.pages(id).map((p) => this.where(p)); for (let i = 0; i < l.length; i += 1000) await this.env.FILES.delete(l.slice(i, i + 1000)); this.sql.exec("delete from pages where copy=?", id); this.sql.exec("delete from copies where id=?", id);
  }
  private async tidy() {
    const busy = this.job()?.id; for (const c of this.copies()) if (c.state !== "ok" && c.id !== busy) await this.drop(c.id);
    for (const id of surplus(this.copies(true), Date.now())) await this.drop(id);
  }
}
export const keeperOf = (env: Env) => env.KEEPER.get(env.KEEPER.idFromName("main"));
