// Hands over the microphone in pieces of about 40 ms. See src/meet/ears.ts.
registerProcessor("ears", class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(2048); this.n = 0; }
  process(i) { const c = i[0][0]; if (c) for (const v of c) { this.b[this.n++] = v; if (this.n === 2048) { this.port.postMessage(this.b.slice()); this.n = 0; } } return true; }
});
