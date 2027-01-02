// The shared memory of all games: which tables are open, who won what, points, badges, and links for guests.
import { DurableObject } from "cloudflare:workers";
import type { Env } from "./index";

const DAY = 86_400_000;
export type Who = { /** undefined for a guest */ uid?: string; name: string };
export type TableInfo = { id: string; game: string; host: string | null; name: string; open: boolean; phase: "lobby" | "play" | "over"; seats: number; people: Who[]; at: number | null; turn: string[] };
export type Match = { game: string; at: number; mins: number; moves: number; why: string; people: (Who & { bot?: number; res: "win" | "draw" | "loss" })[]; cup?: string };
type Stat = { uid: string; game: string; played: number; won: number; drawn: number; elo: number; pts: number; run: number; top: number };
export const arcadeOf = (env: Env) => env.ARCADE.get(env.ARCADE.idFromName("main"));
const rid = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
const marks = (n: number) => Array(n).fill("?").join();

export class Arcade extends DurableObject<Env> {
  sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`create table if not exists tables(id text primary key, game text not null, host text, name text not null, open integer not null, phase text not null, seats integer not null, people text not null, at integer, turn text not null default '[]', seen integer not null);
      create index if not exists tables_open on tables(open, phase, game);
      create table if not exists at_table(id text not null, uid text not null, primary key(uid, id));
      create table if not exists matches(id text primary key, game text not null, at integer not null, data text not null);
      create table if not exists played(uid text not null, id text not null, at integer not null, game text not null, res text not null, pts integer not null, primary key(uid, id));
      create index if not exists played_at on played(at);
      create table if not exists stats(uid text not null, game text not null, played integer not null default 0, won integer not null default 0, drawn integer not null default 0, elo integer not null default 1000, pts integer not null default 0, run integer not null default 0, top integer not null default 0, primary key(uid, game));
      create table if not exists solo(uid text not null, game text not null, level integer not null, won integer not null default 0, lost integer not null default 0, primary key(uid, game, level));
      create table if not exists badges(uid text not null, badge text not null, at integer not null, primary key(uid, badge));
      create table if not exists cups(id text primary key, name text not null, game text not null, host text, by text not null, open integer not null, phase text not null, size integer not null, at integer, people text not null, seen integer not null);
      create table if not exists at_cup(id text not null, uid text not null, primary key(uid, id));
      create table if not exists passes(code text primary key, uid text not null, name text not null, until integer not null);`);
  }

  // ---------------------------------------------------------------- tables
  put(t: TableInfo) {
    this.sql.exec("insert into tables(id,game,host,name,open,phase,seats,people,at,turn,seen) values(?,?,?,?,?,?,?,?,?,?,?) on conflict(id) do update set game=excluded.game,name=excluded.name,open=excluded.open,phase=excluded.phase,seats=excluded.seats,people=excluded.people,at=excluded.at,turn=excluded.turn,seen=excluded.seen",
      t.id, t.game, t.host, t.name, +t.open, t.phase, t.seats, JSON.stringify(t.people), t.at, JSON.stringify(t.turn), Date.now());
    const now = new Set([...t.people.map((p) => p.uid).filter((u): u is string => !!u), ...(t.host ? [t.host] : [])]), had = new Set(this.sql.exec<{ uid: string }>("select uid from at_table where id=?", t.id).toArray().map((x) => x.uid));
    for (const u of now) if (!had.has(u)) this.sql.exec("insert or ignore into at_table(id,uid) values(?,?)", t.id, u); for (const u of had) if (!now.has(u)) this.sql.exec("delete from at_table where id=? and uid=?", t.id, u);
  }
  drop(id: string) { this.sql.exec("delete from tables where id=?", id); this.sql.exec("delete from at_table where id=?", id); }
  private row(x: any) { return { id: x.id, game: x.game, name: x.name, open: !!x.open, phase: x.phase, seats: x.seats, people: (JSON.parse(x.people) as Who[]).map((p) => ({ uid: p.uid, name: p.name })), at: x.at, turn: JSON.parse(x.turn) as string[] }; }
  /** My tables, and open ones where I may know everybody. */
  lobby(uid: string, sees: string[]) {
    const ok = new Set([uid, ...sees]), mine = this.sql.exec<any>("select t.* from tables t join at_table a on a.id=t.id where a.uid=? and t.phase<>'over' order by t.seen desc limit 30", uid).toArray();
    const open = this.sql.exec<any>("select * from tables where open=1 and phase='lobby' and seen>? order by seen desc limit 60", Date.now() - DAY).toArray().filter((x) => !mine.some((m) => m.id === x.id) && this.fits(x, ok));
    const cups = this.sql.exec<any>("select c.*, 1 mine from cups c join at_cup a on a.id=c.id where a.uid=? and (c.phase<>'over' or c.seen>?) order by c.seen desc limit 30", uid, Date.now() - 7 * DAY).toArray(), others = this.sql.exec<any>("select *, 0 mine from cups where open=1 and phase<>'over' order by seen desc limit 60").toArray().filter((x) => !cups.some((c) => c.id === x.id) && ok.has(x.host) && (JSON.parse(x.people) as Who[]).every((y) => !y.uid || ok.has(y.uid)));
    return { mine: mine.map((x) => this.row(x)), open: open.map((x) => this.row(x)), cups: [...cups, ...others].map((x) => this.cupRow(x)) };
  }
  private cupRow(x: any) { return { id: x.id, name: x.name, game: x.game, by: x.by, phase: x.phase, size: x.size, n: (JSON.parse(x.people) as Who[]).length, at: x.at, mine: !!x.mine }; }
  /** Open tournaments of one member, for the people with that member's guest link. */
  cupsOf(uid: string) { return this.sql.exec<any>("select *, 0 mine from cups where host=? and open=1 and phase<>'over' order by seen desc limit 20", uid).toArray().map((x) => this.cupRow(x)); }
  cupPut(c: { id: string; name: string; game: string; host: string | null; by: string; open: boolean; phase: string; size: number; at: number | null; people: Who[] }) { this.sql.exec("insert or replace into cups(id,name,game,host,by,open,phase,size,at,people,seen) values(?,?,?,?,?,?,?,?,?,?,?)", c.id, c.name, c.game, c.host, c.by, +c.open, c.phase, c.size, c.at, JSON.stringify(c.people), Date.now()); this.sql.exec("delete from at_cup where id=?", c.id); for (const u of new Set([...c.people.map((p) => p.uid), c.host])) if (u) this.sql.exec("insert or ignore into at_cup(id,uid) values(?,?)", c.id, u); }
  cupDrop(id: string) { this.sql.exec("delete from cups where id=?", id); this.sql.exec("delete from at_cup where id=?", id); }
  cupMany(uid: string) { return this.sql.exec<{ c: number }>("select count(*) c from cups where host=? and phase<>'over'", uid).one().c; }
  /** A tournament is over. With four people or more, of whom at least two have an account, it brings points: 20 for the winner, 10 for the second. */
  cupDone(m: Match, places: number[]) {
    const id = rid(8), members = m.people.filter((p) => p.uid).length, counts = m.people.length >= 4 && members >= 2 && m.moves >= 3; if (members) this.sql.exec("insert into matches(id,game,at,data) values(?,?,?,?)", id, m.game, m.at, JSON.stringify({ ...m, rated: counts, people: m.people.slice(0, 32) }));
    m.people.forEach((p, i) => { if (!p.uid) return; const pts = counts ? (places[i] === 1 ? 20 : places[i] === 2 ? 10 : 0) : 0; this.sql.exec("insert or replace into played(uid,id,at,game,res,pts) values(?,?,?,?,?,?)", p.uid, id, Date.now(), m.game, places[i] === 1 ? "win" : "loss", pts); if (pts) this.sql.exec("insert into stats(uid,game,pts) values(?,?,?) on conflict(uid,game) do update set pts=pts+excluded.pts", p.uid, m.game, pts); const give = (b: string) => this.sql.exec("insert or ignore into badges(uid,badge,at) values(?,?,?)", p.uid!, b, Date.now()); if (m.people.length >= 3 && m.moves >= 2) { if (places[i] === 1) { give("cup1"); if (this.sql.exec<{ c: number }>("select count(*) c from played p join matches m on m.id=p.id where p.uid=? and p.res='win' and json_extract(m.data,'$.why')='cup'", p.uid).one().c >= 3) give("cup3"); } else if (places[i] <= 3) give("podium"); } });
  }
  private fits(x: any, ok: Set<string>) { const p = JSON.parse(x.people) as Who[]; return p.length < x.seats && (!x.host || ok.has(x.host)) && p.every((y) => !y.uid || ok.has(y.uid)); }
  many(uid: string) { return this.sql.exec<{ c: number }>("select count(*) c from tables where host=? and phase<>'over'", uid).one().c; }
  /** An open table for this game with a free seat, if there is one. */
  find(game: string, uid: string, sees: string[]): string | null { const ok = new Set([uid, ...sees]); return this.sql.exec<any>("select * from tables where open=1 and phase='lobby' and game=? and at is null and seen>? order by seen", game, Date.now() - 2 * 3_600_000).toArray().find((x) => x.host !== uid && this.fits(x, ok))?.id ?? null; }

  // ---------------------------------------------------------------- results
  private stat(uid: string, game: string): Stat { return this.sql.exec<Stat>("select * from stats where uid=? and game=?", uid, game).toArray()[0] ?? { uid, game, played: 0, won: 0, drawn: 0, elo: 1000, pts: 0, run: 0, top: 0 }; }
  /** Writes down a match. Points only come from playing other people with an account, and not endlessly with the same ones. */
  done(m: Match): Record<string, { pts: number; elo: number; badges: string[] }> {
    const id = rid(8), people = m.people.filter((p) => p.uid), out: Record<string, { pts: number; elo: number; badges: string[] }> = {}, real = people.length > 1 && m.moves >= 4;
    const pair = people.map((p) => p.uid).sort().join(), today = this.sql.exec<{ data: string }>("select data from matches where at>? and game=?", Date.now() - DAY, m.game).toArray().filter((x) => (JSON.parse(x.data) as Match).people.filter((p) => p.uid).map((p) => p.uid).sort().join() === pair).length, counts = real && today < 10;
    this.sql.exec("insert into matches(id,game,at,data) values(?,?,?,?)", id, m.game, m.at, JSON.stringify({ ...m, rated: counts }));
    const before = new Map(people.map((p) => [p.uid!, this.stat(p.uid!, m.game)]));
    for (const p of people) {
      const s = { ...before.get(p.uid!)! }, others = people.filter((x) => x !== p), v = p.res === "win" ? 1 : p.res === "draw" ? 0.5 : 0; let d = 0, pts = 0;
      if (counts) { for (const o of others) { const w = o.res === "win" ? 1 : o.res === "draw" ? 0.5 : 0, got = v === w ? 0.5 : v > w ? 1 : 0; if (!(v === w && v === 0)) d += got - 1 / (1 + 10 ** ((before.get(o.uid!)!.elo - s.elo) / 400)); } d = Math.round((d * 28) / others.length); pts = p.res === "win" ? Math.min(30, 10 * others.length) : p.res === "draw" ? 5 : 2; }
      if (real) { s.played++; if (p.res === "win") { s.won++; s.run++; s.top = Math.max(s.top, s.run); } else { s.run = 0; if (p.res === "draw") s.drawn++; } s.elo = Math.max(100, s.elo + d); s.pts += pts; this.sql.exec("insert or replace into stats(uid,game,played,won,drawn,elo,pts,run,top) values(?,?,?,?,?,?,?,?,?)", s.uid, s.game, s.played, s.won, s.drawn, s.elo, s.pts, s.run, s.top); }
      this.sql.exec("insert or replace into played(uid,id,at,game,res,pts) values(?,?,?,?,?,?)", p.uid!, id, m.at, m.game, p.res, pts); out[p.uid!] = { pts, elo: d, badges: real ? this.earn(p.uid!, s) : [] };
    }
    this.sql.exec("delete from matches where at<?", Date.now() - 365 * DAY); this.sql.exec("delete from played where at<? and pts=0", Date.now() - 365 * DAY); return out;
  }
  private earn(uid: string, s?: Stat): string[] {
    const all = this.sql.exec<Stat>("select * from stats where uid=?", uid).toArray(), won = all.reduce((n, x) => n + x.won, 0), played = all.reduce((n, x) => n + x.played, 0), kinds = all.filter((x) => x.won).length, days = this.sql.exec<{ c: number }>("select count(distinct at/86400000) c from played where uid=?", uid).one().c, hard = this.sql.exec<{ c: number }>("select count(*) c from solo where uid=? and level=3 and won>0", uid).one().c;
    const now = [played >= 1 && "first", won >= 1 && "win1", won >= 10 && "win10", won >= 50 && "win50", kinds >= 3 && "kinds3", kinds >= 8 && "kinds8", kinds >= 15 && "kinds15", (s?.run ?? 0) >= 3 && "run3", (s?.run ?? 0) >= 5 && "run5", days >= 7 && "days7", hard >= 1 && "hard1", hard >= 5 && "hard5", (s?.elo ?? 0) >= 1200 && "elo1200"].filter((x): x is string => !!x);
    const had = new Set(this.sql.exec<{ badge: string }>("select badge from badges where uid=?", uid).toArray().map((x) => x.badge)), fresh = now.filter((b) => !had.has(b)); for (const b of fresh) this.sql.exec("insert into badges(uid,badge,at) values(?,?,?)", uid, b, Date.now()); return fresh;
  }
  /** A game against the computer. It runs on the person's own device, so it is only for their own numbers and never for the ranking. */
  solo(uid: string, game: string, level: number, won: boolean) { this.sql.exec(`insert into solo(uid,game,level,won,lost) values(?,?,?,?,?) on conflict(uid,game,level) do update set won=won+excluded.won, lost=lost+excluded.lost`, uid, game, level, +won, +!won); return { badges: this.earn(uid) }; }
  board(uid: string, sees: string[], game: string, days: number) {
    const ids = [uid, ...sees].slice(0, 90), q = marks(ids.length);
    if (game) return this.sql.exec<any>(`select uid, elo, pts, won, played from stats where game=? and played>0 and uid in (${q}) order by elo desc, won desc limit 50`, game, ...ids).toArray();
    return this.sql.exec<any>(`select uid, sum(pts) pts, sum(res='win') won, count(*) played from played where at>? and uid in (${q}) group by uid having sum(pts)>0 order by 2 desc, 3 desc limit 50`, days ? Date.now() - days * DAY : 0, ...ids).toArray();
  }
  player(uid: string, sees: string[]) {
    const ok = new Set([uid, ...sees]), stats = this.sql.exec<Stat>("select * from stats where uid=? order by played desc", uid).toArray(), last = this.sql.exec<any>("select p.res, p.pts, p.at, m.game, m.data from played p join matches m on m.id=p.id where p.uid=? order by p.at desc limit 30", uid).toArray();
    return { stats, points: this.sql.exec<{ n: number }>("select coalesce(sum(pts),0) n from stats where uid=?", uid).one().n, badges: this.sql.exec<{ badge: string; at: number }>("select badge, at from badges where uid=? order by at desc", uid).toArray(), solo: this.sql.exec<any>("select game, level, won, lost from solo where uid=?", uid).toArray(),
      // People whom the person asking may not know are left without a name.
      last: last.map((x) => { const m = JSON.parse(x.data) as Match; return { game: x.game, at: x.at, res: x.res, pts: x.pts, why: m.why, mins: m.mins, with: m.people.filter((p) => p.uid !== uid).map((p) => (p.uid && !ok.has(p.uid) ? "Someone" : p.name)) }; }) };
  }

  // ---------------------------------------------------------------- guests
  pass(uid: string, name: string) { const now = Date.now(); this.sql.exec("delete from passes where until<?", now); const old = this.sql.exec<{ code: string }>("select code from passes where uid=? and until>? order by until desc", uid, now + 20 * DAY).toArray()[0]; if (old) return old.code; const code = rid(12); this.sql.exec("insert into passes(code,uid,name,until) values(?,?,?,?)", code, uid, name, now + 30 * DAY); return code; }
  passOk(code: string) { return this.sql.exec<{ uid: string; name: string; until: number }>("select uid,name,until from passes where code=? and until>?", code, Date.now()).toArray()[0] ?? null; }
  passOff(uid: string) { this.sql.exec("delete from passes where uid=?", uid); }
  /** An account was deleted. */
  gone(uid: string) {
    for (const x of this.sql.exec<{ id: string; data: string }>("select m.id, m.data from matches m join played p on p.id=m.id where p.uid=?", uid).toArray()) { const m = JSON.parse(x.data) as Match; for (const p of m.people) if (p.uid === uid) { delete p.uid; p.name = "Deleted account"; } this.sql.exec("update matches set data=? where id=?", JSON.stringify(m), x.id); }
    const t = this.sql.exec<{ id: string }>("select id from tables where host=?", uid).toArray().map((x) => x.id); for (const k of ["stats", "solo", "badges", "passes", "played", "at_table"]) this.sql.exec(`delete from ${k} where uid=?`, uid); return t;
  }
  cupsWith(uid: string) { return this.sql.exec<{ id: string }>("select id from at_cup where uid=?", uid).toArray().map((x) => x.id);
  }
}
