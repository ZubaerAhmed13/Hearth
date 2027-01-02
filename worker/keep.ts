// Which copies stay? The last seven, and before that one for each week. Nothing stays longer than four weeks, except the two newest.
const DAY = 86_400_000;
export type Old = { id: string; at: number; small: number };
/** Gets the copies, newest first, and says which ones may go. If the newest has lost much, the earlier ones wait out their four weeks. */
export function surplus(l: Old[], now: number): string[] {
  const weeks = new Set<number>(), shrunk = l.slice(0, 7).some((c) => c.small), go: string[] = [];
  l.forEach((c, i) => {
    if (i < 2) return; if (now - c.at > 28 * DAY) return void go.push(c.id); if (i < 7 || shrunk) return;
    const w = Math.floor(c.at / (7 * DAY)); if (weeks.has(w)) go.push(c.id); else weeks.add(w);
  });
  return go;
}
