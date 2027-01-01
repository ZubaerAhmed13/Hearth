// The computer thinks here, so the board never stutters.
import { GAMES } from "./index";
onmessage = (e: MessageEvent<{ k: number; game: string; s: any; seat: number; level: 1 | 2 | 3 }>) => { const { k, game, s, seat, level } = e.data, g = GAMES[game]; try { postMessage({ k, m: g.bot(g.view ? g.view(s, seat) : s, seat, level, Math.random) }); } catch (err) { postMessage({ k, error: String(err) }); } };
