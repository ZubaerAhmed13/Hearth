// Parts that the Meetings tab and the meeting itself both show. Kept small, because the tab loads with the app.
import { Fragment } from "react";
import { download } from "../lib/files";
import { Icon, hhmm } from "../ui/bits";
import type { Access, Allow, Role } from "./call";

export const ROLES: Record<Role, string> = { host: "Organizer", cohost: "Co-organizer", presenter: "Presenter", participant: "Participant", guest: "Guest" };
export const DOORS: [Access, string, string][] = [["open", "Open", "Anyone with the link comes straight in."], ["members", "People on Hearth", "People with an account come straight in."], ["lobby", "Waiting room", "Everyone waits until you let them in."], ["restricted", "Only invited people", "Nobody else can join, even with the link."]];
export const ALLOWS: [keyof Allow, string][] = [["mic", "Turn on their microphone"], ["cam", "Turn on their camera"], ["share", "Share their screen"], ["chat", "Write in the chat"], ["react", "Send reactions"]];
export function Doors({ value, guests, on }: { value: Access; guests: "lobby" | "no"; on: (a: Access, g: "lobby" | "no") => void }) {
  return <fieldset className="doors"><legend>Who can join</legend>{DOORS.map(([k, t, s]) => <Fragment key={k}><label className="door1"><input type="radio" name="access" checked={value === k} onChange={() => on(k, guests)} /><span><b>{t}</b><small>{s}</small></span></label>{k === "members" && value === "members" && <label className="check sub1"><span>Guests without an account wait until someone lets them in</span><input type="checkbox" className="sw" checked={guests === "lobby"} onChange={(e) => on("members", e.target.checked ? "lobby" : "no")} /></label>}</Fragment>)}</fieldset>;
}
export type Sheet = { title: string; from: number; to: number; most: number; msgs: number; rec: boolean; people: { name: string; role: Role; member: boolean; first: number; last: number; here: number; talk: number; msgs: number; hands: number }[] };
export const span = (ms: number) => { const m = Math.round(ms / 60_000); return ms < 60_000 ? `${Math.round(ms / 1000)} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
/** Opens in Excel and Google Sheets. */
export function csv(s: Sheet) {
  const q = (t: unknown) => { const x = String(t); return `"${(/^[=+\-@\t]/.test(x) ? `'${x}` : x).replace(/"/g, '""')}"`; }, d = (t: number) => new Date(t).toLocaleString("sv-SE"), min = (ms: number) => (ms / 60_000).toFixed(1);
  const rows = [["Meeting", s.title], ["Started", d(s.from)], ["Ended", d(s.to)], ["Minutes", min(s.to - s.from)], ["Most people at once", s.most], [], ["Name", "Role", "Account", "First joined", "Last left", "Minutes there", "Minutes speaking", "Messages", "Hands raised"], ...s.people.map((p) => [p.name, ROLES[p.role], p.member ? "Hearth" : "Guest", d(p.first), d(p.last), min(p.here), min(p.talk), p.msgs, p.hands])];
  download(new Blob(["\ufeff" + rows.map((r) => r.map(q).join(",")).join("\r\n")], { type: "text/csv" }), `${s.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Meeting"} ${d(s.from).slice(0, 10)}.csv`);
}
export function Attendance({ s }: { s: Sheet }) {
  const long = Math.max(1, s.to - s.from);
  return <><dl className="facts"><div><dt>Length</dt><dd>{span(s.to - s.from)}</dd></div><div><dt>People</dt><dd>{s.people.length}</dd></div><div><dt>Messages</dt><dd>{s.msgs}</dd></div></dl>
    <ul className="att1">{s.people.map((p, i) => <li key={i}><div><b>{p.name}</b><small>{ROLES[p.role]}</small></div><span className="bar1" aria-hidden="true"><i style={{ left: `${((p.first - s.from) / long) * 100}%`, width: `${Math.max(2, ((p.last - p.first) / long) * 100)}%` }} /></span><small>{hhmm(p.first)} to {hhmm(p.last)}, there for {span(p.here)}, spoke for {span(p.talk)}{p.msgs ? `, ${p.msgs} ${p.msgs === 1 ? "message" : "messages"}` : ""}</small></li>)}</ul>
    <button className="btn ghost" onClick={() => csv(s)}><Icon n="get" />Save as a table</button></>;
}
