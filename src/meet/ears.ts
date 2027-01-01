// Cuts my own voice into short pieces for captions, at the pauses, and hands them over as small sound files.
export type Ears = { stop: () => void };
const RATE = 16_000, MAX = 7.5, MIN = 0.45, QUIET = 0.55;

export async function listen(track: MediaStreamTrack, on: () => boolean, give: (wav: Blob) => void): Promise<Ears> {
  const x = new AudioContext(); await x.audioWorklet.addModule("/ears.js");
  const src = x.createMediaStreamSource(new MediaStream([track])), low = x.createBiquadFilter(), node = new AudioWorkletNode(x, "ears", { numberOfOutputs: 1 });
  low.type = "lowpass"; low.frequency.value = 7200; src.connect(low).connect(node).connect(x.destination); // it puts out silence, but has to be connected to run
  const step = x.sampleRate / RATE; let out: number[] = [], pre: number[] = [], pos = 0, speech = 0, still = 0, talking = false, floor = 0.004;
  const flush = () => { const d = out; out = []; talking = false; still = 0; const secs = speech; speech = 0; if (secs >= MIN * 0.5 && d.length > RATE * MIN) give(wav(d)); };
  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (!on()) { if (talking) flush(); pre = []; return; }
    const a = e.data, got: number[] = []; let sum = 0; for (; pos < a.length; pos += step) got.push(a[Math.floor(pos)]); pos -= a.length; for (const v of got) sum += v * v;
    const loud = Math.sqrt(sum / (got.length || 1)), secs = got.length / RATE, voice = loud > Math.max(0.009, floor * 3); if (!voice) floor = floor * 0.95 + loud * 0.05;
    if (voice) { if (!talking) { talking = true; out = pre; pre = []; } still = 0; speech += secs; } else still += secs;
    if (talking) { out.push(...got); if (still > QUIET || out.length > RATE * MAX) flush(); } else { pre.push(...got); if (pre.length > RATE * 0.3) pre = pre.slice(-RATE * 0.3); }
  };
  if (x.state !== "running") await x.resume().catch(() => {});
  return { stop: () => { node.port.onmessage = null; src.disconnect(); x.close().catch(() => {}); } };
}
function wav(s: number[]): Blob {
  const b = new DataView(new ArrayBuffer(44 + s.length * 2)), put = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  put(0, "RIFF"); b.setUint32(4, 36 + s.length * 2, true); put(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, RATE, true); b.setUint32(28, RATE * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); put(36, "data"); b.setUint32(40, s.length * 2, true);
  s.forEach((v, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true)); return new Blob([b.buffer as ArrayBuffer], { type: "audio/wav" });
}
