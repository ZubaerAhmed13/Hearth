// Cleans up the microphone the way the big calling apps do, in the same order:
// the browser removes the echo and evens out the loudness, then a small neural network
// (RNNoise, running on this device) takes out fans, traffic and keyboards and keeps the voice.
import { RnnoiseWorkletNode, loadRnnoise } from "@sapphi-red/web-noise-suppressor";
import worklet from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url";
import wasm from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url";
import simd from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url";

export const noiseOff = { get: () => { try { return localStorage.getItem("noise") === "off"; } catch { return false; } }, set: (off: boolean) => { try { localStorage.setItem("noise", off ? "off" : "on"); } catch { /* private mode */ } } };
const can = () => typeof AudioWorkletNode !== "undefined" && typeof WebAssembly !== "undefined";
/** Two noise filters in a row make a voice sound like it is under water, so the browser's own one is only used when ours is not. */
export const AUDIO = (): MediaTrackConstraints => ({ echoCancellation: true, autoGainControl: true, noiseSuppression: noiseOff.get() || !can(), channelCount: 1, sampleRate: 48_000 });

export type Clean = { track: MediaStreamTrack; stop: () => void };
/** Gives back a cleaned copy of the microphone, or null when this device can't do it. `lost` is called if it stops working later. */
export async function clean(mic: MediaStreamTrack, lost: () => void): Promise<Clean | null> {
  if (noiseOff.get() || !can()) return null;
  let x: AudioContext | null = null;
  try {
    x = new AudioContext({ sampleRate: 48_000, latencyHint: "interactive" });
    const [bin] = await Promise.all([loadRnnoise({ url: wasm, simdUrl: simd }), x.audioWorklet.addModule(worklet)]);
    if (x.state !== "running") await Promise.race([x.resume(), new Promise((r) => setTimeout(r, 1500))]);
    if (x.state !== "running" || mic.readyState === "ended") throw new Error(`audio ${x.state}`);
    const src = x.createMediaStreamSource(new MediaStream([mic])), low = x.createBiquadFilter(), net = new RnnoiseWorkletNode(x, { maxChannels: 1, wasmBinary: bin }), out = x.createMediaStreamDestination();
    low.type = "highpass"; low.frequency.value = 80; // rumble and knocks, below any voice
    const even = x.createDynamicsCompressor(), up = x.createGain(); // lifts the voice again and only holds back shouting
    up.gain.value = 1.2; even.threshold.value = -6; even.knee.value = 0; even.ratio.value = 20; even.attack.value = 0.003; even.release.value = 0.12;
    out.channelCount = 1; src.connect(low).connect(net).connect(up).connect(even).connect(out);
    const ctx = x; let over = false;
    const stop = () => { if (over) return; over = true; net.destroy(); ctx.close().catch(() => {}); };
    ctx.onstatechange = () => { if (!over && ctx.state !== "running") ctx.resume().catch(() => {}); setTimeout(() => { if (!over && ctx.state !== "running") { stop(); lost(); } }, 1500); };
    return { track: out.stream.getAudioTracks()[0], stop };
  } catch (e) { console.info("noise filter not used:", String(e)); x?.close().catch(() => {}); return null; }
}
/** Our filter is not running, so the browser's own one takes over. */
export const plain = (mic: MediaStreamTrack) => mic.applyConstraints({ ...AUDIO(), noiseSuppression: true }).catch(() => {});

// ------------------------------------------------------------- ringing
/** A soft two-note bell for incoming calls, and the calm "it's ringing there" tone for the caller. */
export function tone(kind: "in" | "out"): () => void {
  let x: AudioContext; try { x = new AudioContext(); } catch { return () => {}; }
  const hit = (f: number, at: number, len: number, vol: number, type: OscillatorType = "sine") => { const o = x.createOscillator(), g = x.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0008, at + len); o.connect(g).connect(x.destination); o.start(at); o.stop(at + len); };
  const go = () => {
    x.resume().catch(() => {}); const t = x.currentTime + 0.05;
    if (kind === "in") { for (const d of [0, 0.9]) { hit(659, t + d, 0.5, 0.28, "triangle"); hit(880, t + d + 0.18, 0.5, 0.28, "triangle"); hit(1319, t + d + 0.36, 0.7, 0.2, "triangle"); } navigator.vibrate?.([400, 200, 400]); }
    else { hit(425, t, 1.1, 0.07); }
  };
  go(); const i = window.setInterval(go, kind === "in" ? 2600 : 4000);
  return () => { clearInterval(i); navigator.vibrate?.(0); x.close().catch(() => {}); };
}
