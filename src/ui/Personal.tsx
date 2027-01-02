// What people set up for themselves: looks, sounds, lists, privacy, starred messages and locked chats.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Chat, type Msg, colourOf, get, guard, isSelf, nameOf, openChat, other, photo, savePrefs, savePrivacy, setChats, soundOf, star, title, toast, unlock, useStore } from "../lib/store";
import { rightPassword, rpc } from "../lib/api";
import { shrinkWall, upload } from "../lib/files";
import { filesApi } from "../lib/api";
import { BUBBLES, COLOURS, GROUNDS, HEARTH, type List, type Look, PATTERNS, SCENES, SIZES, THEMES, accentVars, usable, isHex, mode, oldWall, paper } from "../lib/look";
import { NONE, RING, RINGS, TONE, TONES, hushSample, sample } from "../lib/sound";
import { preview } from "./Bubble";
import { TwoStep } from "./Security";
import { SaveChats } from "./Keep";
import { Avatar, Confirm, Icon, IconBtn, Sheet, tint, when } from "./bits";

// ------------------------------------------------------------------- looks
/** A small piece of a chat that shows what the choice looks like. */
function Demo({ wall, c, id, tall }: { wall?: string; c?: string; id?: string; tall?: boolean }) {
  const p = paper(wall, mode.dark());
  return <div className={`demo paper ${p.cls} ${c ? "tinted" : ""} ${tall ? "tall" : ""}`} style={{ ...tint(id ?? "demo"), ...(c ? accentVars(c) : {}), ...p.style }} aria-hidden="true"><div className="line first last"><div className="bub"><span className="txt">Dinner at seven?</span><span className="meta">18:02</span></div></div><div className="line own first last"><div className="bub"><span className="txt">Yes, I'll bring the salad 🥗</span><span className="meta">18:04</span></div></div></div>;
}
const Swatch = ({ on, label, style, cls = "", go, children }: { on: boolean; label: string; style?: object; cls?: string; go: () => void; children?: ReactNode }) => <button type="button" className={`sw1 ${cls}`} aria-pressed={on} aria-label={label} title={label} style={style} onClick={go}>{children}{on && <i><Icon n="check" s={16} w="bold" /></i>}</button>;

function Colours({ value, onPick, none }: { value: string; onPick: (c: string) => void; none?: string }) {
  const wait = useRef(0), late = (c: string) => { clearTimeout(wait.current); wait.current = window.setTimeout(() => onPick(c), 250); }; // the colour wheel moves a lot
  const own = value && !COLOURS.some(([, h]) => h === value);
  return <div className="sws" role="group" aria-label="Colour">{none && <Swatch on={!value} label={none} cls="nil" go={() => onPick("")}><Icon n="minus" s={20} /></Swatch>}{COLOURS.map(([n, h]) => <Swatch key={h} on={value === h} label={n} style={{ background: h }} go={() => onPick(h)} />)}
    <label className={`sw1 rainbow ${own ? "has" : ""}`} title="Your own colour" style={own ? { background: value } : undefined}><Icon n={own ? "check" : "plus"} s={20} w="bold" /><input type="color" value={isHex(value) ? value : HEARTH} onChange={(e) => late(usable(e.target.value))} aria-label="Your own colour" /></label></div>;
}

