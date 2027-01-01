import { AUDIO, type Clean, clean, noiseOff, plain } from "./voice";
import type { Effect } from "./back";
import type { Ears } from "./ears";
// One call or meeting, seen from this browser. Sound and video go up on one connection and come
// down on another, so changing one never disturbs the other.
export type Kind = "a" | "v" | "s";
export type Role = "host" | "cohost" | "presenter" | "participant" | "guest";
export type Allow = { mic: boolean; cam: boolean; share: boolean; chat: boolean; react: boolean };
export type Access = "open" | "members" | "lobby" | "restricted";
export type Breakout = { names: string[]; put: Record<string, number>; until: number | null };
export type Person = { id: string; name: string; member: boolean; avatar: string | null; role: Role; audio: boolean; video: boolean; screen: boolean; hand: number; talk: boolean; hold: boolean; has: Kind[]; br: number; /** 0 good, 1 weak, 2 very weak */ net: number; /** Agreed to be recorded. */ rok: boolean };
export type Line = { id: string; name: string; text: string; at: number };
export type Setup = { access: Access; guests: "lobby" | "no"; allow: Allow; rec: { pid: string; name: string; at: number } | null; spot: string[]; br: Breakout | null; started: number | null };
export type View = {
  step: "joining" | "waiting" | "in" | "ended"; why: string; title: string; host: boolean; me: string; role: Role; /** May let people in. */ mod: boolean; open: boolean; online: boolean; stuck: boolean;
  people: Person[]; knock: { id: string; name: string; member?: boolean }[]; chat: Line[]; media: Record<string, MediaStream>; faces: string[]; reacts: { k: number; id: string; name: string; e: string }[];
  /** The captions, newest last, and whether I read along. */ caps: Line[]; cap: boolean;
  /** 0 is the main room. */ room: number; help: { id: string; name: string; br: number } | null; said: { name: string; text: string } | null;
  mic: boolean; cam: boolean; sharing: boolean; hand: boolean; since: number; noise: boolean; held: boolean; weak: number; effect: string; camStream: MediaStream | null; screenStream: MediaStream | null;
} & Setup;
export const leads = (r: Role) => r === "host" || r === "cohost";
export const speaks = (r: Role) => leads(r) || r === "presenter";
export const may = (v: View, k: keyof Allow) => speaks(v.role) || (k === "share" && v.role === "guest" ? false : v.allow[k]);
const ALL: Allow = { mic: true, cam: true, share: true, chat: true, react: true };
/** The people in the same room as me. */
export const near = (v: View) => v.people.filter((p) => p.br === v.room);

