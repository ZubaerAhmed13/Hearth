// When a meeting takes place. Used by the website and by the server, with the same rules as app.next_at in the database.
export type Rep = "" | "day" | "weekday" | "week" | "month";
export type Plan = { start: number | null; mins: number; tz: string; rep: Rep; until?: string | null };

const parts = (t: number, tz: string) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(t).map((x) => [x.type, +x.value])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second); };
/** A clock time in a time zone, as a moment. */
const moment = (wall: number, tz: string) => { let t = wall - (parts(wall, tz) - wall); t = wall - (parts(t, tz) - t); return t; };
const DAY = 86_400_000;
const nth = (wall: number, rep: Rep, n: number) => { if (rep !== "month") return wall + n * DAY * (rep === "week" ? 7 : 1); const d = new Date(wall), m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1, d.getUTCHours(), d.getUTCMinutes())); m.setUTCDate(Math.min(d.getUTCDate(), new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).getUTCDate())); return +m; };

/** The next time it takes place, or the one that is going on. Null when it is over for good. */
export function nextAt(p: Plan, now = Date.now()): number | null {
  if (!p.start) return null;
  if (!p.rep) return p.start + p.mins * 60_000 > now ? p.start : null;
  const wall = parts(p.start, p.tz), last = p.until ? Date.parse(`${p.until}T23:59:59Z`) : nth(wall, "month", 12);
  for (let n = 0; n <= 370; n++) { const w = nth(wall, p.rep, n); if (w > last) return null; if (p.rep === "weekday" && [0, 6].includes(new Date(w).getUTCDay())) continue; const t = moment(w, p.tz); if (t + p.mins * 60_000 > now) return t; }
  return null;
}
/** The moment after which the link is of no use any more. */
export function lastEnd(p: Plan): number {
  if (!p.start) return 0; if (!p.rep) return p.start + p.mins * 60_000;
  const wall = parts(p.start, p.tz); return (p.until ? moment(Date.parse(`${p.until}T23:59:59Z`), p.tz) : moment(nth(wall, "month", 12), p.tz)) + p.mins * 60_000;
}

export const repText = (r: Rep) => ({ "": "", day: "every day", weekday: "Monday to Friday", week: "every week", month: "every month" })[r];
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
export const dayText = (t: number, now = Date.now()) => (sameDay(t, now) ? "Today" : sameDay(t, now + DAY) ? "Tomorrow" : new Date(t).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", ...(new Date(t).getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) }));
export const timeText = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
export const lenText = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

// ------------------------------------------------------------- calendars
type Cal = Plan & { title: string; url: string; id: string; note?: string };
const two = (n: number) => String(n).padStart(2, "0");
const stamp = (w: number) => { const d = new Date(w); return `${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}T${two(d.getUTCHours())}${two(d.getUTCMinutes())}00`; };
const rule = (c: Cal) => { if (!c.rep) return ""; const end = stamp(lastEnd(c)) + "Z"; return `RRULE:FREQ=${{ day: "DAILY", weekday: "WEEKLY;BYDAY=MO,TU,WE,TH,FR", week: "WEEKLY", month: "MONTHLY" }[c.rep]};UNTIL=${end}`; };
const clean = (t: string) => t.replace(/\\/g, "\\\\").replace(/[;,]/g, (x) => `\\${x}`).replace(/\r?\n/g, "\\n");
const fold = (l: string) => { const out: string[] = []; let cur = "", n = 0; for (const ch of l) { const b = new TextEncoder().encode(ch).length; if (n + b > 73) { out.push(cur); cur = " "; n = 1; } cur += ch; n += b; } return [...out, cur].join("\r\n"); };
/** A file every calendar understands. Times that repeat carry their time zone, so summer time doesn't move them. */
export function ics(c: Cal): string {
  const at = c.start!, end = at + c.mins * 60_000, z = (t: number) => `${stamp(t)}Z`, when = c.rep ? [`DTSTART;TZID=${c.tz}:${stamp(parts(at, c.tz))}`, `DTEND;TZID=${c.tz}:${stamp(parts(end, c.tz))}`] : [`DTSTART:${z(at)}`, `DTEND:${z(end)}`];
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hearth//Meetings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT", `UID:${c.id}@hearth`, `DTSTAMP:${z(Date.now())}`, ...when, ...(c.rep ? [rule(c)] : []), `SUMMARY:${clean(c.title)}`, `DESCRIPTION:${clean([c.note, `Join: ${c.url}`].filter(Boolean).join("\n"))}`, `LOCATION:${clean(c.url)}`, `URL:${c.url}`, "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${clean(c.title)}`, "TRIGGER:-PT10M", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
export function googleLink(c: Cal): string {
  const end = c.start! + c.mins * 60_000, q = new URLSearchParams({ action: "TEMPLATE", text: c.title, dates: `${stamp(parts(c.start!, c.tz))}/${stamp(parts(end, c.tz))}`, ctz: c.tz, details: [c.note, `Join: ${c.url}`].filter(Boolean).join("\n"), location: c.url });
  if (c.rep) q.set("recur", rule(c)); return `https://calendar.google.com/calendar/render?${q}`;
}
