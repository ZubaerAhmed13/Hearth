// Asks members to play: a notification, and a message with a button in the chat with each of them.
import { filesApi, rpc } from "../lib/api";
import { sendDare } from "../lib/store";
import { INFO } from "./meta";
export async function dare(id: string, game: string, users: string[], at: number | null, cup?: string) {
  await rpc("game_call", { p_id: id, p_game: cup ? "tournament" : game, p_users: users, p_at: at ? new Date(at).toISOString() : null }); filesApi(`games/ping/${id}`, { method: "POST" }).catch(() => {});
  const when = at ? ` on ${new Date(at).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}` : "", name = INFO[game].name; await sendDare(users, cup ? `Join my ${name} tournament \u201c${cup.slice(0, 60)}\u201d${when}` : `Let's play ${name}${when}`, id, game, !!cup).catch((e) => console.warn("The message was not sent", e));
}
