// A tiny stand-in for Cloudflare Realtime that really forwards sound and video, for tests only.
import http from "node:http"; import crypto from "node:crypto"; import { MediaStreamTrack, RTCPeerConnection, RTCRtpCodecParameters } from "werift";
type S = { pc: RTCPeerConnection; tracks: Map<string, { track: any; recv: any }>; subs: Map<string, () => void> };
const said: any[] = [];
const all = new Map<string, S>(), log = { push: 0, pull: 0, close: 0 };
const codecs = { audio: [new RTCRtpCodecParameters({ mimeType: "audio/opus", clockRate: 48000, channels: 2 })], video: [new RTCRtpCodecParameters({ mimeType: "video/VP8", clockRate: 90000, rtcpFeedback: [{ type: "nack" }, { type: "nack", parameter: "pli" }, { type: "goog-remb" }] })] };
http.createServer(async (q, s) => {
  const send = (b: any, c = 200) => { s.writeHead(c, { "content-type": "application/json" }); s.end(JSON.stringify(b)); };
  if (q.url === "/log") return send({ ...log, sessions: all.size });
  if (q.url === "/ai") { let t = ""; for await (const c of q) t += c; const b = JSON.parse(t), w = Buffer.from(b.audio, "base64"); said.push({ bytes: w.length, head: w.toString("latin1", 0, 4), rate: w.readUInt32LE(24), lang: b.language ?? "" }); return send({ text: ` Caption number ${said.length}.` }); }
  if (q.url === "/said") return send(said);
  if (q.headers.authorization !== "Bearer testsecret") return send({ errorCode: "auth" }, 401);
  let raw = ""; for await (const c of q) raw += c; const b = raw ? JSON.parse(raw) : {}, m = /^\/apps\/testapp\/sessions\/([^/]+)(?:\/(.+))?$/.exec(q.url!)!;
  try {
    if (m[1] === "new") { const id = crypto.randomUUID(); all.set(id, { pc: new RTCPeerConnection({ codecs, bundlePolicy: "max-bundle", iceAdditionalHostAddresses: [] } as any), tracks: new Map(), subs: new Map() }); return send({ sessionId: id }, 201); }
    const x = all.get(m[1]); if (!x) return send({ errorCode: "no_session" }, 404);
    if (m[2] === "tracks/new" && b.sessionDescription) {
      log.push++; await x.pc.setRemoteDescription(b.sessionDescription);
      for (const t of b.tracks) { const tr = x.pc.getTransceivers().find((y) => y.mid === t.mid)!; tr.setDirection("recvonly"); const e = { track: null as any, recv: tr.receiver }; const have = tr.receiver.tracks?.[0]; if (have) e.track = have; tr.onTrack.subscribe((k: any) => { e.track = k; }); x.tracks.set(t.trackName, e); }
      await x.pc.setLocalDescription(await x.pc.createAnswer()); return send({ sessionDescription: { type: "answer", sdp: x.pc.localDescription!.sdp }, tracks: b.tracks });
    }
    if (m[2] === "tracks/new") {
      log.pull++; const out: any[] = [];
      for (const t of b.tracks) { const src = all.get(t.sessionId)?.tracks.get(t.trackName); if (!src?.track) { out.push({ ...t, errorCode: "not_found_track_error" }); continue; } const k = new MediaStreamTrack({ kind: src.track.kind }), tr = x.pc.addTransceiver(k, { direction: "sendonly" }); const un = src.track.onReceiveRtp.subscribe((r: any) => { if (x.pc.connectionState === "connected") k.writeRtp(r.clone()); }); const pli = src.track.kind === "video" ? setInterval(() => src.recv.sendRtcpPLI(src.track.ssrc).catch(() => {}), 1000) : 0; out.push({ ...t, tr, stop: () => { un.unSubscribe(); clearInterval(pli as any); } }); }
      if (!out.some((o) => o.tr)) return send({ tracks: out });
      await x.pc.setLocalDescription(await x.pc.createOffer());
      for (const o of out) if (o.tr) { o.mid = o.tr.mid; x.subs.set(o.mid, o.stop); delete o.tr; delete o.stop; }
      return send({ requiresImmediateRenegotiation: true, sessionDescription: { type: "offer", sdp: x.pc.localDescription!.sdp }, tracks: out });
    }
    if (m[2] === "renegotiate") { await x.pc.setRemoteDescription(b.sessionDescription); return send({}); }
    if (m[2] === "tracks/close") { for (const t of b.tracks) { log.close++; x.subs.get(t.mid)?.(); x.subs.delete(t.mid); } return send({ tracks: b.tracks }); }
    send({ errorCode: "path" }, 404);
  } catch (e: any) { console.error(q.url, e); send({ errorCode: "crash", errorDescription: String(e) }, 500); }
}).listen(9998, () => console.log("fake sfu ready"));
process.on("uncaughtException", (e) => console.error("uncaught", e.message));
