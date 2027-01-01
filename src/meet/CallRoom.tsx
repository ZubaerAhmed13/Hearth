// The screen of a call. It fills the whole screen: a colour and a face while you talk, the picture as soon as there is one.
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { swapCalls } from "../lib/store";
import { Avatar, Icon, IconBtn, copy } from "../ui/bits";
import { type Call, type Person } from "./call";
import { type Out, Small, Sound, Tile, type TileProps, Timer, outputs, unblock, useBlocked, useBox, useGrid, useLive, useMediaKeys, usePip } from "./parts";

export type About = { title: string; face: ReactNode; status: string; /** The other person in a call of two. */ tint: React.CSSProperties; shrink: () => void; leave: () => void; waits?: string };

export function CallRoom({ call, id, about }: { call: Call; id: string; about: About }) {
  const v = useSyncExternalStore(call.subscribe, call.get), [sheet, setSheet] = useState<"" | "more" | "sound" | "people">(""), [outs, setOuts] = useState<Out[]>([]), [pin, setPin] = useState(""), [shapes, setShapes] = useState<Record<string, number>>({}), blocked = useBlocked(), note = useLive(call);
  const shape = (pid: string) => (r: number) => setShapes((s) => (Math.abs((s[pid] ?? 0) - r) < 0.01 ? s : { ...s, [pid]: r }));
  const self = v.people.find((p) => p.id === v.me), others = v.people.filter((p) => p.id !== v.me), order = [...(self ? [self] : []), ...others], live = (p: Person) => (p.id === v.me ? v.cam : p.video && !!v.media[`${p.id}:v`]);
  const screen = v.people.find((p) => p.screen && (p.id === v.me || v.media[`${p.id}:s`])), two = !screen && order.length === 2, waiting = order.length < 2, pictures = !!screen || v.people.some(live), voice = two && !pictures;
  const big = screen ? undefined : two ? (pin === v.me || (!live(others[0]) && v.cam && pin !== others[0].id) ? self : others[0]) : order.length > 2 ? order.find((p) => p.id === pin) : undefined, strip = !!screen || (!!big && !two);
  const rest = strip ? order.filter((p) => p !== big) : order, little = two && big ? (big === self ? others[0] : self!) : null;
  const [grid, { k, box }] = useGrid(order.map((p) => (live(p) ? shapes[p.id] ?? 0.5625 : undefined)), !strip && !two && !waiting), [main, mainBox] = useBox();
  const touch = matchMedia("(pointer: coarse)").matches, canShare = !!navigator.mediaDevices?.getDisplayMedia;
  const first = others.find((p) => p.id === pin) ?? others.find((p) => p.talk && live(p)) ?? others.find(live) ?? others[0], pip = usePip(first ? (first.screen && v.media[`${first.id}:s`]) || v.media[`${first.id}:v`] : null, first?.name ?? about.title);
  useMediaKeys(call, v, about.title, about.leave, pip.go);

  // With a picture on the screen the buttons get out of the way, and come back with a touch.
  const [bare, setBare] = useState(false), hideT = useRef(0), full = pictures && !waiting && !sheet && !v.knock.length;
  const wake = () => { clearTimeout(hideT.current); setBare(false); if (full) hideT.current = window.setTimeout(() => setBare(true), 4500); };
  useEffect(() => { wake(); return () => clearTimeout(hideT.current); }, [full]);
  const lastPics = useRef<Record<string, boolean>>({}); useEffect(() => { for (const p of others) { if (two && p.video && lastPics.current[p.id] === false && !v.cam) call.notice?.(`${p.name} turned on the camera`); lastPics.current[p.id] = p.video; } });

  const openSound = async () => { const l = await outputs(call); setOuts(l); setSheet("sound"); };
  const link = `${location.origin}/m/${id}`, share = async () => { setSheet(""); if (navigator.share && touch) { try { await navigator.share({ title: about.title, url: link }); return; } catch (e: any) { if (e.name === "AbortError") return; } } call.notice?.((await copy(link)) ? "Link copied. Whoever opens it waits until you let them in." : link); };
  const tile = (p: Person, x: Partial<TileProps> = {}) => <Tile key={p.id} p={p} v={v} call={call} me={p.id === v.me} shape={shapes[p.id]} onShape={shape(p.id)} {...x} />;
  const gap = Math.ceil(order.length / k) * k - order.length, weak = v.weak ? "Your connection is weak" : two && others[0]?.net ? `${others[0].name}'s connection is weak` : "", paused = two && others[0]?.hold;
  const state = waiting ? about.status : paused ? "On hold" : v.since ? <Timer since={v.since} /> : "";
  const Ctl = ({ n, label, name, on, off, go, cls = "" }: { n: string; label: string; name: string; on?: boolean; off?: boolean; go: () => void; cls?: string }) => <button type="button" className={`ctl ${on ? "on" : ""} ${off ? "off" : ""} ${cls}`} onClick={go} aria-label={label}><i><Icon n={n} s={25} w="fill" /></i><span aria-hidden="true">{name}</span></button>;
  const noName = two && big === others[0];
  return (
    <div className={`meet call ${pictures && !waiting ? "pics" : "solo"} ${bare ? "bare" : ""}`} style={about.tint} onPointerMove={wake} onKeyDown={wake} onPointerDownCapture={(e) => { if (bare) { e.preventDefault(); } }} onClickCapture={(e) => { if (bare) { e.stopPropagation(); e.preventDefault(); wake(); } }}>
      <div className={`stagearea ${strip ? "focus" : ""}`}>
        {waiting || voice ? <div className="talk1">{waiting && v.cam && v.camStream && <BehindMe s={v.camStream} front={call.front()} />}<div className={`who2 ${!waiting && others[0]?.talk ? "speaks" : ""}`}><span className={waiting ? "pulse" : "halo"}>{about.face}</span><h1>{about.title}</h1><p role="status">{state}</p>{!waiting && others[0] && !others[0].audio && <p className="soft1"><Icon n="micoff" s={17} w="fill" />{others[0].name} is muted</p>}</div></div>
          : strip ? <><div className="main" ref={main}>{screen ? <div className="tile scr"><Screen s={screen.id === v.me ? v.screenStream : v.media[`${screen.id}:s`]} /><span className="tn"><span>{screen.id === v.me ? "You are sharing your screen" : `${screen.name}'s screen`}</span></span></div> : tile(big!, { box: mainBox, face: 120, onClick: () => setPin("") })}</div><div className="strip">{rest.map((p) => tile(p, { face: 52, onClick: () => setPin(p.id) }))}</div></>
          : two ? <div className="main" ref={main}>{tile(big!, { box: mainBox, face: 132, quiet: noName })}{little && (live(little) || little !== self) && <Small shape={live(little) ? shapes[little.id] : undefined} onTap={() => setPin(big!.id === v.me ? others[0].id : v.me)}>{tile(little, { face: 52, quiet: true })}</Small>}</div>
          : <div className="grid" ref={grid} style={{ "--c": k * 2 } as any}>{order.map((p, i) => <div key={p.id} className="cell" style={i === order.length - (k - gap) && gap ? { gridColumnStart: gap + 1 } : undefined}>{tile(p, { box, onClick: () => setPin(p.id) })}</div>)}</div>}
      </div>
      <header className="mh"><IconBtn n="shrink" label="Back to the chat" onClick={about.shrink} /><div className="mt">{!(waiting || voice) && <><b>{about.title}</b><span>{state}{order.length > 2 ? `, ${order.length} people` : ""}</span></>}</div>{!waiting && <IconBtn n="invite" label="Add someone with a link" onClick={share} />}</header>
      <div className="notes">
        {!v.online ? <div className="mn">Connection lost. Reconnecting…</div> : note ? <div className="mn" role="status">{note}</div> : weak && !waiting ? <div className="mn dim" role="status"><Icon n="weak" s={18} w="bold" />{weak}</div> : null}
        {about.waits && <button className="mn act" onClick={swapCalls}><Icon n="swap" s={18} w="bold" />{about.waits} is on hold. Switch</button>}
        {blocked && !v.held && <button className="mn act" onClick={unblock}>Tap to turn on the sound</button>}
        {v.mod && v.knock.length > 0 && <div className="knock" role="alert"><span><b>{v.knock[0].name}</b> wants to join the call</span><button className="btn small ghost" onClick={() => call.do("deny", { id: v.knock[0].id })}>Decline</button><button className="btn small" onClick={() => call.do("admit", { id: v.knock[0].id })}>Let in</button></div>}
      </div>
      {Object.entries(v.media).filter(([x]) => x.endsWith(":a")).map(([x, s]) => <Sound key={x} s={s} off={v.held} />)}{pip.el}
      <footer className="mc">{!v.mic && !waiting && <p className="muted"><Icon n="micoff" s={17} w="fill" />Your microphone is off</p>}<div className="ctls">
        <Ctl n="sound" name="Sound" label="Where the sound comes out" on={sheet === "sound"} go={openSound} />
        <Ctl n={v.cam ? "video" : "videooff"} name="Camera" label={v.cam ? "Turn camera off" : "Turn camera on"} on={v.cam} go={() => void call.setCam(!v.cam)} />
        {touch && v.cam ? <Ctl n="flip" name="Flip" label="Switch camera" go={() => void call.flip()} /> : !touch && canShare && !waiting ? <Ctl n="screen" name={v.sharing ? "Stop" : "Share"} label={v.sharing ? "Stop sharing" : "Share screen"} on={v.sharing} go={() => void call.share()} /> : null}
        <Ctl n={v.mic ? "mic" : "micoff"} name={v.mic ? "Mute" : "Unmute"} label={v.mic ? "Turn microphone off" : "Turn microphone on"} off={!v.mic} go={() => void call.setMic(!v.mic)} />
        <Ctl n="dots" name="More" label="More" on={sheet === "more" || sheet === "people"} go={() => setSheet(sheet ? "" : "more")} />
        <Ctl n="hang" name="End" label="Hang up" cls="end1" go={about.leave} />
      </div></footer>
      {sheet && <div className="veil clear" onClick={() => setSheet("")}><div className="menu mm" role={sheet === "people" ? "dialog" : "menu"} aria-label={{ more: "More", sound: "Sound", people: "In this call" }[sheet]} onClick={(e) => e.stopPropagation()}>
        {sheet === "sound" ? outs.length ? outs.map((o) => <button key={o.id} role="menuitemradio" aria-checked={o.on} onClick={() => { o.use(); setSheet(""); }}><Icon n={/blue|buds|headset|airpods/i.test(o.name) ? "blue" : /^phone$/i.test(o.name) ? "phone" : "sound"} /><span>{o.name}</span>{o.on && <Icon n="check" w="bold" s={18} />}</button>) : <p className="mnote">This browser doesn't let Hearth choose. The sound follows your phone: connect a headset or Bluetooth speaker in the phone's settings and it moves there by itself.</p>
          : sheet === "people" ? order.map((p) => <div key={p.id} className="person"><Avatar id={p.id} name={p.name} src={p.avatar} size={38} /><span><b>{p.id === v.me ? "You" : p.name}</b><small>{p.hold ? "On hold" : p.member ? (p.audio ? "In the call" : "Muted") : "Guest"}</small></span>{!p.member && v.mod && <button className="btn small ghost red" onClick={() => call.do("kick", { id: p.id })}>Remove</button>}</div>)
          : <><button role="switch" aria-checked={v.noise} onClick={() => void call.setNoise(!v.noise)}><Icon n="wave" /><span>Remove background noise</span><i className={`sw2 ${v.noise ? "on" : ""}`} /></button>{pip.can && !waiting && <button onClick={() => { pip.go(); setSheet(""); }}><Icon n="pip" /><span>{pip.on ? "Close small window" : "Small window"}</span></button>}{touch && canShare && !waiting && <button onClick={() => { setSheet(""); void call.share(); }}><Icon n="screen" /><span>{v.sharing ? "Stop sharing" : "Share screen"}</span></button>}{!waiting && <><button onClick={() => setSheet("people")}><Icon n="people" /><span>People</span></button><button onClick={share}><Icon n="link" /><span>Add someone with a link</span></button></>}</>}
      </div></div>}
    </div>
  );
}
function BehindMe({ s, front }: { s: MediaStream; front: boolean }) { const ref = useRef<HTMLVideoElement>(null); useEffect(() => { ref.current!.srcObject = s; ref.current!.play().catch(() => {}); }, [s]); return <video ref={ref} className={`behind ${front ? "mirror" : ""}`} muted playsInline autoPlay />; }
function Screen({ s }: { s: MediaStream | null | undefined }) { const ref = useRef<HTMLVideoElement>(null); useEffect(() => { ref.current!.srcObject = s ?? null; if (s) ref.current!.play().catch(() => {}); }, [s]); return <video ref={ref} className="fit" muted playsInline autoPlay />; }