function Walls({ value, onPick, person }: { value: string | undefined; onPick: (w: string) => void; person: string }) {
  const ref = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), i = (value ?? "").indexOf("/"), a = i < 0 ? value ?? "" : value!.slice(0, i), b = i < 0 ? "" : value!.slice(i + 1), plain = a !== "own" && a !== "scene" && value !== undefined, ground = plain ? a : "", dark = mode.dark();
  const own = async (f?: File) => { if (!f) return; setBusy(true); const r = await guard(shrinkWall(f).catch(() => { toast("This picture can't be used. Try another one."); return null; }).then((x) => x && upload(x, "wallpaper.jpg", "chat", () => {}).promise)); setBusy(false); if (r) onPick(`own/${r.id}`); };
  const T = ({ w, label }: { w: string; label: string }) => { const p = paper(w, dark); return <button type="button" className={`wt paper ${p.cls}`} style={{ ...tint(person), ...p.style }} aria-pressed={value === w} onClick={() => onPick(w)}><span>{label}</span></button>; };
  return <><h3 className="cap">Pattern</h3><div className="wts" role="group" aria-label="Pattern">{PATTERNS.map(([k, n]) => <T key={k} w={ground || k ? `${ground}/${k}` : ""} label={n} />)}</div>
    <h3 className="cap">Background colour</h3><div className="sws" role="group" aria-label="Background colour">{GROUNDS.map(([k, n]) => { const p = paper(`${k}/`, dark); return <Swatch key={k} on={plain && ground === k} label={n} cls={`paper ${p.cls}`} style={{ ...tint(person), ...p.style }} go={() => onPick(k || (plain && b) ? `${k}/${plain ? b : ""}` : "")} />; })}</div>
    <h3 className="cap">Places</h3><div className="wts" role="group" aria-label="Places">{SCENES.map(([k, n]) => <T key={k} w={`scene/${k}`} label={n} />)}</div>
    <h3 className="cap">Your own picture</h3><button type="button" className="btn ghost" disabled={busy} onClick={() => ref.current!.click()}><Icon n="image" />{busy ? "Uploading…" : a === "own" ? "Choose another picture" : "Choose a picture"}</button><input ref={ref} type="file" accept="image/*" hidden onChange={(e) => { own(e.target.files?.[0]); e.target.value = ""; }} /></>;
}
/** An own picture that is no longer used anywhere frees its space. */
function tidy(was?: string) {
  if (!was?.startsWith("own/")) return; const s = get();
  if (s.prefs.wall !== was && !Object.values(s.chats).some((c) => c.look?.w === was)) filesApi(`files/${was.slice(4)}`, { method: "DELETE" }).catch(() => {});
}

