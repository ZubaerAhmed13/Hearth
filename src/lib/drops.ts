// Files that guests send: which links are open, and what came in.
import { useEffect, useState } from "react";
import { filesApi } from "./api";
export type Open = { id: string; code: string; note: string; until: number; room: number; most: number; got: number; files: number; pin: boolean; apps: boolean; busy: number };
export type Got = { id: string; name: string; size: number; mime: string; created: number; expires: number; from: string; fresh: boolean };
export type Drops = { open: Open[]; got: Got[] };

/** Links that are open and files that came in. Asks again while something can still arrive. */
export function useDrops() {
  const [d, setD] = useState<Drops | null>(null), load = () => filesApi<Drops>("drops").then(setD).catch(() => {}), soon = !!d?.open.length;
  useEffect(() => { void load(); const see = () => document.visibilityState === "visible" && void load(); document.addEventListener("visibilitychange", see); addEventListener("drop", load); return () => { document.removeEventListener("visibilitychange", see); removeEventListener("drop", load); }; }, []);
  useEffect(() => { if (!soon) return; const t = setInterval(() => document.visibilityState === "visible" && void load(), 30_000); return () => clearInterval(t); }, [soon]);
  return { d, load, fresh: d?.got.filter((g) => g.fresh).length ?? 0 };
}
