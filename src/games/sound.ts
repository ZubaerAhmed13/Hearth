// The sounds of the games: real recordings of a pool table, a bowling alley, chess men, go stones, cards, chips and dice, in one small file.
import { CLIPS, MARK } from "./clips";
import file from "./art/sounds.mp3?url";
export const quiet = { get: () => { try { return localStorage.getItem("games:quiet") === "1"; } catch { return false; } }, set: (q: boolean) => { try { localStorage.setItem("games:quiet", q ? "1" : ""); } catch { /* private mode */ } if (q && ctx) void ctx.suspend(); else void ctx?.resume(); } };
type Clip = keyof typeof CLIPS;
/** One part of a sound: what (one of several, never the same twice in a row), how loud, after how long, and how fast. */
type Part = [Clip | Clip[], number?, number?, number?];
const DISC: Clip[] = ["disc1", "disc2", "disc4"], CARD: Clip[] = ["card1", "card2", "card3", "card4"], LAY: Clip[] = ["place1", "place2", "place3"];
const S = {
  // boards
  chess: [["chess", 1], ["soft1", 0.18]], chesstake: [["take", 1], ["chess", 0.7, 0.1]], check: [["check", 0.55, 0.12]], castle: [["chess", 1], ["chess", 0.9, 0.16, 0.94]], disc: [[DISC, 0.9], ["soft1", 0.15]], disctake: [["hit", 0.9], [DISC, 0.8, 0.13]], off: [["disc3", 0.9]], stone: [["go", 1]], stonetake: [["go", 0.9], ["chess2", 0.6, 0.11], ["chess2", 0.5, 0.19, 1.1]], no: [["soft1", 0.7], ["soft1", 0.6, 0.12, 0.9]],
  drop: [["lay1", 0.5], ["disc2", 1, 0.2], ["chip2", 0.35, 0.3]], step: [[DISC, 0.45]], dice: [[["shake", "shake2"], 0.5], [["throw1", "throw2", "throw3"], 1, 0.5]], die: [[["die1", "die2", "throw1"], 1]], tile: [["go", 0.8, 0, 0.72], ["plank3", 0.28]], home: [["home", 0.5, 0.05]], knock: [["plank1", 0.5], ["plank2", 0.45, 0.16]],
  // cards and chips
  card: [[LAY, 0.8]], deal: [[CARD, 0.75]], shuffle: [["shuffle", 0.8]], fan: [["fan", 0.6]], chips: [[["stack1", "stack3"], 0.8], ["stack2", 0.6, 0.08]], pot: [["rake", 0.9], ["stack2", 0.7, 0.28], ["chip1", 0.5, 0.5]], tap: [["soft1", 0.9], ["soft1", 0.8, 0.13]], coins: [["coins", 0.9]], coin: [["coin", 0.8]], till: [["cash", 0.6]], build: [["ham1", 0.8], ["ham2", 0.7, 0.19], ["ham1", 0.85, 0.37, 1.05]],
  fire: [[LAY, 0.8], ["fire", 0.55, 0.04]], water: [[LAY, 0.8], ["drop", 0.6, 0.04]], leaf: [[LAY, 0.8], ["leaf", 0.4, 0.04]], rock: [[LAY, 0.7], ["rock", 0.7, 0.05]], whoosh: [[LAY, 0.7], ["whoosh", 0.5]], spark: [[LAY, 0.7], ["fire", 0.7], ["chime", 0.4, 0.15, 1.2]], roar: [["roar", 1]], growl: [["growl", 0.7]], lull: [["growl", 0.5], ["chime", 0.6, 0.35, 0.8], ["chime", 0.45, 0.85, 0.67]], gold: [[LAY, 0.7], ["coin", 0.6, 0.06]],
  // sea
  splash: [["gun", 0.5], ["splash1", 0.75, 0.42]], hit: [["gun", 0.5], ["boom", 0.9, 0.42], ["metal", 0.5, 0.44]], sunk: [["gun", 0.5], ["boom2", 1, 0.42], ["metal", 0.6, 0.46, 0.8], ["bubbles", 0.6, 1.2]],
  // tables
  cue: [[["cue1", "cue2", "cue3"], 1]], clack: [[["click1", "click2", "click3", "click4", "click5"], 1]], cush: [[["cush1", "cush2", "cush3"], 0.8]], pocket: [[["pot1", "pot2", "pot3"], 0.9]], flick: [["disc3", 0.8, 0, 1.15]], wood: [[DISC, 1]], frame: [[["plank1", "plank2", "plank3"], 0.7, 0, 1.15]], net: [["disc3", 0.8], ["soft2", 0.35]],
  strike: [["strike", 1]], pins: [["pins", 0.9]], pin: [[["plank1", "plank3"], 0.55, 0, 1.45]], gutter: [["plank2", 0.8, 0, 0.7], ["soft2", 0.7]], sweep: [["sweep", 0.4]], claps: [["claps", 0.55]],
  // the end
  win: [["win", 0.8]], lose: [["lose", 0.7]], even: [["draw", 0.7]], turn: [["check", 0.5], ["check", 0.5, 0.16, 1.335]],
} satisfies Record<string, Part[]>;
export type Sfx = keyof typeof S;
let asked: { k: Sfx; t: number } | null = null, ctx: AudioContext | null = null, out: AudioNode | null = null, buf: AudioBuffer | null = null, shift = 0, loading = false; const before = new Map<string, number>(), when = new Map<string, number>();
function audio(): AudioContext | null { if (ctx) return ctx; try { ctx = new AudioContext({ latencyHint: "interactive" }); } catch { return null; } const c = ctx.createDynamicsCompressor(); c.threshold.value = -10; c.ratio.value = 5; c.attack.value = 0.002; c.release.value = 0.12; const g = ctx.createGain(); g.gain.value = 0.85; g.connect(c).connect(ctx.destination); out = g; return ctx; }
/** Gets the recordings ready, so that the first sound is not late. */
export function prime() {
  if (quiet.get()) return; const x = audio(); if (!x || buf || loading) return; loading = true;
  fetch(file).then((r) => r.arrayBuffer()).then((a) => x.decodeAudioData(a)).then((b) => { const d = b.getChannelData(0), n = Math.round(b.sampleRate * 0.3); let i = 0; while (i < n && Math.abs(d[i]) < 0.35) i++; /* some browsers add a little silence in front: a mark at the start shows how much */ shift = i < n ? i / b.sampleRate - MARK : 0; buf = b; if (asked && Date.now() - asked.t < 1500) sfx(asked.k); asked = null; }).catch(() => {}).finally(() => (loading = false));
}
const wake = () => { if (ctx && ctx.state !== "running" && !quiet.get()) ctx.resume().catch(() => {}); }; if (typeof window !== "undefined") for (const e of ["pointerdown", "pointerup", "keydown"]) addEventListener(e, wake, { passive: true });
/** Plays a sound. `pan` is where it comes from: -1 left, 1 right. */
export function sfx(k: Sfx, vol = 1, pan = 0, late = 0) {
  if (quiet.get()) return; const x = audio(); if (!x) return; if (!buf) { asked = { k, t: Date.now() }; return prime(); } if (x.state !== "running") { wake(); if (!navigator.userActivation?.hasBeenActive) return; }
  const now = x.currentTime; if (vol < 1 && now - (when.get(k) ?? -1) < 0.018) return; when.set(k, now);
  for (const [what, v = 1, at = 0, rate = 1] of S[k] as Part[]) { let c: Clip; if (typeof what === "string") c = what; else { const key = what.join(), l = before.get(key) ?? -1; let i = Math.floor(Math.random() * (what.length - (l < 0 ? 0 : 1))); if (l >= 0 && i >= l) i++; before.set(key, i); c = what[i]; }
    const [start, len] = CLIPS[c], s = x.createBufferSource(), g = x.createGain(), r = rate * (1 + (Math.random() - 0.5) * (len < 0.4 ? 0.09 : 0.02)); s.buffer = buf; s.playbackRate.value = r; g.gain.value = v * vol * (0.92 + Math.random() * 0.16); s.connect(g); if (pan && x.createStereoPanner) { const p = x.createStereoPanner(); p.pan.value = Math.max(-0.7, Math.min(0.7, pan)); g.connect(p).connect(out!); } else g.connect(out!); s.start(now + at + late, Math.max(0, start + shift), len + 0.02); s.onended = () => g.disconnect(); }
}
/** The ball rolls down the lane for so many seconds, and gets a little quieter on its way. Returns how to stop it. */
export function rolling(len: number, fast: number): () => void {
  if (quiet.get()) return () => {}; const x = audio(); if (!x || !buf) { prime(); return () => {}; } const [a, n] = CLIPS.roll, s = x.createBufferSource(), g = x.createGain(), t = x.currentTime; s.buffer = buf; s.loop = true; s.loopStart = a + shift + 0.01; s.loopEnd = a + shift + n - 0.02; s.playbackRate.value = 0.8 + fast * 0.45; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.95, t + 0.09); g.gain.linearRampToValueAtTime(0.5, t + Math.max(0.2, len)); g.gain.setTargetAtTime(0, t + Math.max(0.2, len), 0.09); s.connect(g).connect(out!); s.start(t, s.loopStart); s.stop(t + len + 0.7); s.onended = () => g.disconnect(); return () => { g.gain.cancelScheduledValues(x.currentTime); g.gain.setTargetAtTime(0, x.currentTime, 0.05); };
}