export function Appearance() {
  const p = useStore((s) => s.prefs), me = useStore((s) => s.me), plus = useStore((s) => s.plus), members = useStore((s) => s.members), [m, setM] = useState(mode.get()), [part, setPart] = useState<"theme" | "wall" | "text">("theme");
  const someone = Object.keys(members).find((x) => x !== me) ?? me, accent = p.accent || HEARTH, wall = p.wall ?? (oldWall.get() ? undefined : "");
  const setWall = async (w: string) => { const was = p.wall; oldWall.drop(); await savePrefs({ wall: w }); tidy(was); };
  return <><Demo wall={wall} id={someone} tall />
    <fieldset className="seg themes"><legend className="vh">Light or dark</legend>{[["auto", "Auto", "half"], ["light", "Light", "sun"], ["dark", "Dark", "moon"]].map(([k, l, n]) => <label key={k}><input type="radio" name="theme" checked={m === k} onChange={() => { mode.set(k); setM(k); }} /><span><Icon n={n} />{l}</span></label>)}</fieldset>
    {plus && <><div className="chips wrap" role="group" aria-label="Part">{([["theme", "Theme"], ["wall", "Wallpaper"], ["text", "Messages"]] as const).map(([k, l]) => <button key={k} aria-pressed={part === k} onClick={() => setPart(k)}>{l}</button>)}</div>
      {part === "theme" && <><div className="ths">{THEMES.map((t) => { const q = paper(t.wall, mode.dark()); return <button key={t.name} type="button" className={`th1 paper tinted ${q.cls}`} style={{ ...tint(someone), ...accentVars(t.accent), ...q.style }} aria-pressed={accent === t.accent && (p.wall ?? "") === t.wall} onClick={() => { const was = p.wall; oldWall.drop(); savePrefs({ accent: t.accent, wall: t.wall, bubble: t.bubble }).then(() => tidy(was)); }}><i /><i className="o" /><span>{t.name}</span></button>; })}</div><h3 className="cap">Just the colour</h3><Colours value={accent} onPick={(c) => savePrefs({ accent: c })} /></>}
      {part === "wall" && <Walls value={wall} person={someone} onPick={setWall} />}
      {part === "text" && <><h3 className="cap">Bubbles</h3><div className="bbs">{BUBBLES.map(([k, n]) => <button key={k} type="button" aria-pressed={(p.bubble || "round") === k} onClick={() => savePrefs({ bubble: k })}><span className={`b1 ${k}`} /><span>{n}</span></button>)}</div><h3 className="cap">Text size</h3><div className="bbs">{SIZES.map(([k, n]) => <button key={k} type="button" aria-pressed={(p.size ?? 16) === k} onClick={() => savePrefs({ size: k })}><b style={{ fontSize: k * 1.35 }}>Aa</b><span>{n}</span></button>)}</div></>}</>}
  </>;
}
/** The look of one chat. Only you see it. */
export function ChatLook({ c, onClose }: { c: Chat; onClose: () => void }) {
  const app = useStore((s) => s.prefs), l = c.look ?? {}, id = c.kind === "group" ? c.id : other(c)?.id ?? c.id;
  const put = async (x: Partial<Look>) => { const was = l.w, n = Object.fromEntries(Object.entries({ ...l, ...x }).filter(([, v]) => v !== undefined && v !== null)) as Look; if (!n.c) delete n.c; await setChats([c.id], { look: n }); tidy(was); };
  return <Sheet title="Theme for this chat" wide onClose={onClose}><p className="hint">Only you see this.</p><Demo wall={l.w ?? app.wall} c={colourOf(c)} id={id} tall /><h3 className="cap">Colour</h3><Colours value={l.c ?? ""} none="Same as the app" onPick={(x) => put({ c: x })} /><Walls value={l.w} person={id} onPick={(w) => put({ w })} />{(l.c || l.w !== undefined) && <button className="btn ghost" onClick={() => put({ c: undefined, w: undefined })}>Use the app's look again</button>}</Sheet>;
}

// ------------------------------------------------------------------ sounds
function Tones({ kind, value, def, onPick, app }: { kind: "tone" | "ring"; value: string | undefined; def: string; onPick: (k: string) => void; app?: string }) {
  const all = kind === "tone" ? TONES : RINGS, cur = value || (app !== undefined ? "" : def), list: [string, string][] = [...(app !== undefined ? [["", `Same as the app (${app})`] as [string, string]] : []), ...Object.entries(all).map(([k, t]) => [k, t.name] as [string, string]), [NONE, "No sound"]];
  useEffect(() => hushSample, []);
  return <ul className="plain tones">{list.map(([k, n]) => <li key={k}><label className="tone"><input type="radio" name={kind} checked={cur === k} onChange={() => onPick(k)} onClick={() => sample(kind, k || (kind === "tone" ? get().prefs.tone || TONE : get().prefs.ring || RING))} /><span>{n}</span>{k !== NONE && <Icon n="play" s={17} />}</label></li>)}</ul>;
}
const toneName = (k?: string) => (k === NONE ? "No sound" : (TONES[k || TONE] ?? TONES[TONE]).name), ringName = (k?: string) => (k === NONE ? "No sound" : (RINGS[k || RING] ?? RINGS[RING]).name);
const closedNote = <p className="hint">You hear these while Hearth is open. When it's closed, your phone plays its own notification sound, because websites can't change that.</p>;
export function Sounds() {
  const p = useStore((s) => s.prefs);
  return <><label className="check"><span>Sounds for new messages</span><input type="checkbox" className="sw" checked={!p.quiet} onChange={(e) => savePrefs({ quiet: e.target.checked ? null : true })} /></label><h3 className="cap">Ringtone</h3><Tones kind="ring" value={p.ring} def={RING} onPick={(k) => savePrefs({ ring: k })} /><h3 className="cap">Message sound</h3><Tones kind="tone" value={p.tone} def={TONE} onPick={(k) => savePrefs({ tone: k })} />{closedNote}</>;
}
export function ChatSounds({ c, onClose }: { c: Chat; onClose: () => void }) {
  const p = useStore((s) => s.prefs), l = c.look ?? {}, put = (x: Partial<Look>) => setChats([c.id], { look: Object.fromEntries(Object.entries({ ...l, ...x }).filter(([, v]) => v)) as Look });
  const keepW = (x: Partial<Look>) => (l.w === "" ? setChats([c.id], { look: { ...Object.fromEntries(Object.entries({ ...l, ...x }).filter(([, v]) => v)), w: "" } as Look }) : put(x));
  return <Sheet title="Sounds for this chat" onClose={onClose}>{c.members.length > 1 && <><h3 className="cap">Ringtone</h3><Tones kind="ring" value={l.r} def="" app={ringName(p.ring)} onPick={(r) => keepW({ r })} /></>}<h3 className="cap">Message sound</h3><Tones kind="tone" value={l.t} def="" app={toneName(p.tone)} onPick={(t) => keepW({ t })} />{closedNote}</Sheet>;
}

// ------------------------------------------------------------------- lists
export const newList = (name: string, chats: string[]): List => ({ id: crypto.randomUUID().slice(0, 8), name, chats });
export function ListEdit({ l, onClose }: { l: List | null; onClose: () => void }) {
  const chats = useStore((s) => s.chats), lists = useStore((s) => s.prefs.lists) ?? [], open = useStore((s) => s.unlocked), [name, setName] = useState(l?.name ?? ""), [sel, setSel] = useState<string[]>(l?.chats ?? []), [c, setC] = useState(l?.c ?? ""), [t, setT] = useState(l?.t ?? ""), [r, setR] = useState(l?.r ?? ""), [ask, setAsk] = useState(false);
  const save = () => { const n: List = { ...(l ?? newList("", [])), name: name.trim(), chats: sel, ...(c ? { c } : { c: undefined }), ...(t ? { t } : { t: undefined }), ...(r ? { r } : { r: undefined }) }; savePrefs({ lists: l ? lists.map((x) => (x.id === l.id ? n : x)) : [...lists, n] }); onClose(); };
  const choose = (k: "tone" | "ring", v: string, go: (x: string) => void) => <select className="field" value={v} onChange={(e) => { go(e.target.value); if (e.target.value) sample(k, e.target.value); }} aria-label={k === "tone" ? "Message sound" : "Ringtone"}><option value="">Same as the app</option>{Object.entries(k === "tone" ? TONES : RINGS).map(([x, y]) => <option key={x} value={x}>{y.name}</option>)}<option value={NONE}>No sound</option></select>;
  return <Sheet title={l ? "Edit list" : "New list"} onClose={onClose}><input className="field" placeholder="Name, for example Cousins" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} aria-label="List name" />
    <h3 className="cap">Chats in this list</h3><ul className="plain scroll">{Object.values(chats).filter((x) => (!x.locked || open) && (x.last || x.kind === "group")).sort((a, b) => title(a).localeCompare(title(b))).map((x) => <li key={x.id}><label className="person"><Avatar id={x.kind === "group" ? x.id : other(x)?.id ?? x.id} name={title(x)} src={photo(x)} size={38} group={x.kind === "group"} /><span><b>{title(x)}</b></span><input type="checkbox" checked={sel.includes(x.id)} onChange={(e) => setSel(e.target.checked ? [...sel, x.id] : sel.filter((y) => y !== x.id))} /></label></li>)}</ul>
    <details className="moreinfo"><summary>Colour and sounds for the whole list</summary><div className="stack"><Colours value={c} none="Same as the app" onPick={setC} /><label className="pair"><span>Message sound</span>{choose("tone", t, setT)}</label><label className="pair"><span>Ringtone</span>{choose("ring", r, setR)}</label></div></details>
    <button className="btn" disabled={!name.trim()} onClick={save}>{l ? "Save list" : "Create list"}</button>{l && <button className="btn ghost red" onClick={() => setAsk(true)}>Delete list</button>}
    {ask && <Confirm title={`Delete the list ${l!.name}?`} text="Your chats stay where they are." yes="Delete list" onClose={() => setAsk(false)} onYes={() => { savePrefs({ lists: lists.filter((x) => x.id !== l!.id) }); onClose(); }} />}</Sheet>;
}
export function AddToList({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const lists = useStore((s) => s.prefs.lists) ?? [], [name, setName] = useState(""), has = (l: List) => ids.every((i) => l.chats.includes(i));
  const flip = (l: List) => savePrefs({ lists: lists.map((x) => (x.id !== l.id ? x : { ...x, chats: has(l) ? x.chats.filter((c) => !ids.includes(c)) : [...new Set([...x.chats, ...ids])] })) });
  return <Sheet title="Add to a list" onClose={onClose}>{lists.length > 0 && <ul className="plain">{lists.map((l) => <li key={l.id}><label className="check"><span>{l.name}</span><input type="checkbox" checked={has(l)} onChange={() => flip(l)} /></label></li>)}</ul>}<form className="row" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; savePrefs({ lists: [...lists, newList(name.trim(), ids)] }); setName(""); }}><input className="field" placeholder="New list" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} aria-label="Name of the new list" /><button className="btn small" disabled={!name.trim() || lists.length >= 20}>Create</button></form><button className="btn ghost" onClick={onClose}>Done</button></Sheet>;
}

