// Saving one chat or all of them to this device.
import { useEffect, useRef, useState } from "react";
import { type Chat, useStore } from "../lib/store";
import { words } from "../lib/api";
import { download, size } from "../lib/files";
import { inApp } from "../lib/app";
import { type Step, keepable, saveChats } from "../lib/keep";
import { Icon, Sheet } from "./bits";

export function SaveChats({ one, onClose }: { one?: Chat; onClose: () => void }) {
  const chats = useStore((s) => s.chats), open = useStore((s) => s.unlocked), l = one ? [one] : keepable(Object.values(chats), open), hidden = one ? 0 : Object.values(chats).filter((c) => c.locked).length * +!open;
  const [media, setMedia] = useState(true), [st, setSt] = useState<Step | null>(null), [err, setErr] = useState(""), [done, setDone] = useState<{ left: number; size: number; n: number } | null>(null), stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const go = async () => {
    const c = (stop.current = new AbortController()); setErr(""); setDone(null); setSt({ what: "read", n: 0 });
    try { const r = await saveChats(l, media, c.signal, setSt); download(r.file, r.name); setDone({ left: r.left, size: r.file.size, n: r.messages }); } catch (e) { if (!c.signal.aborted) setErr(words(e)); } setSt(null);
  };
  return <Sheet title={one ? "Save this chat" : "Save my chats"} onClose={onClose}>
    {done ? <><div className="okbox"><Icon n="picked" w="fill" /><span><b>{done.n === 1 ? "1 message saved" : `${done.n.toLocaleString()} messages saved`}</b><small>{size(done.size)}, in your {inApp ? "phone's " : ""}Downloads folder</small></span></div>{done.left > 0 && <p className="warnbox">{done.left === 1 ? "1 file is" : `${done.left} files are`} missing, because {done.left === 1 ? "it is" : "they are"} no longer stored or the file would get too large.</p>}<p className="hint">It is a zip file. Open it, then open the page inside. It works without Hearth and without internet. Anyone who gets this file can read it, so keep it somewhere safe.</p><button className="btn" onClick={onClose}>Done</button></>
      : st ? <><p role="status">{st.what === "read" ? `Reading messages: ${st.n.toLocaleString()}` : `Photos and files: ${st.n} of ${st.of}${st.bytes ? `, ${size(st.bytes)}` : ""}`}</p><progress max={1} value={st.what === "files" && st.of ? st.n / st.of : undefined} /><p className="hint">Keep Hearth open until this is finished.</p><button className="btn ghost" onClick={() => { stop.current?.abort(); setSt(null); }}>Stop</button></>
      : <><p>{one ? "You get a file with this chat" : `You get a file with your ${l.length === 1 ? "chat" : `${l.length} chats`}`} that you can read without Hearth.</p><label className="check two"><span><b>With photos, videos and files</b><small>Without them the file is much smaller</small></span><input type="checkbox" className="sw" checked={media} onChange={(e) => setMedia(e.target.checked)} /></label>
        <p className="hint">Disappearing messages and things that can be seen once are left out.{hidden > 0 ? " Locked chats too, until you open them with your PIN." : ""}</p>{err && <p className="err" role="alert">{err}</p>}<button className="btn" disabled={!l.length} onClick={go}><Icon n="get" />Save</button></>}
  </Sheet>;
}
