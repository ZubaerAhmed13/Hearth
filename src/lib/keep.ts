// Saves chats as a file that opens in any browser, without Hearth. Everything is put together on this device.
import { type Chat, type Msg, get, isSelf, nameOf, title } from "./store";
import { clock, fileUrl, size } from "./files";
import { rpc } from "./api";
import { preview } from "../ui/Bubble";

/** More than this is hard for a phone to put into one file. */
const MOST = 1_000_000_000;
export type Step = { what: "read" | "files"; n: number; of?: number; bytes?: number };

// ---- a zip file without squeezing: photos and videos are small already
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
async function crc(b: Blob) { let c = ~0; for (let i = 0; i < b.size; i += 4e6) for (const x of new Uint8Array(await b.slice(i, i + 4e6).arrayBuffer())) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; }
export async function zip(files: { name: string; data: Blob }[], at = new Date()): Promise<Blob> {
  const out: BlobPart[] = [], list: BlobPart[] = [], time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1), day = ((at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(); let pos = 0, dir = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), sum = await crc(f.data), h = new DataView(new ArrayBuffer(30)), d = new DataView(new ArrayBuffer(46));
    const same = (v: DataView, o: number) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, day, true); v.setUint32(o + 10, sum, true); v.setUint32(o + 14, f.data.size, true); v.setUint32(o + 18, f.data.size, true); v.setUint16(o + 22, name.length, true); };
    h.setUint32(0, 0x04034b50, true); same(h, 4); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); same(d, 6); d.setUint32(42, pos, true);
    out.push(h.buffer, name, f.data); list.push(d.buffer, name); pos += 30 + name.length + f.data.size; dir += 46 + name.length;
  }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dir, true); e.setUint32(16, pos, true);
  return new Blob([...out, ...list, e.buffer], { type: "application/zip" });
}

// ---- pages
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plain = (s: string, n = 60) => s.normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff<>:"/\\|?*]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+|[. ]+$/g, "").slice(0, n).trim() || "file";
const CSS = `:root{color-scheme:light dark;--bg:#f4f2fb;--paper:#fff;--ink:#1d1b33;--mute:#625f7c;--own:#ddd6ff}@media(prefers-color-scheme:dark){:root{--bg:#14121f;--paper:#221f33;--ink:#f2f0fb;--mute:#aaa6c4;--own:#3d3568}}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}main{max-width:760px;margin:0 auto;padding:24px 16px 60px}h1{font-size:1.6rem;margin:0 0 4px}header p{color:var(--mute);margin:0 0 24px}h2{font-size:.9rem;font-weight:600;text-align:center;color:var(--mute);margin:26px 0 12px}.m{max-width:82%;width:fit-content;background:var(--paper);border-radius:18px;padding:9px 13px;margin:6px 0}.m.own{background:var(--own);margin-left:auto}.m b{display:block;font-size:.88rem}.m small{display:block;color:var(--mute);font-size:.8rem;text-align:right}.m p{margin:2px 0;white-space:pre-wrap}.m blockquote{margin:4px 0;padding-left:9px;border-left:3px solid currentColor;opacity:.75;font-size:.92rem}.m img,.m video{display:block;max-width:100%;max-height:440px;border-radius:12px;margin:5px 0}.m audio{width:260px;max-width:100%}.s{text-align:center;color:var(--mute);font-size:.9rem;margin:12px 0}a{color:inherit}ul{list-style:none;padding:0}li a{display:block;background:var(--paper);border-radius:16px;padding:13px 16px;margin:8px 0;text-decoration:none}li small{display:block;color:var(--mute)}`;
const page = (name: string, body: string) => new Blob([`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; media-src 'self' file:; style-src 'unsafe-inline'"><title>${esc(name)}</title><style>${CSS}</style></head><body><main>${body}</main></body></html>`], { type: "text/html" });
const say = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleString([], o);

/** Messages that go away by themselves, or can only be seen once, are not meant to be kept. */
const keeps = (m: Msg) => !m.deleted && !m.exp && !m.file?.once;
const cards = (m: Msg) => { const f = m.file as unknown as { opts?: string[]; lat?: number; lng?: number } | null; if (m.kind === "poll" && f?.opts) return `<p>${f.opts.map((o, i) => `${esc(o)}: ${(m.votes ?? []).filter((v) => v.c.includes(i)).length}`).join("<br>")}</p>`; return ""; };

async function all(c: Chat, stop: AbortSignal, step: (n: number) => void) {
  const l: Msg[] = []; let before: number | null = null, seen = 0;
  for (;;) { stop.throwIfAborted(); const p: Msg[] = await rpc<Msg[]>("list_messages", { p_chat: c.id, p_before: before, p_limit: 200 }); l.push(...p.filter(keeps)); seen += p.length; step(seen); if (p.length < 200) break; before = Math.min(...p.map((m) => m.id)); }
  return l.sort((a, b) => a.id - b.id);
}