// ------------------------------------------------------------ locked chats
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function hash(pin: string, salt: string) { const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]); return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 210_000 }, k, 256)); }
const PinBox = ({ value, onChange, label, auto }: { value: string; onChange: (v: string) => void; label: string; auto?: boolean }) => <label>{label}<input className="pinbox" type="password" inputMode="numeric" autoComplete="off" autoFocus={auto} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 8))} /></label>;
export function SetPin({ onClose, then }: { onClose: () => void; then?: () => void }) {
  const [a, setA] = useState(""), [b, setB] = useState(""), [busy, setBusy] = useState(false), bad = b.length >= a.length && a !== b;
  const save = async () => { setBusy(true); const s = hex(crypto.getRandomValues(new Uint8Array(16)).buffer); await savePrefs({ pin: { s, h: await hash(a, s) } }); setBusy(false); onClose(); then?.(); };
  return <Sheet title="PIN for locked chats" onClose={onClose}><p>Locked chats are kept in their own folder. Their messages and names don't show in your list, in search or in notifications.</p><form className="stack" onSubmit={(e) => { e.preventDefault(); if (a.length >= 4 && a === b) save(); }}><PinBox label="Choose a PIN of 4 to 8 numbers" value={a} onChange={setA} auto /><PinBox label="Type it again" value={b} onChange={setB} />{bad && a && <p className="err" role="alert">The two PINs are different.</p>}<button className="btn" disabled={a.length < 4 || a !== b || busy}>Save PIN</button></form></Sheet>;
}
let misses = 0, waitTill = 0;
/** Asks for the PIN. The Hearth password works too, for when the PIN is forgotten. */
export function Unlock({ onBack }: { onBack: () => void }) {
  const pin = useStore((s) => s.prefs.pin), me = useStore((s) => s.members[s.me]), [v, setV] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [forgot, setForgot] = useState(false), [pw, setPw] = useState("");
  const miss = (t: string) => { misses++; if (misses % 5 === 0) waitTill = Date.now() + 30_000 * (misses / 5); setErr(Date.now() < waitTill ? "Too many tries. Wait a moment and try again." : t); };
  const held = () => { if (Date.now() < waitTill) { setErr(`Too many tries. Wait ${Math.ceil((waitTill - Date.now()) / 1000)} seconds.`); return true; } return false; };
  const go = async () => { if (held()) return; if (!pin) return unlock(); setBusy(true); const ok = (await hash(v, pin.s)) === pin.h; setBusy(false); setV(""); if (ok) { misses = 0; unlock(); } else miss("That's not the PIN."); };
  const byPw = async () => { if (held()) return; setBusy(true); const r = await guard(rightPassword(me.username, pw)); setBusy(false); setPw(""); if (r === undefined) return; if (r) { misses = 0; await savePrefs({ pin: null }); unlock(); toast("Your PIN was removed. Choose a new one under You, Privacy."); } else miss("That's not your password."); };
  return <div className="gate"><i className="ai a0 rnd big"><Icon n="lock" s={34} w="fill" /></i><h2>Locked chats</h2>{forgot ? <form onSubmit={(e) => { e.preventDefault(); byPw(); }}><label>Your Hearth password<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></label>{err && <p className="err" role="alert">{err}</p>}<button className="btn" disabled={!pw || busy}>Unlock</button><button type="button" className="btn ghost" onClick={() => { setForgot(false); setErr(""); }}>Use my PIN</button></form>
    : <form onSubmit={(e) => { e.preventDefault(); go(); }}><PinBox label="Enter your PIN" value={v} onChange={(x) => { setV(x); setErr(""); }} auto />{err && <p className="err" role="alert">{err}</p>}<button className="btn" disabled={v.length < 4 || busy}>Unlock</button><button type="button" className="lnk" onClick={() => { setForgot(true); setErr(""); }}>I forgot my PIN</button></form>}<button className="btn ghost" onClick={onBack}>Back to chats</button></div>;
}

