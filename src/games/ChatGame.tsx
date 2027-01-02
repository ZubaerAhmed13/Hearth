// A challenge inside a chat: which game it is, how it stands, and a button to play.
import { useEffect, useState } from "react";
import { Icon } from "../ui/bits";
import { type ApiError, filesApi } from "../lib/api";
import { set, useStore } from "../lib/store";
import { Art, tileBg } from "./Art";
type State = "lobby" | "play" | "over" | "gone"; const known = new Map<string, { s: State; t: number }>();
async function look(id: string): Promise<State | null> { const k = known.get(id); if (k && (k.s === "gone" || Date.now() - k.t < 4000)) return k.s; try { const x = await filesApi<{ phase: State }>(`games/${id}`, {}, false); known.set(id, { s: x.phase, t: Date.now() }); return x.phase; } catch (e) { if ((e as ApiError).code !== "not_found") return k?.s ?? null; known.set(id, { s: "gone", t: Date.now() }); return "gone"; } }
export default function ChatGame({ id, game, cup, words, own, at }: { id: string; game: string; cup: boolean; words: string; own: boolean; at: number }) {
  const old = Date.now() - at > 4 * 864e5, [s, setS] = useState<State | null>(old ? "gone" : known.get(id)?.s ?? null), busy = useStore((x) => !!x.game);
  useEffect(() => { if (busy) { const k = known.get(id); if (k) k.t = 0; } if (old || busy) return; let on = true; const go = () => { if (document.visibilityState === "visible") void look(id).then((x) => on && x && setS(x)); }; go(); const t = setInterval(go, 15_000); document.addEventListener("visibilitychange", go); return () => { on = false; clearInterval(t); document.removeEventListener("visibilitychange", go); }; }, [id, busy]);
  const done = s === "over" || s === "gone", say = done ? (cup ? "This tournament is over" : "This game is over") : s === "play" ? "Going on now" : own ? "Waiting for an answer" : cup ? "You are invited" : "Are you in?";
  return <div className={`card gamec ${done ? "past" : ""}`}><span className="gico" style={tileBg(game)}><Art k={game} /></span><span className="ft"><b>{words}</b><small>{say}</small></span>{!done && <button onClick={() => set({ game: cup || own || s !== "lobby" ? { id } : { id, join: true } })}><Icon n={cup ? "cup" : "play"} w="fill" s={18} />{own || s === "play" ? "Open" : cup ? "Join" : "Play"}</button>}</div>;
}