export async function saveChats(chats: Chat[], media: boolean, stop: AbortSignal, step: (s: Step) => void): Promise<{ file: Blob; name: string; left: number; messages: number }> {
  const got: { c: Chat; l: Msg[] }[] = []; let n = 0;
  for (const c of chats) { const was = n; got.push({ c, l: await all(c, stop, (x) => { n = was + x; step({ what: "read", n }); }) }); }
  const out: { name: string; data: Blob }[] = [], where = new Map<string, string>(), names = new Set<string>(); let bytes = 0, left = 0;
  if (media) {
    const want = new Map<string, Msg>(); for (const { l } of got) for (const m of l) if (m.file?.id && m.file.size) want.set(m.file.id, m); let i = 0;
    for (const [id, m] of want) {
      stop.throwIfAborted(); step({ what: "files", n: ++i, of: want.size, bytes }); const f = m.file!; if (bytes + f.size > MOST) { left++; continue; }
      const b = await fetch(fileUrl(f), { signal: stop, credentials: "same-origin" }).then((r) => (r.ok ? r.blob() : null)).catch((e) => { stop.throwIfAborted(); return e && null; }); if (!b) { left++; continue; }
      const d = new Date(m.at), p2 = (x: number) => String(x).padStart(2, "0"), dot = /\.[a-z0-9]{1,8}$/i.exec(f.name ?? "")?.[0] ?? "", base = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${plain((f.name || "file").slice(0, dot ? -dot.length : undefined), 50)}`; let name = `files/${base}${dot}`; for (let k = 2; names.has(name.toLowerCase()); k++) name = `files/${base} ${k}${dot}`;
      names.add(name.toLowerCase()); where.set(id, name); bytes += b.size; out.push({ name, data: b });
    }
  }
  const me = get().me, by = (m: Msg) => (m.sender === me ? get().members[me]?.name ?? "You" : nameOf(m.sender)), made = `Saved on ${say(Date.now(), { dateStyle: "long", timeStyle: "short" })}`, used = new Set<string>();
  const list = got.map(({ c, l }) => {
    const name = title(c); let file = plain(name), k = 1; while (used.has(file.toLowerCase()) || file.toLowerCase() === "index") file = `${plain(name)} ${++k}`; used.add(file.toLowerCase()); let day = "", h = `<header><h1>${esc(name)}</h1><p>${esc(made)}</p></header>`;
    for (const m of l) {
      const d = say(m.at, { dateStyle: "full" }); if (d !== day) { day = d; h += `<h2>${esc(d)}</h2>`; } if (m.kind === "system") { const t = preview(m); if (t) h += `<p class="s">${esc(t)}</p>`; continue; }
      const f = m.file, src = f?.id ? where.get(f.id) : undefined, u = src ? encodeURI(src).replace(/[#?]/g, encodeURIComponent) : "", word = { image: "Photo", video: "Video", audio: `Voice message${f?.dur ? ` ${clock(f.dur)}` : ""}`, file: `${f?.name ?? "File"}${f?.size ? `, ${size(f.size)}` : ""}` }[m.kind as string], own = m.sender === me;
      const show = word === undefined ? (m.kind === "text" ? "" : `<p>${esc(preview(m))}</p>${cards(m)}`) : !u ? `<p>${esc(word)} (not in this file)</p>` : m.kind === "image" ? `<a href="${u}"><img src="${u}" alt="Photo" loading="lazy"></a>` : m.kind === "video" ? `<video src="${u}" controls preload="none"></video>` : m.kind === "audio" ? `<audio src="${u}" controls preload="none"></audio>` : `<p><a href="${u}" download>${esc(word)}</a></p>`;
      const body = m.body && (m.kind === "text" || word !== undefined) ? `<p>${esc(m.body)}</p>` : "", re = m.reply as { kind: string; body: string; sender?: string } | null, hearts = m.reactions.length ? ` ${m.reactions.map((r) => esc(r.e)).join("")}` : "";
      h += `<div class="m${own ? " own" : ""}">${c.kind === "group" && !own ? `<b>${esc(by(m))}</b>` : ""}${re ? `<blockquote>${esc((re.body || "Photo or file").slice(0, 160))}</blockquote>` : ""}${show}${body}<small>${esc(say(m.at, { timeStyle: "short" }))}${m.edited ? ", edited" : ""}${hearts}</small></div>`;
    }
    if (!l.length) h += `<p class="s">No messages</p>`; return { file, name, n: l.length, page: page(name, h), data: { name, kind: c.kind, messages: l.map((m) => ({ at: new Date(m.at).toISOString(), from: by(m), kind: m.kind, text: m.kind === "text" ? m.body : preview(m), ...(m.file?.id ? { file: where.get(m.file.id) ?? null, name: m.file.name } : {}) })) } };
  });
  const single = list.length === 1, name = `Hearth ${single ? list[0].file : "chats"} ${new Date().toISOString().slice(0, 10)}.zip`;
  const pages = single ? [{ name: `${list[0].file}.html`, data: list[0].page }] : [{ name: "Open me.html", data: page("Hearth", `<header><h1>Your chats</h1><p>${esc(made)}</p></header><ul>${list.map((x) => `<li><a href="${encodeURIComponent(x.file)}.html">${esc(x.name)}<small>${x.n === 1 ? "1 message" : `${x.n.toLocaleString()} messages`}</small></a></li>`).join("")}</ul>`) }, ...list.map((x) => ({ name: `${x.file}.html`, data: x.page }))];
  stop.throwIfAborted(); const file = await zip([...pages, { name: "messages.json", data: new Blob([JSON.stringify(list.map((x) => x.data), null, 1)], { type: "application/json" }) }, ...out]); stop.throwIfAborted();
  return { file, name, left, messages: list.reduce((a, x) => a + x.n, 0) };
}
export const keepable = (l: Chat[], open: boolean) => l.filter((c) => (open || !c.locked) && !(isSelf(c) && !c.created));