// ----------------------------------------------------------------- privacy
export function Privacy() {
  const p = useStore((s) => s.privacy), pin = useStore((s) => s.prefs.pin), open = useStore((s) => s.unlocked), safe = useStore((s) => s.safe), [set, setSet] = useState(false), [save, setSave] = useState(false);
  const change = () => (pin && !open ? toast("Open your locked chats first, then change the PIN.") : setSet(true));
  return <><label className="check two"><span><b>Last seen and online</b><small>Others see when you were last here. If you turn this off, you can't see it for others either.</small></span><input type="checkbox" className="sw" checked={p.seen} onChange={(e) => savePrivacy({ ...p, seen: e.target.checked })} /></label>
    <label className="check two"><span><b>Read receipts</b><small>Others see that you read their message. If you turn this off, you can't see it for others either.</small></span><input type="checkbox" className="sw" checked={p.read} onChange={(e) => savePrivacy({ ...p, read: e.target.checked })} /></label>
    <button className="rowi" onClick={change}><i className="ai a0"><Icon n="lock" w="fill" /></i><span className="ft"><b>{pin ? "Change the PIN for locked chats" : "Set a PIN for locked chats"}</b><small>To lock a chat, press and hold it in your list, then tap More.</small></span><Icon n="right" s={18} /></button>{safe && <TwoStep />}<button className="rowi" onClick={() => setSave(true)}><i className="ai a4"><Icon n="get" w="fill" /></i><span className="ft"><b>Save my chats</b><small>As a file on this device, that you can read without Hearth.</small></span><Icon n="right" s={18} /></button>{save && <SaveChats onClose={() => setSave(false)} />}{set && <SetPin onClose={() => setSet(false)} then={() => toast("PIN saved")} />}
    <details className="moreinfo"><summary>Backups</summary><p>If the manager has turned them on, Hearth makes an encrypted copy of all chats every night, so nothing gets lost. Nobody can open these copies in Hearth, not even the manager. They are only there to bring back what is missing. A message or account that is deleted stays in older copies for about four weeks. Disappearing messages and things that can be seen once are never in them.</p></details>
    <details className="moreinfo credits"><summary>Where the sounds of the games come from</summary><p>All of them are recordings that are free for everybody to use (public domain, CC0). Thank you to the people who made them.</p><ul>{SOUNDS_BY.map(([what, by, where]) => <li key={what}><b>{what}</b><small>{by}{where ? `, ${where}` : ""}</small></li>)}</ul></details></>;
}
/** Who recorded the sounds of the games, and where they were shared. */
const SOUNDS_BY: [string, string, string][] = [["Pool balls", "Cymeon, ChloePieterse and Za-Games", "freesound.org 245397, 763602, 539854"], ["Cue and cushions", "craigsmith", "freesound.org 675330"], ["Pool pockets", "ChloePieterse and Yarmonics", "freesound.org 763601, 441857"], ["Bowling", "ZusIsKing, Yarmonics, CHallSmith and felix.blume", "freesound.org 766870, 441856, 870830, 684420"], ["Applause", "Wakerone", "freesound.org 417554"], ["Chess men", "simone_ds, Amatsuuu and mh2o", "freesound.org 366065, 629182, 351518"], ["Go stones", "billhails2", "freesound.org 588317"], ["Wooden discs", "RossBell", "freesound.org 389431"], ["Dice", "AnikadeBeer_231312 and Kenney", "freesound.org 707911, kenney.nl"], ["Cards, chips, coins, wood and blasts", "Kenney", "kenney.nl"], ["Water, fire, leaves, hammer, dragon, chimes and till", "Several people", "opengameart.org and freesound.org"], ["Marimba and harp", "Versilian Studios", "VSCO 2 Community Edition"]];

// ----------------------------------------------------------------- starred
export function Stars({ onPick }: { onPick: (m: Msg) => void }) {
  const [l, setL] = useState<Msg[] | null>(null), have = useStore((s) => s.stars), chats = useStore((s) => s.chats);
  useEffect(() => { guard(rpc<Msg[]>("list_stars")).then((x) => setL(x ?? [])); }, []);
  const show = l?.filter((m) => have[m.id] && chats[m.chat]);
  if (!show) return <p className="note">Loading…</p>; if (!show.length) return <p className="note">Press and hold a message and tap Star to keep it here.</p>;
  return <ul className="plain">{show.map((m) => <li key={m.id} className="srow"><button className="hit" onClick={() => onPick(m)}><b>{nameOf(m.sender)}{isSelf(chats[m.chat]) ? "" : chats[m.chat].kind === "group" ? ` in ${title(chats[m.chat])}` : m.sender === get().me ? ` to ${title(chats[m.chat])}` : ""}</b><small>{when(m.at)}</small><span>{preview(m)}</span></button><IconBtn n="star" w="fill" label="Remove star" onClick={() => star([m.id], false)} /></li>)}</ul>;
}
export { openChat, soundOf };
