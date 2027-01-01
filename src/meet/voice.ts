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
