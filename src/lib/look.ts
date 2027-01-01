// Themes, colours, wallpapers and bubbles. Everything here is drawn for Hearth.
import type { CSSProperties } from "react";
import { fileUrl } from "./files";

/** What someone chose for the whole app. A chat or a chat list can have its own colour, wallpaper and sounds on top. */
export type Prefs = { accent?: string; bubble?: string; size?: number; wall?: string; tone?: string; ring?: string; quiet?: boolean; lists?: List[]; pin?: { s: string; h: string } };
export type List = { id: string; name: string; chats: string[]; c?: string; t?: string; r?: string };
export type Look = { c?: string; w?: string; t?: string; r?: string };

export const HEARTH = "#ffd23f";
export const COLOURS: [string, string][] = [["Hearth", HEARTH], ["Coral", "#ff7b61"], ["Raspberry", "#cf2f68"], ["Orchid", "#c05fd0"], ["Violet", "#6f52e0"], ["Cobalt", "#2f66e8"], ["Sky", "#58b6ee"], ["Lagoon", "#12988b"], ["Fern", "#36833e"], ["Lime", "#b4d233"], ["Copper", "#b05a24"], ["Graphite", "#55556b"]];
/** One tap sets a colour, a wallpaper and a bubble that belong together. */
export const THEMES: { name: string; accent: string; wall: string; bubble: string }[] = [
  { name: "Hearth", accent: HEARTH, wall: "", bubble: "round" },
  { name: "Harbour", accent: "#12988b", wall: "theme/waves", bubble: "round" },
  { name: "Orchard", accent: "#36833e", wall: "theme/leaves", bubble: "soft" },
  { name: "Monsoon", accent: "#2f66e8", wall: "theme/rain", bubble: "tail" },
  { name: "Lanterns", accent: "#cf2f68", wall: "scene/lanterns", bubble: "round" },
  { name: "Dunes", accent: "#ff7b61", wall: "scene/dunes", bubble: "soft" },
  { name: "Peaks", accent: "#58b6ee", wall: "scene/peaks", bubble: "tail" },
  { name: "Midnight", accent: "#6f52e0", wall: "scene/night", bubble: "round" },
  { name: "Picnic", accent: "#b4d233", wall: "theme/confetti", bubble: "round" },
  { name: "Slate", accent: "#55556b", wall: "theme/", bubble: "soft" },
];
export const BUBBLES: [string, string][] = [["round", "Round"], ["soft", "Soft"], ["tail", "Pointed"], ["line", "Outline"]];
export const SIZES: [number, string][] = [[15, "Small"], [16, "Normal"], [18, "Large"], [20, "Extra large"]];
/** Grounds: the other person's own colour, the theme's colour, or a fixed one. */
export const GROUNDS: [string, string][] = [["", "Their colour"], ["theme", "Theme colour"], ["#dfe3ea", "Mist"], ["#f6dccb", "Peach"], ["#d9ead0", "Meadow"], ["#cfe4f7", "Ice"], ["#e3d9f7", "Lilac"], ["#f5e3b3", "Sand"]];

