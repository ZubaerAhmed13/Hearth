// The website, the server and the database must agree on when a meeting takes place.
import assert from "node:assert/strict"; import pg from "pg"; import { nextAt, lastEnd, ics, googleLink } from "../src/meet/when.ts";
const db = new pg.Client({ connectionString: "postgres://postgres:pg@localhost/" + (process.argv[2] ?? "hearth") }); await db.connect(); let n = 0;
for (const tz of ["Europe/Berlin", "America/New_York", "Asia/Dhaka", "UTC"]) for (const rep of ["day", "weekday", "week", "month"]) for (const start of ["2027-01-31T17:30:00Z", "2027-03-27T01:30:00Z", "2026-10-20T23:15:00Z"]) for (const until of [null, "2027-06-10"]) for (const now of ["2027-01-01T00:00:00Z", "2027-03-28T18:00:00Z", "2027-04-02T18:00:00Z", "2027-06-10T12:00:00Z", "2027-11-05T09:00:00Z", "2029-01-01T00:00:00Z"]) {
  const a = nextAt({ start: Date.parse(start), mins: 45, tz, rep, until }, Date.parse(now)), b = (await db.query("select app.ms(app.next_at(row('abcdefghijklmnopq','t',gen_random_uuid(),'',$1::timestamptz,45,$2,$3,$4::date,null,now(),null)::app.meetings,$5::timestamptz)) v", [start, tz, rep, until, now])).rows[0].v;
  assert.equal(a, b === null ? null : Number(b), JSON.stringify({ tz, rep, start, until, now, js: a && new Date(a), sql: b && new Date(Number(b)) })); n++;
}
const c = { id: "x", title: "Plan; budget, 2027 – " + "ä".repeat(60), url: "https://h.test/m/x", start: Date.parse("2027-03-01T17:30:00Z"), mins: 45, tz: "Europe/Berlin", rep: "week", until: "2027-06-10", note: "Line 1\nLine 2" }, t = ics(c);
assert.ok(t.includes("DTSTART;TZID=Europe/Berlin:20270301T183000") && t.includes("RRULE:FREQ=WEEKLY;UNTIL=") && t.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)); assert.match(googleLink(c), /dates=20270301T183000%2F20270301T191500/); assert.ok(lastEnd(c) > Date.parse("2027-06-10T12:00:00Z"));
console.log(`ok ${n} times are the same everywhere, and the calendar file is valid`); await db.end();
