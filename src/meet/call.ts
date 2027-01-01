import { AUDIO, type Clean, clean, noiseOff, plain } from "./voice";
// One meeting, seen from this browser. Sound and video go up on one connection and come
// down on another, so changing one never disturbs the other.
export type Kind = "a" | "v" | "s";
export type Person = { id: string; name: string; member: boolean; avatar: string | null; audio: boolean; video: boolean; screen: boolean; hand: boolean; talk: boolean; has: Kind[] };
export type Line = { id: string; name: string; text: string; at: number };
export type View = {
  step: "joining" | "waiting" | "in" | "ended"; why: string; title: string; host: boolean; me: string; mod: boolean; open: boolean; online: boolean; stuck: boolean;
  people: Person[]; knock: { id: string; name: string }[]; chat: Line[]; media: Record<string, MediaStream>;
  mic: boolean; cam: boolean; sharing: boolean; hand: boolean; since: number; noise: boolean; camStream: MediaStream | null; screenStream: MediaStream | null;
};

/** Video gets smaller as more people join, so 15 people still work on a phone. Same steps as worker/room.ts. */
const camera = (n: number) => (n <= 2 ? [1200, 1] : n <= 4 ? [700, 1.5] : n <= 6 ? [400, 2] : n <= 9 ? [250, 3] : [150, 4]);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const limit = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, bad) => setTimeout(() => bad(new Error("timeout")), ms))]);
const gathered = (pc: RTCPeerConnection) => (pc.iceGatheringState === "complete" ? Promise.resolve() : Promise.race([new Promise<void>((r) => pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && r())), wait(1000)]));
const ICE: RTCConfiguration = { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }], bundlePolicy: "max-bundle" };

export class Call {
  view: View; private subs = new Set<() => void>();
  private ws: WebSocket | null = null; private n = 0; private asks = new Map<number, { ok: (v: any) => void; bad: (e: Error) => void }>();
  private up: RTCPeerConnection | null = null; private down: RTCPeerConnection | null = null;
  private send: Partial<Record<Kind, RTCRtpTransceiver>> = {};
  private have = new Map<string, string>(); // "person:kind" to its place on the connection
  private hidden = new Set<string>(); private failed = new Map<string, number>();
  private gen = 0; private over = false; private retry = 0; private timers: number[] = [];
  /** What the microphone gives, and what is sent: the same voice without the noise. */
  private raw: MediaStreamTrack | null; private filter: Clean | null = null; private audio: MediaStreamTrack | null; private video: MediaStreamTrack | null; private screen: MediaStreamTrack | null = null;
  private ear: AudioContext | null = null; private upQ: Promise<unknown> = Promise.resolve(); private downQ: Promise<unknown> = Promise.resolve();

  constructor(private id: string, private name: string, private token: () => Promise<string | null>, stream: MediaStream | null, mic: boolean, cam: boolean) {
    this.raw = this.audio = stream?.getAudioTracks()[0] ?? null; this.video = stream?.getVideoTracks()[0] ?? null;
    if (this.audio) this.audio.enabled = mic;
    this.view = { step: "joining", why: "", title: "", host: true, me: "", mod: false, open: false, online: true, stuck: false, people: [], knock: [], chat: [], media: {}, mic: mic && !!this.audio, cam: cam && !!this.video, sharing: false, hand: false, since: 0, noise: !noiseOff.get(), camStream: this.video ? new MediaStream([this.video]) : null, screenStream: null };
    this.listen(); this.tidy(); this.connect();
    this.timers.push(window.setInterval(() => this.stats(), 25_000), window.setInterval(() => { if (this.ws?.readyState === 1) this.ws.send("ping"); }, 20_000), window.setInterval(() => this.plan(), 4000));
  }
  subscribe = (f: () => void) => { this.subs.add(f); return () => this.subs.delete(f); };
  get = () => this.view;
  private set(p: Partial<View>) { this.view = { ...this.view, ...p }; this.subs.forEach((f) => f()); }

