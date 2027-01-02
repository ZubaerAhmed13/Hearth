import { chess } from "./chess"; import { checkers } from "./checkers"; import { four } from "./four"; import { go } from "./go"; import { backgammon } from "./backgammon"; import { sea } from "./sea"; import { ludo } from "./ludo"; import { dominoes } from "./dominoes"; import { poker } from "./poker"; import { sparks } from "./sparks"; import { dragon } from "./dragon"; import { bazaar } from "./bazaar"; import { pool } from "./pool"; import { carrom } from "./carrom"; import { bowling } from "./bowling";
import type { Rules } from "./types";
export const GAMES: Record<string, Rules> = { chess, checkers, four, go, backgammon, sea, ludo, dominoes, poker, sparks, dragon, bazaar, pool, carrom, bowling };
export type { Level, Opt, Over, Rnd, Rules } from "./types";
