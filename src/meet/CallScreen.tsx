// A call that starts in a chat: it rings, connects, and can be made small while you keep chatting.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type CallInfo, callDo, callMsg, closeCall, get, hangs, other, photo, realName, shrinkCall, soundOf, title, toast, useStore } from "../lib/store";
import { filesApi, gate, rpc, words } from "../lib/api";
import { Avatar, Icon, tint } from "../ui/bits";
import { AUDIO, Call, VIDEO } from "./call";
import { knockTone, tone } from "../lib/sound";
import { CallRoom } from "./CallRoom";
import { inApp } from "../lib/app";
import { Timer, token, useDark } from "./parts";

const WAIT = 45_000;
export default function CallScreen({ id: key }: { id: number }) {
  const now = useStore((s) => (s.call?.key === key ? s.call : s.held?.key === key ? s.held : null)), was = useRef(now), c = (was.current = now ?? was.current)!, front = useStore((s) => s.call?.key === key), held = useStore((s) => (s.call?.key === key ? s.held : null)), chat = useStore((s) => s.chats[c.chat]), small = useStore((s) => s.small) || !front, me = useStore((s) => s.members[s.me]);
  const [call, setCall] = useState<Call | null>(null), [over, setOver] = useState(""), done = useRef(false), cur = useRef<Call | null>(null), room = useRef(""), had = useRef(false), media = useRef<MediaStream | null>(null);
  const [name] = useState(() => (chat ? title(chat) : "Call")), info = c.msg?.file as unknown as CallInfo | undefined, direct = chat?.kind !== "group";
  useDark(!small);
  const mine = () => (get().call?.key === key ? get().call : get().held?.key === key ? get().held : null);
  useEffect(() => { call?.hold(!front); }, [call, front]);

  /** Shows the last word for a moment, then goes back to the chat. */
  const finish = (say: string) => {
    if (done.current) return; done.current = true; hangs.delete(key);
    cur.current?.leave(); media.current?.getTracks().forEach((t) => t.stop()); setOver(say || "Call ended"); setTimeout(() => closeCall(c.key), say ? 1700 : 500);
  };
  const end = async () => {
    const m = mine()?.msg, v = cur.current?.view, state = (m?.file as unknown as CallInfo)?.state;
    if (m && (direct || state === "ringing" || !v || v.people.length < 2)) { if (direct && v && v.people.length > 1) cur.current?.do("end"); callDo("call_end", m.id).then((x) => { if (c.out && (x.file as unknown as CallInfo).state === "missed") gate("push", { id: x.id }).catch(() => {}); }).catch(() => {}); }
    finish("");
  };
  if (!done.current) hangs.set(key, end);

  useEffect(() => {
    let on = true;
    (async () => {
      const md = navigator.mediaDevices, ask = (v: boolean) => md?.getUserMedia({ audio: AUDIO(), ...(v ? { video: VIDEO() } : {}) }).catch(() => null);
      let s = (await ask(c.video)) ?? null; if (!s && c.video) { s = (await ask(false)) ?? null; if (s) toast("Your camera is blocked or missing. The call goes on with sound."); }
      if (!on || done.current) return s?.getTracks().forEach((t) => t.stop());
      if (!s) { toast("Hearth needs the microphone for calls. Allow it in your browser settings."); if (c.out) return finish("No microphone"); }
      media.current = s;
      try {
        let m = c.msg;
        if (!m) {
          const made = await filesApi<{ id: string }>("meet", { method: "POST", body: { title: direct ? me.name : name, call: true } });
          for (let i = 0; ; i++) {
            m = await rpc("call_start", { p_chat: c.chat, p_client: crypto.randomUUID(), p_room: made.id, p_video: c.video });
            const f = m!.file as unknown as CallInfo; if (f.room === made.id) { gate("push", { id: m!.id }).catch(() => {}); break; }
            // Somebody is already calling here: join them, unless that call is a leftover.
            if (i < 2 && !(await filesApi(`meet/${f.room}`, {}, false).then(() => true, () => false))) { await callDo("call_end", m!.id); continue; }
            filesApi(`meet/${made.id}`, { method: "DELETE" }).catch(() => {}); m = await callDo("call_answer", m!.id); break;
          }
        } else m = await callDo("call_answer", m.id);
        if (done.current) { callDo("call_end", m!.id).catch(() => {}); return; }
        callMsg(key, m!); room.current = (m!.file as unknown as CallInfo).room;
        const x = new Call(room.current, me.name, token, s, true, c.video); cur.current = x; setCall(x);
      } catch (e) { toast(words(e)); finish("Call failed"); }
    })();
    return () => { on = false; };
  }, []);

  const state = info?.state ?? "ringing", v = useSyncExternalStore(call?.subscribe ?? none, call?.get ?? nothing), n = v?.people.length ?? 0;
  const here = state === "ringing" && c.out && !over;
  useEffect(() => { if (here && call) return tone("out"); }, [here, !!call]);
  useEffect(() => { if (!here) return; const t = setTimeout(() => { const m = mine()?.msg; if (m) callDo("call_end", m.id).then((x) => { const st = (x.file as unknown as CallInfo).state; if (st === "missed") { gate("push", { id: m.id }).catch(() => {}); finish("No answer"); } }).catch(() => finish("No answer")); else finish("No answer"); }, WAIT); return () => clearTimeout(t); }, [here]);
  useEffect(() => { if (state === "declined") finish(direct ? "Can't talk right now" : "Nobody joined"); else if (state === "missed") finish("No answer"); else if (state === "ended") finish(""); }, [state]);
  useEffect(() => { if (v?.step !== "ended" || done.current) return; if (v.why === "ended" || v.why === "gone") { const m = mine()?.msg; if (m) callDo("call_end", m.id).catch(() => {}); } finish({ limit: "This month's free call time is used up", lost: "The connection was lost", full: "The call is full", moved: "You joined on another device", removed: "You were removed" }[v.why] ?? ""); }, [v?.step]);
  // In a call of two, someone whose phone died does not keep the other person waiting.
  useEffect(() => { if (n > 1) { had.current = true; return; } if (!had.current || !direct || n !== 1) return; const t = setTimeout(end, 25_000); return () => clearTimeout(t); }, [n]);

  const face = chat ? <Avatar id={direct ? other(chat)?.id ?? chat.id : chat.id} name={name} src={photo(chat)} size={132} group={!direct} /> : null;
  const status = over || (state === "live" || had.current ? (had.current && n < 2 ? (direct ? "Reconnecting…" : "Everyone else has left") : "Connecting…") : c.out ? (call ? "Ringing…" : "Calling…") : "Connecting…");
  const leave = () => void end();
  return <>
    <div className={`callover ${small ? "min" : ""}`} role="dialog" aria-label={`Call with ${name}`}>
      {call && !over ? <CallRoom call={call} id={room.current} about={{ title: name, face, status, tint: tint(direct ? (chat && other(chat)?.id) || c.chat : c.chat), shrink: () => shrinkCall(true), leave, waits: held ? title(get().chats[held.chat]) : undefined }} />
        : <div className="meet call solo" style={tint(direct ? (chat && other(chat)?.id) || c.chat : c.chat)}><div className="stagearea"><div className="talk1"><div className="who2"><span className={over ? "" : "pulse"}>{face}</span><h1>{name}</h1><p role="status">{status}</p></div></div></div><header className="mh" /><footer className="mc">{!over && <div className="ctls"><button className="ctl end1" onClick={leave} aria-label="Hang up"><i><Icon n="hang" s={25} w="fill" /></i><span aria-hidden="true">End</span></button></div>}</footer></div>}
    </div>
    {small && front && <button className="callpill" onClick={() => shrinkCall(false)}><Icon n={c.video ? "video" : "phone"} w="fill" s={19} /><b>{name}</b><span>{v?.since && n > 1 ? <Timer since={v.since} /> : status}</span><em>Return to call</em></button>}
  </>;
}
const none = () => () => {}, nothing = () => null;

