// Pool needs a wide screen. On a phone that is held upright the screen is turned, and where a browser can't do that, the game itself lies on its side.
import { useEffect, useState } from "react";
let locked = false, full = false, cant = false;
/** Gives the screen back. */
function free() { if (locked) { locked = false; try { screen.orientation.unlock(); } catch { /* not there */ } } if (full) { full = false; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } }
export const upright = { get: () => { try { return localStorage.getItem("games:upright") === "1"; } catch { return false; } }, set: (v: boolean) => { try { localStorage.setItem("games:upright", v ? "1" : ""); } catch { /* private mode */ } if (v) free(); dispatchEvent(new Event("resize")); } };
export const touch = () => matchMedia("(pointer: coarse)").matches;
export type Way = "wide" | "turned" | "up";
const way = (): Way => (innerWidth >= innerHeight ? "wide" : touch() && !upright.get() ? "turned" : "up");
/** How the table lies. `want` is false for games that don't need this. */
export function useTurn(want: boolean): Way {
  const [w, set] = useState<Way>(way);
  useEffect(() => { const go = () => set(way()); addEventListener("resize", go); return () => removeEventListener("resize", go); }, []);
  useEffect(() => {
    if (!want || w !== "turned") return; let off = false; const o = screen.orientation as ScreenOrientation & { lock?: (s: string) => Promise<void> }, root = document.documentElement;
    const go = async () => { if (off || locked || cant || !o?.lock || document.fullscreenElement) return; try { await o.lock("landscape"); } catch { let mine = false; try { await root.requestFullscreen?.({ navigationUI: "hide" }); mine = true; if (off) throw 0; await o.lock("landscape"); full = true; } catch { cant = mine; if (mine) document.exitFullscreen?.().catch(() => {}); return; } } locked = true; };
    // Browsers only allow it right after a touch. The touch that opened the game mostly still counts.
    void go(); const once = () => void go(); addEventListener("pointerup", once, { once: true }); return () => { off = true; removeEventListener("pointerup", once); };
  }, [want, w === "turned"]);
  useEffect(() => { if (want) return free; }, [want]);
  return w;
}
