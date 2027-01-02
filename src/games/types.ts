// What every game has to answer. The same rules run on the server, which decides, and in the browser, which shows what is possible.
export type Rnd = () => number;
/** No winners means a draw. `why` is a short key that the screen turns into words. */
export type Over = { win: number[]; why: string };
export type Level = 1 | 2 | 3;
export type Opt = { key: string; name: string; values: [value: number, label: string][] };
export type Rules<S = any, M = any> = {
  id: string; min: number; max: number; opts?: Opt[];
  /** Some things are only for one player's eyes. */ hidden?: boolean;
  start(n: number, o: Record<number | string, number>, rnd: Rnd): S;
  /** Who may act now. */ turn(s: S): number[];
  list(s: S, seat: number): M[];
  /** Gives the new state, or throws when the move is not allowed. Never changes the old one. */
  play(s: S, seat: number, m: M, rnd: Rnd): S;
  over(s: S): Over | null;
  view?(s: S, seat: number | null): S;
  bot(s: S, seat: number, level: Level, rnd: Rnd): M;
  /** A moment to look at a result. After so many milliseconds the table goes on by itself. */ pause?(s: S): number;
  /** How long the last move takes to watch, in milliseconds. */ lasts?(s: S): number;
  /** Nobody can know what a move brings. */ luck?: boolean;
  /** Somebody gives up in a game of more than two. */
  quit?(s: S, seat: number): S;
};
export const bad = (why = "not_allowed"): never => { throw new Error(why); };
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const pick = <T,>(l: T[], rnd: Rnd): T => l[Math.floor(rnd() * l.length)];
export const shuffle = <T,>(l: T[], rnd: Rnd): T[] => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const die = (rnd: Rnd) => 1 + Math.floor(rnd() * 6);