/** Video gets smaller as more people join, so 15 people still work on a phone. Same steps as worker/room.ts. */
const camera = (n: number) => (n <= 2 ? [2000, 1] : n <= 4 ? [900, 1.5] : n <= 6 ? [450, 2] : n <= 9 ? [250, 3] : [150, 4]);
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
  private raw: MediaStreamTrack | null; private filter: Clean | null = null; private audio: MediaStreamTrack | null; private video: MediaStreamTrack | null; private lens: MediaStreamTrack | null; private fx: Effect | null = null; private ears: Ears | null = null; private screen: MediaStreamTrack | null = null;
  private ear: AudioContext | null = null; private upQ: Promise<unknown> = Promise.resolve(); private downQ: Promise<unknown> = Promise.resolve();

  constructor(private id: string, private name: string, private token: () => Promise<string | null>, stream: MediaStream | null, mic: boolean, cam: boolean, private extra: { pass?: string; effect?: string } = {}) {
    this.raw = this.audio = stream?.getAudioTracks()[0] ?? null; this.video = this.lens = stream?.getVideoTracks()[0] ?? null;
    if (this.audio) this.audio.enabled = mic;
    this.view = { step: "joining", why: "", title: "", host: true, me: "", role: "guest", mod: false, open: false, faces: [], reacts: [], caps: [], cap: false, room: 0, help: null, said: null, access: "members", guests: "lobby", allow: ALL, rec: null, spot: [], br: null, started: null, held: false, weak: 0, effect: extra.effect ?? "", online: true, stuck: false, people: [], knock: [], chat: [], media: {}, mic: mic && !!this.audio, cam: cam && !!this.video, sharing: false, hand: false, since: 0, noise: !noiseOff.get(), camStream: this.video ? new MediaStream([this.video]) : null, screenStream: null };
    this.listen(); this.tidy(); this.connect();
    this.timers.push(window.setInterval(() => this.stats(), 25_000), window.setInterval(() => { if (this.ws?.readyState === 1) this.ws.send("ping"); }, 20_000), window.setInterval(() => this.plan(), 4000), window.setInterval(() => this.quality(), 3000));
    addEventListener("online", this.back); document.addEventListener("visibilitychange", this.back); if (this.view.effect) this.setEffect(this.view.effect);
  }
  subscribe = (f: () => void) => { this.subs.add(f); return () => this.subs.delete(f); };
  get = () => this.view;
  private set(p: Partial<View>) { this.view = { ...this.view, ...p }; this.subs.forEach((f) => f()); }

  /** The network is back, or the phone was picked up again: no reason to wait any longer. */
  private nudge: (() => void) | null = null;
  private back = () => { if (document.visibilityState === "visible") this.nudge?.(); };
  private pause(ms: number) { return Promise.race([wait(ms), new Promise<void>((ok) => (this.nudge = ok))]); }

  // ------------------------------------------------------------ signalling
  private async connect() {
    if (this.over) return;
    const token = await limit(this.token(), 6000).catch(() => null);
    let ws: WebSocket, opened = false;
    try { ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/meet/${this.id}/ws`); }
    catch (e) { this.trouble(`refused ${String(e).slice(0, 120)}`); this.set({ stuck: true }); await this.pause(5000); return void this.connect(); }
    this.ws = ws;
    // A network that swallows the connection would otherwise leave people waiting forever.
    const late = window.setTimeout(() => { if (this.ws === ws && this.view.step === "joining") { this.trouble(opened ? "no answer" : `not open, state ${ws.readyState}`); this.set({ stuck: true }); ws.close(); } }, 9000);
    ws.onopen = () => { opened = true; ws.send(JSON.stringify({ t: "hello", name: this.name, token, pass: this.extra.pass, rok: this.agreed, key: sessionStorage.getItem(`meet:${this.id}`) ?? undefined, audio: this.view.mic, video: this.view.cam })); };
    ws.onmessage = (e) => { if (e.data !== "pong") this.on(JSON.parse(e.data)); };
    ws.onclose = async (e) => {
      clearTimeout(late);
      if (this.ws !== ws || this.over) return;
      if (!opened) { this.trouble(`closed ${e.code}`); this.set({ stuck: true }); }
      this.asks.forEach((a) => a.bad(new Error("offline"))); this.asks.clear(); this.closeMedia();
      if (this.retry++ > 30) return this.finish("lost");
      this.set({ online: false }); await this.pause(Math.min(500 * 2 ** this.retry, 8000)); this.connect();
    };
  }
  private told = false;
  /** One short technical line for the server log, with nothing personal in it. */
  private trouble(what: string) { if (this.told) return; this.told = true; fetch(`/api/meet/${this.id}/trouble`, { method: "POST", body: what }).catch(() => {}); }
  private ask(t: string, b: object = {}): Promise<any> {
    return limit(new Promise((ok, bad) => { if (this.ws?.readyState !== 1) return bad(new Error("offline")); const n = ++this.n; this.asks.set(n, { ok, bad }); this.ws.send(JSON.stringify({ t, n, ...b })); }), 15_000);
  }
  do(t: string, b: object = {}) { return this.ask(t, b).catch(() => {}); }
  /** Like `do`, but says whether it worked. */
  async ask_(t: string, b: object = {}): Promise<any> { try { return await this.ask(t, b); } catch (e: any) { this.notice?.(({ not_allowed: "You can't do that in this meeting.", busy: "Somebody is already recording.", offline: "No connection right now." } as Record<string, string>)[e.message] ?? "That didn't work. Try again."); return false; } }

  private on(m: any) {
    const v = this.view;
    switch (m.t) {
      case "r": { const a = this.asks.get(m.n); this.asks.delete(m.n); m.error ? a?.bad(new Error(m.error)) : a?.ok(m); break; }
      case "key": sessionStorage.setItem(`meet:${this.id}`, m.key); break;
      case "wait": this.retry = 0; this.set({ step: "waiting", title: m.title, host: m.host, online: true }); break;
      case "full": this.finish("full"); break;
      case "ended": this.finish(m.why); break;
      case "in": {
        this.retry = 0; const meNow = m.people.find((p: Person) => p.id === m.me);
        this.set({ step: "in", me: m.me, role: m.role, mod: m.mod, title: m.title, open: m.open, faces: m.faces, access: m.access, guests: m.guests, allow: m.allow, rec: m.rec, spot: m.spot, br: m.br, started: m.started, people: m.people, room: meNow?.br ?? 0, hand: !!meNow?.hand, online: true, since: this.view.since || Date.now() });
        if (v.mic && !may(this.view, "mic")) this.setMic(false); if (v.cam && !may(this.view, "cam")) this.setCam(false);
        this.openMedia(); this.tellState(); if (v.cap) this.do("cap", { on: true }); break;
      }
      case "join": this.set({ people: [...v.people.filter((p) => p.id !== m.p.id), m.p] }); this.fit(); this.plan(); break;
      case "left": this.set({ people: v.people.filter((p) => p.id !== m.id) }); this.fit(); this.plan(); break;
      case "room": { const { t: _, ...x } = m; this.set(x); break; }
      case "role": this.set({ role: m.role, mod: m.mod }); this.notice?.({ cohost: "You can run this meeting now", presenter: "You are a presenter now", participant: "You are a participant now", guest: "You are a participant now" }[m.role as "guest"]); break;
      case "off": if (m.a) this.setMic(false); if (m.v) this.setCam(false); if (m.s && v.sharing) this.share(); this.notice?.(m.by ? `${m.by} turned your camera off` : "The organizer changed what you can use"); break;
      case "cut": for (const k of m.list) this.forget(k); this.plan(); break;
      case "moved": this.set({ room: m.br, chat: [], caps: [], reacts: [] }); this.notice?.(m.br ? `You are in ${v.br?.names[m.br - 1] ?? "a breakout room"}` : "You are back in the main room"); this.fit(); this.plan(); break;
      case "lower": this.set({ hand: false }); break;
      case "react": { const x = { k: ++this.n, id: m.id, name: m.name, e: m.e }; this.set({ reacts: [...v.reacts, x].slice(-24) }); setTimeout(() => this.set({ reacts: this.view.reacts.filter((y) => y.k !== x.k) }), 4200); break; }
      case "ears": this.hear(m.on); break;
      case "cap": { const old = v.caps.at(-1); this.set({ caps: old && old.id === m.id && m.at - old.at < 9000 && old.text.length < 180 ? [...v.caps.slice(0, -1), { ...old, text: `${old.text} ${m.text}`, at: m.at }] : [...v.caps, m].slice(-40) }); break; }
      case "capoff": this.set({ cap: false }); this.notice?.("Today's free captions are used up. They work again tomorrow."); break;
      case "help": this.set({ help: m }); break;
      case "said": this.set({ said: m }); break;
      case "upd": {
        const old = v.people.find((p) => p.id === m.p.id);
        if (old && old.has.length && !m.p.has.length) for (const k of ["a", "v", "s"]) this.forget(`${m.p.id}:${k}`, true); // they reconnected
        this.set({ people: v.people.map((p) => (p.id === m.p.id ? m.p : p)) }); if (m.p.id === v.me ? old?.talk !== m.p.talk || old?.br !== m.p.br : old?.net !== m.p.net || old?.br !== m.p.br || old?.hold !== m.p.hold) this.fit(); this.plan(); break;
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
    let gone = 0;
    pc.onconnectionstatechange = () => { clearTimeout(gone); if (g === this.gen && pc.connectionState === "disconnected") gone = window.setTimeout(() => g === this.gen && !this.over && pc.connectionState === "disconnected" && this.openMedia(), 4000); if (g === this.gen && pc.connectionState === "failed") { this.notice?.("The connection dropped. Reconnecting…"); setTimeout(() => g === this.gen && !this.over && this.openMedia(), 1500); } };
  }
  private connected(pc: RTCPeerConnection) { return limit(new Promise<void>((ok) => { const f = () => pc.connectionState === "connected" && ok(); pc.addEventListener("connectionstatechange", f); f(); }), 15_000); }

  /** Sends sound and camera. Screen sharing joins the same connection later. */
  private publish(g: number) {
    this.upQ = this.upQ.then(async () => {
      if (g !== this.gen) return;
      const pc = new RTCPeerConnection(ICE); this.up = pc; this.watch(pc, g);
      this.send.a = pc.addTransceiver(this.audio ?? "audio", { direction: "sendonly" });
      this.send.v = pc.addTransceiver(this.video && this.view.cam ? this.video : "video", { direction: "sendonly" }); if (this.screen) this.send.s = pc.addTransceiver(this.screen, { direction: "sendonly" });
      await this.offer(pc, this.screen ? ["a", "v", "s"] : ["a", "v"], true); await this.connected(pc); if (this.view.held) for (const k of ["a", "v"] as const) await this.send[k]?.sender.replaceTrack(null);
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
    const all = near(this.view), n = all.length, [full, half] = camera(n), other = n === 2 ? all.find((p) => p.id !== this.view.me)?.net ?? 0 : 0;
    // In a call of two, a picture that the other side can't receive in time is made smaller here, so the voice always gets through.
    const base = other === 2 ? 180 : other === 1 ? 700 : full, scale = other === 2 ? 3 : other === 1 ? 1.5 : half, talk = !!this.view.people.find((p) => p.id === this.view.me)?.talk;
    const tune = (t: RTCRtpTransceiver | undefined, kbit: number, down: number, fps: number) => { if (!t) return; const p = t.sender.getParameters(); if (!p.encodings?.length) return; Object.assign(p.encodings[0], { maxBitrate: kbit * 1000, scaleResolutionDownBy: down, maxFramerate: fps }); t.sender.setParameters(p).catch(() => {}); };
    tune(this.send.v, talk && !other ? Math.max(500, base) : base, talk && !other ? Math.min(2, scale) : scale, other === 2 ? 15 : 24); tune(this.send.s, n > 8 ? 900 : 1500, 1, 12);
    const a = this.send.a, p = a?.sender.getParameters(); if (p?.encodings?.length) { Object.assign(p.encodings[0], { maxBitrate: 48_000, priority: "high", networkPriority: "high" }); a!.sender.setParameters(p).catch(() => {}); }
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
    const want = new Set<string>(), v = this.view, here = near(v).filter((p) => p.id !== v.me), first = (p: Person) => +(p.id === this.front_) * 4 + +v.spot.includes(p.id) * 2 + +p.talk;
    // A very weak connection gets the most important faces only.
    const room = v.weak === 2 && here.length > 1 ? 1 : v.weak === 1 ? 6 : 99, cams = new Set(v.held ? [] : here.filter((p) => p.video && p.has.includes("v") && !this.hidden.has(p.id)).sort((a, b) => first(b) - first(a)).slice(0, room).map((p) => p.id));
    for (const p of here) { if (p.has.includes("a")) want.add(`${p.id}:a`); if (cams.has(p.id)) want.add(`${p.id}:v`); if (p.screen && p.has.includes("s")) want.add(`${p.id}:s`); }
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

  private front_ = "";
  /** The person shown large. */
  main(id: string) { if (this.front_ !== id) { this.front_ = id; if (this.view.weak) this.plan(); } }

  // --------------------------------------------------------------- quality
  private was = { got: 0, lost: 0, frozen: 0 }; private fine = 0;
  /** Looks at what really arrives. Others see when my connection is weak, and send less. */
  private async quality() {
    if (this.view.step !== "in" || this.view.held) return; let got = 0, lost = 0, frozen = 0, far = 0, rtt = 0;
    const look = (r: any) => { if (r.type === "inbound-rtp") { got += r.packetsReceived ?? 0; lost += Math.max(0, r.packetsLost ?? 0); frozen += r.totalFreezesDuration ?? 0; } if (r.type === "remote-inbound-rtp") { far = Math.max(far, r.fractionLost ?? 0); rtt = Math.max(rtt, r.roundTripTime ?? 0); } if (r.type === "candidate-pair" && r.nominated) rtt = Math.max(rtt, r.currentRoundTripTime ?? 0); };
    for (const pc of [this.up, this.down]) if (pc?.connectionState === "connected") (await pc.getStats()).forEach(look);
    const dg = got - this.was.got, dl = lost - this.was.lost, df = frozen - this.was.frozen; this.was = { got, lost, frozen }; if (dg < 0 || dl < 0) return;
    const loss = Math.max(dg + dl > 20 ? dl / (dg + dl) : 0, far), now = loss > 0.15 || rtt > 1.5 || df > 1.5 ? 2 : loss > 0.05 || rtt > 0.6 || df > 0.5 ? 1 : 0;
    this.fine = now < this.view.weak ? this.fine + 1 : 0; const next = now > this.view.weak ? now : this.fine >= 4 ? this.view.weak - 1 : this.view.weak;
    if (next !== this.view.weak) { this.fine = 0; this.set({ weak: next }); if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: "net", v: next })); this.fit(); this.plan(); }
  }

  // -------------------------------------------------------------- controls
  private tellState() { const v = this.view; this.do("state", { audio: v.mic, video: v.cam, screen: v.sharing, hand: v.hand, hold: v.held }); }
  private async capture(c: MediaStreamConstraints) { try { return await navigator.mediaDevices.getUserMedia(c); } catch { this.notice?.(c.video ? "Hearth can't use the camera. Allow it in your browser settings." : "Hearth can't use the microphone. Allow it in your browser settings."); return null; } }
  async setMic(on: boolean) {
    if (on && this.view.step === "in" && !may(this.view, "mic")) return this.notice?.("The organizer has turned microphones off for now. Raise your hand to speak.");
    if (on && !this.raw) return void (await this.openMic(AUDIO(), true));
    for (const t of [this.raw, this.audio]) if (t) t.enabled = on;
    this.set({ mic: on && !!this.raw }); this.tellState(); if (on && !this.view.people.find((p) => p.id === this.view.me)?.has.includes("a")) this.live().catch(() => {});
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
    if (on && this.view.step === "in" && !may(this.view, "cam")) return this.notice?.("The organizer has turned cameras off for now.");
    this.fx?.stop(); this.fx = null; this.lens?.stop(); this.lens = this.video = null;
    if (on) { const s = await this.capture({ video: VIDEO(extra) }); if (s) { this.lens = this.video = s.getVideoTracks()[0]; this.lens.onended = () => { if (this.view.cam && this.lens?.readyState === "ended") this.setCam(false); }; if (this.view.effect) await this.dress(); } }
    if (!this.view.held) await this.send.v?.sender.replaceTrack(this.video).catch(() => {});
    this.set({ cam: !!this.video, camStream: this.video ? new MediaStream([this.video]) : null }); this.fit(); this.tellState();
    if (this.video) this.live().catch(() => {});
  }
  /** Puts the chosen background behind the person, or takes it away. */
  private async dress() {
    const lens = this.lens; if (!lens) return; const { effect } = await import("./back"); const f = await effect(lens, this.view.effect, () => { void this.setEffect(""); this.notice?.("This device is too slow for backgrounds."); }).catch((e) => { console.info("background not used:", String(e)); return null; });
    if (this.lens !== lens) return f?.stop(); if (!f) { this.set({ effect: "" }); this.notice?.("Backgrounds don't work on this device."); return; } this.fx?.stop(); this.fx = f; this.video = f.track;
  }
  async setEffect(name: string) {
    this.set({ effect: name }); try { localStorage.setItem("meet:back", name); } catch { /* private mode */ } if (!this.lens) return;
    if (name && this.fx) this.fx.set(name); else if (name) await this.dress(); else { this.fx?.stop(); this.fx = null; this.video = this.lens; }
    if (!this.view.held) await this.send.v?.sender.replaceTrack(this.video).catch(() => {}); if (this.view.cam) this.set({ camStream: this.video ? new MediaStream([this.video]) : null });
  }
  private facing: "user" | "environment" = "user";
  flip() { this.facing = this.facing === "user" ? "environment" : "user"; return this.setCam(true, { facingMode: this.facing }); }
  /** Chooses the microphone. On a phone this is also where the sound comes out. */
  async useMic(id: string) { await this.openMic({ ...AUDIO(), deviceId: { exact: id } }, this.view.mic); }
  micId = () => this.raw?.getSettings().deviceId ?? "";
  camId = () => this.lens?.getSettings().deviceId ?? "";
  useCam(id: string) { return this.setCam(true, { deviceId: { exact: id }, facingMode: undefined }); }
  /** Another call goes first: nothing is sent or heard here until it is taken off hold. */
  async hold(on: boolean) {
    if (on === this.view.held) return; this.set({ held: on });
    await this.send.a?.sender.replaceTrack(on ? null : this.audio).catch(() => {}); await this.send.v?.sender.replaceTrack(on || !this.view.cam ? null : this.video).catch(() => {});
    if (!on && this.raw?.readyState === "ended") await this.openMic(AUDIO(), this.view.mic); this.tellState(); this.plan();
  }
  /** Captions: others' browsers send short pieces of speech only while somebody reads along. */
  async setCap(on: boolean) { this.set({ cap: on, ...(on ? {} : { caps: [] }) }); const r = await this.ask("cap", { on }).catch(() => null); if (on && r && r.left < 5) { this.set({ cap: false }); this.do("cap", { on: false }); this.notice?.("Today's free captions are used up. They work again tomorrow."); } }
  private want = false;
  private async hear(on: boolean) {
    this.want = on; if (!on) { this.ears?.stop(); this.ears = null; return; } if (this.ears || !this.audio) return;
    const { listen } = await import("./ears"); if (!this.want || this.ears || !this.audio) return;
    this.ears = await listen(this.audio, () => this.view.mic && !this.view.held, (wav) => fetch(`/api/meet/${this.id}/say?l=${speech.get()}`, { method: "POST", headers: { "x-key": sessionStorage.getItem(`meet:${this.id}`) ?? "", "content-type": "audio/wav" }, body: wav }).catch(() => {})).catch((e) => { console.info("captions not sent:", String(e)); return null; });
    if (!this.want) { this.ears?.stop(); this.ears = null; }
  }
  private agreed = false;
  agree(on: boolean) { this.agreed = on; this.do("recok", { on }); }
  /** For a recording on this device: my own sound and picture. */
  own = () => ({ audio: this.view.mic ? this.audio : null, video: this.video });
  clear(k: "help" | "said") { this.set({ [k]: null } as any); }
  front = () => this.facing === "user";
  async share() {
    if (!this.view.sharing && !may(this.view, "share")) return this.notice?.("Only presenters can share their screen in this meeting.");
    if (this.view.sharing) { this.screen?.stop(); this.screen = null; await this.send.s?.sender.replaceTrack(null).catch(() => {}); this.set({ sharing: false, screenStream: null }); return this.tellState(); }
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 12, width: { max: 1920 } }, surfaceSwitching: "include", selfBrowserSurface: "exclude" } as any).catch(() => null); if (!s) return;
    const track = s.getVideoTracks()[0]; this.screen = track; track.contentHint = "detail"; track.onended = () => this.view.sharing && this.screen === track && this.share();
    const g = this.gen;
    this.upQ = this.upQ.then(async () => { if (g !== this.gen || !this.up) return; if (this.send.s) await this.send.s.sender.replaceTrack(track); else { this.send.s = this.up.addTransceiver(track, { direction: "sendonly" }); await this.offer(this.up, ["s"], false); } this.fit(); await this.live(); }).catch((e) => { console.warn("share", e); this.notice?.("Your screen could not be shared. Try again."); if (this.view.sharing) this.share(); });
    this.set({ sharing: true, screenStream: s }); this.tellState();
  }
  setHand(on: boolean) { this.set({ hand: on }); this.tellState(); }
  say(text: string) { this.do("chat", { text }); }

  /** Notices when you speak, so others see who is talking. */
  private listen() {
    this.ear?.close().catch(() => {}); this.ear = null; if (this.ears) { this.ears.stop(); this.ears = null; if (this.want) this.hear(true); } if (!this.audio) return;
    const x = new AudioContext(), an = x.createAnalyser(); an.fftSize = 512; x.createMediaStreamSource(new MediaStream([this.audio])).connect(an); this.ear = x;
    const buf = new Uint8Array(an.fftSize); let last = 0, on = false;
    const t = window.setInterval(() => { if (this.ear !== x) return clearInterval(t); an.getByteTimeDomainData(buf); let p = 0; for (const b of buf) p = Math.max(p, Math.abs(b - 128)); const now = Date.now(); if (p > 14 && this.view.mic && !this.view.held) last = now; const talk = now - last < 1200; if (talk !== on && this.view.step === "in" && this.ws?.readyState === 1) { on = talk; this.ws.send(JSON.stringify({ t: "talk", on })); } }, 200);
  }
  private total = 0; private seen = 0;
  private async stats() {
    if (!this.down || this.ws?.readyState !== 1) return; let n = 0;
    (await this.down.getStats()).forEach((r: any) => { if (r.type === "transport") n += r.bytesReceived ?? 0; });
    this.total += Math.max(0, n < this.seen ? n : n - this.seen); this.seen = n; this.ws.send(JSON.stringify({ t: "stats", bytes: this.total }));
  }
  private finish(why: string) {
    if (this.over) return; this.over = true;
    this.timers.forEach(clearInterval); removeEventListener("online", this.back); document.removeEventListener("visibilitychange", this.back); this.want = false; this.ears?.stop(); this.fx?.stop(); this.closeMedia(); this.ws?.close(); this.ear?.close().catch(() => {});
    this.filter?.stop(); [this.raw, this.audio, this.video, this.lens, this.screen].forEach((t) => t?.stop());
    if (why !== "left") sessionStorage.removeItem(`meet:${this.id}`);
    this.set({ step: "ended", why, camStream: null, screenStream: null, media: {} });
  }
  leave() { this.finish("left"); }
}
/** Asks for spare copies of the sound inside the stream, so a weak connection costs a word less often. */
const voiceFirst = (sdp: string) => { const pt = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp)?.[1]; if (!pt) return sdp; const line = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`); return line.test(sdp) ? sdp.replace(line, (all, x: string) => (/useinbandfec=1/.test(x) ? all : `a=fmtp:${pt} ${x.replace(/;?useinbandfec=0/, "")};useinbandfec=1`.replace(" ;", " "))) : sdp.replace(new RegExp(`(a=rtpmap:${pt} [^\\r\\n]*)`), `$1\r\na=fmtp:${pt} minptime=10;useinbandfec=1`); };
export { AUDIO } from "./voice";
/** The language I speak, for captions. Empty means it is recognised. */
export const speech = { get: () => { try { return localStorage.getItem("meet:speech") ?? ""; } catch { return ""; } }, set: (l: string) => { try { localStorage.setItem("meet:speech", l); } catch { /* private mode */ } } };
export const VIDEO = (x: MediaTrackConstraints = {}): MediaTrackConstraints => ({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 }, facingMode: "user", ...x });
