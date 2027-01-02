// A note at the top about a meeting, on every page.
import { type ReactNode, useEffect } from "react";
import { set, useStore } from "../lib/store";
import { dayText, timeText } from "../meet/when";
import { Icon } from "./bits";
const go = (room: string) => window.open(`/m/${room}`, "_blank", "noopener");
/** An invitation, a change or a reminder while Hearth is open. */
export function MeetCard({ open }: { open: () => void }) {
  const p = useStore((s) => s.soon), ring = useStore((s) => !!s.ring), close = () => set({ soon: null }); useEffect(() => { if (!p || p.kind === "now" || p.kind === "soon") return; const t = setTimeout(close, 14_000); return () => clearTimeout(t); }, [p]); if (!p || ring) return null;
  const t = p.next ? `${dayText(p.next)}, ${timeText(p.next)}` : "", left = p.next ? Math.round((p.next - Date.now()) / 60_000) : 0, say: Record<string, ReactNode> = { invite: `${p.from} invites you${t ? `: ${t}` : ""}`, changed: `New time: ${t}`, cancelled: "This meeting was cancelled", now: `${p.from} asks you to join now`, soon: left > 1 ? `Starts in ${left} minutes` : "Starts now" }, hot = p.kind === "now" || p.kind === "soon";
  return <div className="alertbar mt1" role="alert"><Icon n={p.kind === "cancelled" ? "cal" : "meet"} w="fill" s={26} /><span><b>{p.title}</b><small>{say[p.kind]}</small></span>{hot ? <button className="btn small" onClick={() => { close(); go(p.room); }}>Join</button> : p.kind !== "cancelled" && <button className="btn small" onClick={() => { close(); open(); }}>Look</button>}<button className="btn small ghost" onClick={close}>{hot ? "Later" : "OK"}</button></div>;
}