/** Someone is calling. In the middle of another call it is only a card at the top, so that call isn't covered. */
export function Incoming({ take, refuse }: { take: (hold?: boolean) => void; refuse: () => void }) {
  const m = useStore((s) => s.ring)!, chat = useStore((s) => s.chats[m.chat]), f = m.file as unknown as CallInfo, busy = useStore((s) => !!s.call), full = useStore((s) => !!s.held), now = useStore((s) => (s.call ? title(s.chats[s.call.chat]) : ""));
  const [seen, setSeen] = useState(!inApp || document.visibilityState === "visible"); useEffect(() => { const f = () => setSeen(document.visibilityState === "visible"); if (inApp) document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []);
  // While the app is out of sight the phone itself rings.
  useEffect(() => (!seen ? undefined : busy ? knockTone() : tone("in", soundOf(m.chat).ring)), [m.id, seen]); useDark(!busy);
  const who = realName(m.sender), group = chat?.kind === "group", what = `${f.video ? "Video call" : "Voice call"}${group ? ` in ${title(chat)}` : ""}`, face = <Avatar id={m.sender} name={who} src={get().members[m.sender]?.avatar} size={busy ? 48 : 132} />;
  if (busy) return <div className="second" role="alertdialog" aria-label={`${who} is calling`}><div className="sw1h">{face}<span><b>{who}</b><small>{what}</small></span></div><div className="sb1"><button className="btn no" onClick={refuse}>Decline</button>{!full && <button className="btn wait1" onClick={() => take(true)}>Hold and answer</button>}<button className="btn yes" onClick={() => take()}>End and answer</button></div><p>{full ? `Ends your call with ${now}.` : `You are talking to ${now}.`}</p></div>;
  return <div className="callover in" role="alertdialog" aria-label={`${who} is calling`}><div className="meet call solo" style={tint(m.sender)}><div className="stagearea"><div className="talk1"><div className="who2"><span className="pulse">{face}</span><h1>{who}</h1><p>{what}</p></div></div></div><header className="mh" />
    <footer className="mc answer"><button onClick={refuse}><i className="no"><Icon n="hang" s={30} w="fill" /></i>Decline</button><button onClick={() => take()}><i className="yes"><Icon n={f.video ? "video" : "phone"} s={30} w="fill" /></i>Accept</button></footer></div></div>;
}
