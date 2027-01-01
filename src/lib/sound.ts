// Ringtones and message sounds, played from notes. Nothing is downloaded, so they also work offline.
type Voice = "bell" | "wood" | "soft" | "buzz" | "glass" | "drop";
type Note = [hz: number, at: number, len: number, vol?: number];
type Tune = { name: string; v: Voice; n: Note[]; every?: number };
const N = (s: string) => { const m = /^([A-G]#?)(\d)$/.exec(s)!; return 440 * 2 ** ((["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].indexOf(m[1]) - 9) / 12 + +m[2] - 4); };
const run = (notes: string, step: number, len: number): Note[] => notes.split(" ").flatMap((x, i) => (x === "-" ? [] : x.split("+").map((y): Note => [N(y), i * step, len])));

export const TONES: Record<string, Tune> = {
  pebble: { name: "Pebble", v: "wood", n: run("E5 A5", 0.09, 0.22) },
  ember: { name: "Ember", v: "soft", n: run("A4 C#5 E5", 0.08, 0.4) },
  droplet: { name: "Droplet", v: "drop", n: [[620, 0, 0.16], [930, 0.11, 0.2]] },
  sparrow: { name: "Sparrow", v: "glass", n: run("E6 G6 E6", 0.07, 0.12) },
  doorbell: { name: "Doorbell", v: "bell", n: run("E5 C5", 0.24, 0.9) },
  teaspoon: { name: "Teaspoon", v: "glass", n: run("B6 - B6", 0.07, 0.5) },
  knock: { name: "Knock", v: "wood", n: run("C4 C4 - C4", 0.1, 0.12) },
  lullaby: { name: "Lullaby", v: "bell", n: run("G5 E5 C6", 0.14, 0.7) },
};
export const RINGS: Record<string, Tune> = {
  hearth: { name: "Hearth", v: "bell", every: 2.6, n: [0, 0.9].flatMap((d): Note[] => [[659, d, 0.5], [880, d + 0.18, 0.5], [1319, d + 0.36, 0.7, 0.7]]) },
  courtyard: { name: "Courtyard", v: "wood", every: 3, n: run("D5 A5 F5 A5 D5 A5 G5 A5 C5 G5 E5 G5", 0.17, 0.4) },
  ferry: { name: "Ferry", v: "soft", every: 3.6, n: run("G4+D5 - - A4+E5 - - C5+G5", 0.26, 1) },
  kite: { name: "Kite", v: "glass", every: 3, n: run("E5 G5 B5 E6 B5 G5 E5 - E5 G5 B5 E6", 0.14, 0.4) },
  market: { name: "Market day", v: "wood", every: 2.8, n: run("C5+E5 - C5+E5 G5 - G5 A5 G5 E5+C5 - D5 E5", 0.15, 0.3) },
  moonrise: { name: "Moonrise", v: "bell", every: 4, n: run("A4 E5 B5 C#6 - B5 E5", 0.34, 1.4) },
  telephone: { name: "Old telephone", v: "buzz", every: 3, n: [0, 0.55].flatMap((d) => Array.from({ length: 9 }, (_, i): Note => [i % 2 ? 1180 : 940, d + i * 0.045, 0.05])) },
  signal: { name: "Signal", v: "drop", every: 2.2, n: run("A5 A5 - E6 - - A5 A5 - E6", 0.13, 0.2) },
};
export const TONE = "pebble", RING = "hearth", NONE = "none";

const SHAPE: Record<Voice, [OscillatorType, [mult: number, vol: number][], attack: number]> = {
  bell: ["sine", [[1, 1], [2, 0.35], [3.01, 0.12]], 0.008], wood: ["triangle", [[1, 1], [4, 0.16]], 0.003], soft: ["sine", [[1, 1], [2, 0.2], [0.5, 0.25]], 0.04],
  buzz: ["square", [[1, 0.35]], 0.004], glass: ["sine", [[1, 1], [2.76, 0.18]], 0.004], drop: ["sine", [[1, 1]], 0.006],
};
function play(x: AudioContext, t: Tune, vol: number, out: AudioNode) {
  const [type, parts, attack] = SHAPE[t.v], t0 = x.currentTime + 0.04;
  for (const [hz, at, len, v = 1] of t.n) for (const [m, pv] of parts) {
    const o = x.createOscillator(), g = x.createGain(), a = t0 + at; o.type = type; o.frequency.setValueAtTime(hz * m * (t.v === "drop" ? 0.7 : 1), a); if (t.v === "drop") o.frequency.exponentialRampToValueAtTime(hz * m * 1.35, a + len * 0.7);
    g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(vol * v * pv, a + attack); g.gain.exponentialRampToValueAtTime(0.0006, a + len / (m > 1.5 ? 1.8 : 1)); o.connect(g).connect(out); o.start(a); o.stop(a + len + 0.02);
  }
}
let ctx: AudioContext | null = null, lastAt = 0, demo: GainNode | null = null, demoT = 0;
const audio = () => { try { ctx ??= new AudioContext(); if (ctx.state !== "running") ctx.resume().catch(() => {}); return ctx; } catch { return null; } };
// Browsers only allow sound after the first touch.
for (const e of ["pointerup", "keydown"]) addEventListener(e, function f() { audio(); removeEventListener(e, f); }, { once: true });

/** The sound of a new message. Several at once make one sound. */
export function ding(key = TONE, quiet = false) {
  if (key === NONE || Date.now() - lastAt < 700) return; lastAt = Date.now();
  const x = audio(); if (!x || x.state !== "running") return;
  play(x, TONES[key] ?? TONES[TONE], quiet ? 0.07 : 0.22, x.destination);
}
/** Plays a sound in the settings. The one before it stops. */
export function sample(kind: "tone" | "ring", key: string) {
  hushSample(); if (key === NONE) return; const x = audio(); if (!x) return;
  const g = (demo = x.createGain()); g.connect(x.destination); const t = kind === "tone" ? TONES[key] : RINGS[key]; if (!t) return;
  const go = () => demo === g && play(x, t, 0.24, g); if (x.state === "running") go(); else x.resume().then(go).catch(() => {});
  demoT = window.setTimeout(hushSample, 5000);
}
export const hushSample = () => { clearTimeout(demoT); if (demo && ctx) { demo.gain.setTargetAtTime(0, ctx.currentTime, 0.03); const d = demo; setTimeout(() => d.disconnect(), 200); } demo = null; };

/** Rings until the returned function is called. "out" is the calm tone that says it's ringing at the other end. */
export function tone(kind: "in" | "out", key = RING): () => void {
  let x: AudioContext; try { x = new AudioContext(); } catch { return () => {}; }
  const t: Tune = kind === "out" ? { name: "", v: "soft", every: 4, n: [[425, 0, 1.1, 0.3]] } : RINGS[key] ?? RINGS[RING], mute = kind === "in" && key === NONE;
  const go = () => { x.resume().catch(() => {}); if (!mute) play(x, t, kind === "in" ? 0.28 : 0.24, x.destination); if (kind === "in") navigator.vibrate?.([400, 200, 400]); };
  go(); const i = window.setInterval(go, t.every! * 1000);
  return () => { clearInterval(i); navigator.vibrate?.(0); x.close().catch(() => {}); };
}

/** Two soft beeps every few seconds: somebody else is calling while you are on the phone. */
export function knockTone(): () => void {
  let x: AudioContext; try { x = new AudioContext(); } catch { return () => {}; }
  const go = () => { x.resume().catch(() => {}); play(x, { name: "", v: "soft", n: [[425, 0, 0.18, 0.6], [425, 0.34, 0.18, 0.6]] }, 0.14, x.destination); navigator.vibrate?.(150); };
  go(); const i = window.setInterval(go, 4000); return () => { clearInterval(i); x.close().catch(() => {}); };
}