// ------------------------------------------------------------------ colour
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const isHex = (h?: string): h is string => !!h && /^#[0-9a-f]{6}$/i.test(h);
const lum = (h: string) => { const [r, g, b] = rgb(h).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
/** Dark or white writing, whichever reads better on this colour. */
export const inkOn = (h: string) => (contrast(h, "#1d1b33") >= contrast(h, "#ffffff") ? "#1d1b33" : "#ffffff");
/** Nearly black colours are made a little lighter, so that writing on them stays readable. */
export const usable = (h: string) => { let c = h; for (let i = 0; i < 12 && lum(c) < 0.05; i++) c = `#${rgb(c).map((v) => Math.round(v + (255 - v) * 0.08).toString(16).padStart(2, "0")).join("")}`; return c; };
export const accentVars = (c: string) => ({ "--accent": c, "--accent-ink": inkOn(c) }) as CSSProperties;

// ---------------------------------------------------------------- patterns
const svg = (w: number, h: number, body: string, extra = "") => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ${extra}>${body}</svg>`)}")`;
/** The same "random" layout every time. */
const dice = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Shapes spread over a tile that repeats without seams. */
function scatter(size: number, n: number, seed: number, gap: number, draw: (r: () => number, i: number) => string) {
  const r = dice(seed), at: [number, number][] = [];
  for (let k = 0; k < 4000 && at.length < n; k++) { const x = r() * size, y = r() * size; if (at.every(([a, b]) => { const dx = Math.min(Math.abs(a - x), size - Math.abs(a - x)), dy = Math.min(Math.abs(b - y), size - Math.abs(b - y)); return dx * dx + dy * dy > gap * gap; })) at.push([x, y]); }
  return at.map(([x, y], i) => { const s = draw(r, i); return [-size, 0, size].flatMap((a) => [-size, 0, size].map((b) => (x + a > -50 && x + a < size + 50 && y + b > -50 && y + b < size + 50 ? `<g transform="translate(${(x + a).toFixed(1)} ${(y + b).toFixed(1)})">${s}</g>` : ""))).join(""); }).join("");
}
const L = `fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round"`;
const PAT: Record<string, () => [string, number]> = {
  waves: () => [svg(120, 60, `<path ${L} stroke-width="2.6" d="M0 15q15-14 30 0t30 0 30 0 30 0M-30 45q15-14 30 0t30 0 30 0 30 0 30 0 30 0"/>`), 120],
  leaves: () => [svg(260, 260, scatter(260, 20, 11, 48, (r) => `<path ${L} stroke-width="2.6" transform="rotate(${Math.round(r() * 360)}) scale(${(0.8 + r() * 0.5).toFixed(2)})" d="M0-20C15-9 14 9 0 20-14 9-15-9 0-20zM0-8V28M0 2l6-5M0 9l-6-5"/>`)), 260],
  rain: () => [svg(160, 160, scatter(160, 30, 5, 24, (r) => `<path ${L} stroke-width="3" d="M0 0l-${(3 + r() * 3).toFixed(1)} ${(12 + r() * 12).toFixed(1)}"/>`)), 160],
  confetti: () => [svg(220, 220, scatter(220, 32, 21, 32, (r, i) => `<g transform="rotate(${Math.round(r() * 360)})">${[`<rect x="-6" y="-2.500" width="12" height="5" rx="2.500"/>`, `<circle r="4"/>`, `<path ${L} stroke-width="3" d="M-9 0q4.500-8 9 0t9 0"/>`, `<path d="M0-6l6 10H-6z"/>`][i % 4]}</g>`)), 220],
  stars: () => [svg(240, 240, scatter(240, 30, 8, 34, (r) => `<path transform="scale(${(0.4 + r() * 0.8).toFixed(2)})" d="M0-12C1.500-3 3-1.500 12 0 3 1.500 1.500 3 0 12-1.500 3-3 1.500-12 0-3-1.500-1.500-3 0-12z"/>`)), 240],
  pebbles: () => [svg(240, 240, scatter(240, 26, 17, 40, (r) => `<ellipse rx="${(11 + r() * 9).toFixed(1)}" ry="${(8 + r() * 6).toFixed(1)}" transform="rotate(${Math.round(r() * 180)})"/>`)), 240],
  weave: () => [svg(48, 48, `<path ${L} stroke-width="3" d="M4 12h16M28 12h16M12 4v16M12 28v16M4 36h16M36 4v16M36 28v16M28 36h16" opacity=".9"/>`), 48],
  // Things from home: a house, a cup, a key, a heart, a flame and a chat bubble.
  home: () => [svg(300, 300, scatter(300, 22, 29, 54, (r, i) => `<g transform="rotate(${Math.round(r() * 50 - 25)}) scale(1.05)" ${L} stroke-width="2.6">${["M-14 0L0-13 14 0M-10-2v14h20V-2M-3 12V4h6v8", "M-11-7h17v9a8 8 0 0 1-8 8h-1a8 8 0 0 1-8-8zM6-4h3a4 4 0 0 1 0 9H6M-6-15q3 2 0 5M1-15q3 2 0 5", "M-6 0m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0M1 0h15M11 0v6M16 0v5", "M0 11C-18-1-11-13-4-11-1-10 0-7 0-6 0-7 1-10 4-11 11-13 18-1 0 11z", "M0 14c-9 0-11-7-8-13 1 3 3 3 4 2-2-7 1-13 5-16-1 6 9 9 9 17C10 10 6 14 0 14z", "M-13-10h26v17H-2l-7 7V7h-4zM-6-2h12"].map((d) => `<path d="${d}"/>`)[i % 6]}</g>`)), 300],
};
export const PATTERNS: [string, string][] = [["", "Plain"], ["home", "Home"], ["waves", "Waves"], ["leaves", "Leaves"], ["rain", "Rain"], ["confetti", "Confetti"], ["stars", "Sparkle"], ["pebbles", "Pebbles"], ["weave", "Weave"]];

// ------------------------------------------------------------------ scenes
// Bright and dark versions of the same place.
const full = (b: string) => svg(900, 1600, b, `preserveAspectRatio="xMidYMax slice"`);
const sky = (a: string, b: string, c: string) => `<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${a}"/><stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><rect width="900" height="1600" fill="url(#g)"/>`;
const dots = (n: number, seed: number, col: string, top = 1000) => { const r = dice(seed); return Array.from({ length: n }, () => `<circle cx="${Math.round(r() * 900)}" cy="${Math.round(r() * top)}" r="${(1 + r() * 2.2).toFixed(1)}" fill="${col}" opacity="${(0.3 + r() * 0.6).toFixed(2)}"/>`).join(""); };
const dunes = (c: string[]) => `<path fill="${c[0]}" d="M0 1120C200 1040 330 1180 520 1110S800 1010 900 1060V1600H0z"/><path fill="${c[1]}" d="M0 1270C180 1180 360 1330 560 1250S820 1190 900 1230V1600H0z"/><path fill="${c[2]}" d="M0 1400C240 1310 380 1470 600 1400S820 1360 900 1390V1600H0z"/>`;
const peaks = (c: string[]) => `<path fill="${c[0]}" d="M0 1180L170 960 290 1090 470 820 640 1060 760 930 900 1110V1600H0z"/><path fill="${c[3]}" d="M470 820l-62 93 40 22 30-28 34 34 34-24zM170 960l-46 60 40 14 26-20 24 16z"/><path fill="${c[1]}" d="M0 1310L210 1130 400 1290 590 1120 900 1330V1600H0z"/><path fill="${c[2]}" d="M0 1460L260 1330 520 1450 740 1340 900 1420V1600H0z"/>`;
const night = (c: string[]) => { const r = dice(4); let x = 0, s = ""; while (x < 900) { const w = 60 + Math.round(r() * 70), h = 190 + Math.round(r() * 300), y = 1600 - h; s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c[Math.floor(r() * 2)]}"/>`; for (let a = x + 13; a < x + w - 20; a += 24) for (let b = y + 20; b < 1580; b += 36) if (r() > 0.55) s += `<rect x="${a}" y="${b}" width="10" height="15" rx="2" fill="${c[2]}" opacity="${(0.5 + r() * 0.5).toFixed(2)}"/>`; x += w; } return s; };
const lanterns = (c: string[]) => { const r = dice(31), s = Array.from({ length: 15 }, (_, i) => { const k = (0.55 + r() * 0.85).toFixed(2); return `<g transform="translate(${Math.round((((i * 0.618) % 1) * 0.9 + 0.05) * 900)} ${Math.round(60 + (i / 15) * 1450)}) scale(${k})"><rect x="-26" y="-40" width="52" height="72" rx="20" fill="${c[i % 3]}"/><rect x="-16" y="-50" width="32" height="10" rx="4" fill="${c[3]}"/><ellipse cy="12" rx="13" ry="17" fill="${c[4]}" opacity=".85"/></g>`; }); return s.join(""); };
const SCENE: Record<string, (dark: boolean) => string> = {
  dunes: (d) => full(d ? sky("#1c1530", "#4a2748", "#8a4140") + dots(50, 3, "#fff", 800) + `<circle cx="660" cy="330" r="66" fill="#f4dcc0"/>` + dunes(["#6b3340", "#4d2536", "#34192b"]) : sky("#ffe3c2", "#ffd0ac", "#ffb596") + `<circle cx="650" cy="640" r="105" fill="#fff3da"/>` + dunes(["#f5a885", "#ea8f70", "#d9775e"])),
  peaks: (d) => full(d ? sky("#0c1428", "#182747", "#2c4266") + dots(70, 9, "#fff", 820) + peaks(["#33496f", "#22345a", "#152443", "#7288ad"]) : sky("#d5ecfb", "#e6f4fc", "#f7fbfd") + `<circle cx="210" cy="420" r="70" fill="#fff"/>` + peaks(["#a9c9e2", "#83aecf", "#5f90b6", "#ffffff"])),
  night: (d) => full(d ? sky("#0e0b24", "#1d1642", "#3b2564") + dots(90, 6, "#fff") + `<circle cx="690" cy="300" r="60" fill="#efe6ff"/><circle cx="664" cy="284" r="56" fill="#171138"/>` + night(["#150f30", "#1d1540", "#ffd23f"]) : sky("#d9d0fa", "#e8dcfb", "#fbdde8") + `<circle cx="680" cy="330" r="62" fill="#fff"/>` + night(["#a897e0", "#b9aaea", "#fff3c4"])),
  lanterns: (d) => full(d ? sky("#170f28", "#2b1638", "#46193f") + dots(60, 12, "#fff", 1500) + lanterns(["#c2375f", "#d9663f", "#b8862a", "#5d1f38", "#ffe08a"]) : sky("#fde6ee", "#fdeee6", "#fff6e2") + lanterns(["#f08fab", "#f7ab86", "#f4cc6c", "#d2738c", "#fff8de"])),
};
export const SCENES: [string, string][] = [["dunes", "Dunes"], ["peaks", "Peaks"], ["night", "City night"], ["lanterns", "Lanterns"]];

// --------------------------------------------------------------- wallpaper
const made = new Map<string, string>();
const once = (k: string, f: () => string) => { let v = made.get(k); if (!v) made.set(k, (v = f())); return v; };
const local = () => { try { return localStorage.getItem("wall") || ""; } catch { return ""; } };
/** The picture someone chose on this device before wallpapers moved to the account. */
export const oldWall = { get: local, drop: () => { try { localStorage.removeItem("wall"); } catch { /* private mode */ } } };

/**
 * A wallpaper is written as "ground/pattern", "scene/name" or "own/file".
 * Gives the class and the style that show it behind a chat.
 */
export function paper(w: string | undefined, dark: boolean): { cls: string; style: CSSProperties } {
  if (w === undefined) { const o = local(); return o ? { cls: "walled pic", style: { "--wall": `url(${o})` } as CSSProperties } : { cls: "", style: {} }; }
  const i = w.indexOf("/"), a = i < 0 ? w : w.slice(0, i), b = i < 0 ? "" : w.slice(i + 1);
  if (a === "own" && /^[\w-]{20,64}$/.test(b)) return { cls: "walled pic", style: { "--wall": `url(${fileUrl({ id: b })})` } as CSSProperties };
  if (a === "scene" && SCENE[b]) return { cls: "walled scene", style: { "--wall": once(`${b}${dark}`, () => SCENE[b](dark)) } as CSSProperties };
  const s: Record<string, string> = {};
  if (a === "theme") Object.assign(s, { "--ground": "var(--sun)", "--gl": "26%", "--gd": "13%" }); else if (isHex(a)) Object.assign(s, { "--ground": a, "--gl": "100%", "--gd": "13%" });
  if (b && PAT[b]) { const [u, n] = PAT[b](); s["--pat"] = once(b, () => u); s["--ps"] = `${n}px`; }
  return { cls: `${s["--ground"] ? "grounded" : ""} ${s["--pat"] ? "patterned" : ""}`, style: s as CSSProperties };
}

// ------------------------------------------------------------ whole app
const keep = { get: (): Prefs => { try { return JSON.parse(localStorage.getItem("look") || "{}"); } catch { return {}; } }, set: (p: Prefs) => { try { localStorage.setItem("look", JSON.stringify({ accent: p.accent, bubble: p.bubble, size: p.size })); } catch { /* private mode */ } } };
const darkSystem = matchMedia("(prefers-color-scheme: dark)");
export const mode = { get: () => { try { return localStorage.getItem("theme") || "auto"; } catch { return "auto"; } }, set: (t: string) => { try { localStorage.setItem("theme", t); } catch { /* private mode */ } paint(); }, dark: () => { const t = mode.get(); return t === "dark" || (t === "auto" && darkSystem.matches); } };
let now: Prefs = keep.get();
/** Puts the chosen look on the page. Without an argument it repeats the last one. */
export function paint(p: Prefs = now) {
  now = p; keep.set(p);
  const d = document.documentElement, dark = mode.dark(), c = isHex(p.accent) && p.accent !== HEARTH ? p.accent : "";
  d.dataset.theme = dark ? "dark" : "light"; d.dataset.bubble = p.bubble || "round";
  if (c) { d.dataset.accent = ""; d.style.setProperty("--accent", c); d.style.setProperty("--accent-ink", inkOn(c)); } else { delete d.dataset.accent; d.style.removeProperty("--accent"); d.style.removeProperty("--accent-ink"); }
  const n = SIZES.some(([x]) => x === p.size) ? p.size! : 16; d.style.fontSize = n === 16 ? "" : `${n}px`;
  // The phone colours its own bars from these. Chrome reads the bar at the bottom from the manifest and the page.
  const bar = !dark ? "#ffffff" : c ? `#${rgb(c).map((v, i) => Math.round(v * 0.05 + [21, 20, 31][i] * 0.95).toString(16).padStart(2, "0")).join("")}` : "#15141f";
  document.querySelector("meta[name=theme-color]")?.setAttribute("content", bar);
  document.querySelector("meta[name=color-scheme]")?.setAttribute("content", dark ? "dark" : "light");
  const man = `/manifest${dark ? "-dark" : ""}.webmanifest`, link = document.querySelector("link[rel=manifest]"); if (link?.getAttribute("href") !== man) link?.setAttribute("href", man);
}
darkSystem.addEventListener("change", () => paint());