  // ------------------------------------------------------------ signalling
  private async connect() {
    if (this.over) return;
    const token = await limit(this.token(), 6000).catch(() => null);
    let ws: WebSocket, opened = false;
    try { ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/meet/${this.id}/ws`); }
    catch (e) { this.trouble(`refused ${String(e).slice(0, 120)}`); this.set({ stuck: true }); await wait(5000); return void this.connect(); }
    this.ws = ws;
    // A network that swallows the connection would otherwise leave people waiting forever.
    const late = window.setTimeout(() => { if (this.ws === ws && this.view.step === "joining") { this.trouble(opened ? "no answer" : `not open, state ${ws.readyState}`); this.set({ stuck: true }); ws.close(); } }, 9000);
    ws.onopen = () => { opened = true; ws.send(JSON.stringify({ t: "hello", name: this.name, token, key: sessionStorage.getItem(`meet:${this.id}`) ?? undefined, audio: this.view.mic, video: this.view.cam })); };
    ws.onmessage = (e) => { if (e.data !== "pong") this.on(JSON.parse(e.data)); };
    ws.onclose = async (e) => {
      clearTimeout(late);
      if (this.ws !== ws || this.over) return;
      if (!opened) { this.trouble(`closed ${e.code}`); this.set({ stuck: true }); }
      this.asks.forEach((a) => a.bad(new Error("offline"))); this.asks.clear(); this.closeMedia();
      if (this.retry++ > 30) return this.finish("lost");
      this.set({ online: false }); await wait(Math.min(500 * 2 ** this.retry, 8000)); this.connect();
    };
  }
  private told = false;
  /** One short technical line for the server log, with nothing personal in it. */
  private trouble(what: string) { if (this.told) return; this.told = true; fetch(`/api/meet/${this.id}/trouble`, { method: "POST", body: what }).catch(() => {}); }
  private ask(t: string, b: object = {}): Promise<any> {
    return limit(new Promise((ok, bad) => { if (this.ws?.readyState !== 1) return bad(new Error("offline")); const n = ++this.n; this.asks.set(n, { ok, bad }); this.ws.send(JSON.stringify({ t, n, ...b })); }), 15_000);
  }
  do(t: string, b: object = {}) { return this.ask(t, b).catch(() => {}); }

  private on(m: any) {
    const v = this.view;
    switch (m.t) {
      case "r": { const a = this.asks.get(m.n); this.asks.delete(m.n); m.error ? a?.bad(new Error(m.error)) : a?.ok(m); break; }
      case "key": sessionStorage.setItem(`meet:${this.id}`, m.key); break;
      case "wait": this.retry = 0; this.set({ step: "waiting", title: m.title, host: m.host, online: true }); break;
      case "full": this.finish("full"); break;
      case "ended": this.finish(m.why); break;
      case "in": this.retry = 0; this.set({ step: "in", me: m.me, mod: m.mod, title: m.title, open: m.open, people: m.people, online: true, since: this.view.since || Date.now() }); this.openMedia(); this.tellState(); break;
      case "join": this.set({ people: [...v.people.filter((p) => p.id !== m.p.id), m.p] }); this.fit(); this.plan(); break;
      case "left": this.set({ people: v.people.filter((p) => p.id !== m.id) }); this.fit(); this.plan(); break;
      case "upd": {
        const old = v.people.find((p) => p.id === m.p.id);
        if (old && old.has.length && !m.p.has.length) for (const k of ["a", "v", "s"]) this.forget(`${m.p.id}:${k}`, true); // they reconnected
        this.set({ people: v.people.map((p) => (p.id === m.p.id ? m.p : p)) }); if (m.p.id === v.me && old?.talk !== m.p.talk) this.fit(); this.plan(); break;
      }
      case "knock": this.set({ knock: m.list }); break;
      case "chat": this.set({ chat: [...v.chat, m].slice(-300) }); break;
      case "open": this.set({ open: m.on }); break;
      case "mute": if (v.mic) this.setMic(false); this.notice?.(`${m.by} muted your microphone`); break;
    }
  }
  notice?: (t: string) => void;

  // ----------------------------------------------------------------- media
  private openMedia() { this.closeMedia(); const g = this.gen; this.publish(g); this.plan(); }
  private closeMedia() { this.gen++; this.up?.close(); this.down?.close(); this.up = this.down = null; this.send = {}; this.have.clear(); this.failed.clear(); this.upQ = this.downQ = Promise.resolve(); if (Object.keys(this.view.media).length) this.set({ media: {} }); }
  private watch(pc: RTCPeerConnection, g: number) {
    pc.onconnectionstatechange = () => { if (g === this.gen && pc.connectionState === "failed") { this.notice?.("The connection dropped. Reconnecting…"); setTimeout(() => g === this.gen && !this.over && this.openMedia(), 1500); } };
  }
  private connected(pc: RTCPeerConnection) { return limit(new Promise<void>((ok) => { const f = () => pc.connectionState === "connected" && ok(); pc.addEventListener("connectionstatechange", f); f(); }), 15_000); }

  /** Sends sound and camera. Screen sharing joins the same connection later. */
  private publish(g: number) {
    this.upQ = this.upQ.then(async () => {
      if (g !== this.gen) return;
      const pc = new RTCPeerConnection(ICE); this.up = pc; this.watch(pc, g);
      this.send.a = pc.addTransceiver(this.audio ?? "audio", { direction: "sendonly" });
      this.send.v = pc.addTransceiver(this.video && this.view.cam ? this.video : "video", { direction: "sendonly" });
      await this.offer(pc, ["a", "v"], true); await this.connected(pc);
      this.fit(); await this.live();
    }).catch((e) => { if (g !== this.gen) return; console.warn("publish", e); if (g === this.gen && !this.over && this.ws?.readyState === 1) setTimeout(() => g === this.gen && this.openMedia(), 3000); });
  }
  private async offer(pc: RTCPeerConnection, ks: Kind[], fresh: boolean) {
    await pc.setLocalDescription(await pc.createOffer()); await gathered(pc);
    const r = await this.ask("push", { sdp: pc.localDescription!.sdp, fresh, tracks: ks.map((k) => ({ k, mid: this.send[k]!.mid })) });
    await pc.setRemoteDescription({ type: "answer", sdp: voiceFirst(r.sdp) });
  }
  /** Others may only ask for what is really being sent. */
  private async live() { const k: Kind[] = []; if (this.audio) k.push("a"); if (this.video && this.view.cam) k.push("v"); if (this.screen) k.push("s"); await wait(300); if (k.length) await this.ask("live", { k }); }

  private fit() {
    const n = this.view.people.length, [base, scale] = camera(n), talk = !!this.view.people.find((p) => p.id === this.view.me)?.talk;
    const tune = (t: RTCRtpTransceiver | undefined, kbit: number, down: number, fps: number) => { if (!t) return; const p = t.sender.getParameters(); if (!p.encodings?.length) return; Object.assign(p.encodings[0], { maxBitrate: kbit * 1000, scaleResolutionDownBy: down, maxFramerate: fps }); t.sender.setParameters(p).catch(() => {}); };
    tune(this.send.v, talk ? Math.max(500, base) : base, talk ? Math.min(2, scale) : scale, 24); tune(this.send.s, n > 8 ? 900 : 1500, 1, 12);
    const a = this.send.a, p = a?.sender.getParameters(); if (p?.encodings?.length) { Object.assign(p.encodings[0], { maxBitrate: 40_000, priority: "high", networkPriority: "high" }); a!.sender.setParameters(p).catch(() => {}); }
  }

  /** Compares what should be on screen with what is arriving, and asks for the difference. */
  private planned = false;
  private plan() {
    if (this.view.step !== "in" || this.planned) return;
    this.planned = true; const g = this.gen;
    setTimeout(() => { this.planned = false; if (g === this.gen) this.downQ = this.downQ.then(() => this.pull(g)).catch((e) => { console.warn("receive", e); if (g === this.gen && this.down && /media|InvalidState|timeout/.test(String(e))) { this.down.close(); this.down = null; this.have.clear(); this.set({ media: {} }); } }); }, 120);
  }
  private async pull(g: number) {
    if (g !== this.gen || this.view.step !== "in" || this.ws?.readyState !== 1) return;
    const want = new Set<string>();
    for (const p of this.view.people) if (p.id !== this.view.me) { if (p.has.includes("a")) want.add(`${p.id}:a`); if (p.video && p.has.includes("v") && !this.hidden.has(p.id)) want.add(`${p.id}:v`); if (p.screen && p.has.includes("s")) want.add(`${p.id}:s`); }
    const extra = [...this.have].filter(([k]) => !want.has(k)), now = Date.now();
    if (extra.length && this.down) { await this.ask("drop", { mids: extra.map(([, mid]) => mid) }); extra.forEach(([k]) => this.forget(k)); }
    const need = [...want].filter((k) => !this.have.has(k) && (this.failed.get(k) ?? 0) < now);
    if (!need.length || g !== this.gen) return;
    const fresh = !this.down;
    if (fresh) { this.down = new RTCPeerConnection(ICE); this.watch(this.down, g); }
    const pc = this.down!;
    const r = await this.ask("pull", { fresh, want: need.map((k) => ({ p: k.split(":")[0], k: k.split(":")[1] })) });
    if (g !== this.gen) return;
    if (r.sdp) {
      await pc.setRemoteDescription({ type: "offer", sdp: r.sdp });
      await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc);
      await this.ask("answer", { sdp: pc.localDescription!.sdp });
    } else if (fresh) { pc.close(); this.down = null; }
    const media = { ...this.view.media }, got = new Set<string>();
    for (const t of r.tracks) { const k = `${t.p}:${t.k}`, tr = !t.bad && pc.getTransceivers().find((x) => x.mid === t.mid); if (tr) { this.have.set(k, t.mid); media[k] = new MediaStream([tr.receiver.track]); got.add(k); } }
    need.forEach((k) => !got.has(k) && this.failed.set(k, Date.now() + 2500));
    this.set({ media });
    if (fresh && this.down) await this.connected(pc);
  }
  private forget(k: string, close = false) { const mid = this.have.get(k); if (!mid) return; this.have.delete(k); const { [k]: _, ...media } = this.view.media; this.set({ media }); if (close) this.do("drop", { mids: [mid] }); }
  /** Cameras that are scrolled out of view are not downloaded. */
  see(id: string, on: boolean) { if (on === !this.hidden.has(id)) return; on ? this.hidden.delete(id) : this.hidden.add(id); this.plan(); }

  // -------------------------------------------------------------- controls
  private tellState() { const v = this.view; this.do("state", { audio: v.mic, video: v.cam, screen: v.sharing, hand: v.hand }); }
  private async capture(c: MediaStreamConstraints) { try { return await navigator.mediaDevices.getUserMedia(c); } catch { this.notice?.(c.video ? "Hearth can't use the camera. Allow it in your browser settings." : "Hearth can't use the microphone. Allow it in your browser settings."); return null; } }
  async setMic(on: boolean) {
    if (on && !this.raw) return void (await this.openMic(AUDIO(), true));
    for (const t of [this.raw, this.audio]) if (t) t.enabled = on;
    this.set({ mic: on && !!this.raw }); this.tellState();
  }
  private async openMic(c: MediaTrackConstraints, on: boolean) {
    const s = await this.capture({ audio: c }); if (!s) return;
    this.filter?.stop(); this.filter = null; this.raw?.stop();
    const fresh = !this.raw; this.raw = this.audio = s.getAudioTracks()[0]; this.raw.enabled = on;
    await this.send.a?.sender.replaceTrack(this.audio); this.listen(); this.tidy();
    this.set({ mic: on }); this.tellState(); if (fresh) this.live().catch(() => {});
  }
  /** Swaps in the cleaned voice as soon as it is ready. The call never waits for it. */
  private async tidy() {
    const mic = this.raw; if (!mic) return;
    const back = () => { if (this.raw !== mic || this.over) return; this.filter = null; this.audio = mic; mic.enabled = this.view.mic; this.send.a?.sender.replaceTrack(mic).catch(() => {}); this.listen(); plain(mic); };
    const f = await clean(mic, back);
    if (this.raw !== mic || this.over) return f?.stop();
    if (!f) { if (!noiseOff.get()) plain(mic); return; }
    this.filter = f; this.audio = f.track; f.track.enabled = this.view.mic;
    await this.send.a?.sender.replaceTrack(f.track).catch(() => {}); this.listen();
  }
  async setNoise(on: boolean) { noiseOff.set(!on); this.set({ noise: on }); if (this.raw) await this.openMic({ ...AUDIO(), deviceId: this.raw.getSettings().deviceId }, this.view.mic); }
  async setCam(on: boolean, extra: MediaTrackConstraints = {}) {
    this.video?.stop(); this.video = null;
    if (on) { const s = await this.capture({ video: VIDEO(extra) }); if (s) this.video = s.getVideoTracks()[0]; }
    await this.send.v?.sender.replaceTrack(this.video).catch(() => {});
    this.set({ cam: !!this.video, camStream: this.video ? new MediaStream([this.video]) : null }); this.fit(); this.tellState();
    if (this.video) this.live().catch(() => {});
  }
  private facing: "user" | "environment" = "user";
  flip() { this.facing = this.facing === "user" ? "environment" : "user"; return this.setCam(true, { facingMode: this.facing }); }
  front = () => this.facing === "user";
  async share() {
    if (this.view.sharing) { this.screen?.stop(); this.screen = null; await this.send.s?.sender.replaceTrack(null).catch(() => {}); this.set({ sharing: false, screenStream: null }); return this.tellState(); }
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 12, width: { max: 1920 } } }).catch(() => null); if (!s) return;
    const track = s.getVideoTracks()[0]; this.screen = track; track.contentHint = "detail"; track.onended = () => this.view.sharing && this.screen === track && this.share();
    const g = this.gen;
    this.upQ = this.upQ.then(async () => { if (g !== this.gen || !this.up) return; if (this.send.s) await this.send.s.sender.replaceTrack(track); else { this.send.s = this.up.addTransceiver(track, { direction: "sendonly" }); await this.offer(this.up, ["s"], false); } this.fit(); await this.live(); }).catch((e) => { console.warn("share", e); this.notice?.("Your screen could not be shared. Try again."); if (this.view.sharing) this.share(); });
    this.set({ sharing: true, screenStream: s }); this.tellState();
  }
  setHand(on: boolean) { this.set({ hand: on }); this.tellState(); }
  say(text: string) { this.do("chat", { text }); }

  /** Notices when you speak, so others see who is talking. */
  private listen() {
    this.ear?.close().catch(() => {}); this.ear = null; if (!this.audio) return;
    const x = new AudioContext(), an = x.createAnalyser(); an.fftSize = 512; x.createMediaStreamSource(new MediaStream([this.audio])).connect(an); this.ear = x;
    const buf = new Uint8Array(an.fftSize); let last = 0, on = false;
    const t = window.setInterval(() => { if (this.ear !== x) return clearInterval(t); an.getByteTimeDomainData(buf); let p = 0; for (const b of buf) p = Math.max(p, Math.abs(b - 128)); const now = Date.now(); if (p > 14 && this.view.mic) last = now; const talk = now - last < 1200; if (talk !== on && this.view.step === "in" && this.ws?.readyState === 1) { on = talk; this.ws.send(JSON.stringify({ t: "talk", on })); } }, 200);
  }
  private total = 0; private seen = 0;
  private async stats() {
    if (!this.down || this.ws?.readyState !== 1) return; let n = 0;
    (await this.down.getStats()).forEach((r: any) => { if (r.type === "transport") n += r.bytesReceived ?? 0; });
    this.total += Math.max(0, n < this.seen ? n : n - this.seen); this.seen = n; this.ws.send(JSON.stringify({ t: "stats", bytes: this.total }));
  }
  private finish(why: string) {
    if (this.over) return; this.over = true;
    this.timers.forEach(clearInterval); this.closeMedia(); this.ws?.close(); this.ear?.close().catch(() => {});
    this.filter?.stop(); [this.raw, this.audio, this.video, this.screen].forEach((t) => t?.stop());
    if (why !== "left") sessionStorage.removeItem(`meet:${this.id}`);
    this.set({ step: "ended", why, camStream: null, screenStream: null, media: {} });
  }
  leave() { this.finish("left"); }
}
/** Asks for spare copies of the sound inside the stream, so a weak connection costs a word less often. */
const voiceFirst = (sdp: string) => { const pt = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp)?.[1]; if (!pt) return sdp; const line = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`); return line.test(sdp) ? sdp.replace(line, (all, x: string) => (/useinbandfec=1/.test(x) ? all : `a=fmtp:${pt} ${x.replace(/;?useinbandfec=0/, "")};useinbandfec=1`.replace(" ;", " "))) : sdp.replace(new RegExp(`(a=rtpmap:${pt} [^\\r\\n]*)`), `$1\r\na=fmtp:${pt} minptime=10;useinbandfec=1`); };
export { AUDIO } from "./voice";
export const VIDEO = (x: MediaTrackConstraints = {}): MediaTrackConstraints => ({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 }, facingMode: "user", ...x });
