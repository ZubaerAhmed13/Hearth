// Every board, by the name of its game.
import type { ReactNode } from "react";
import { BackgammonBoard, type BoardP, CheckersBoard, ChessBoard, DominoesBoard, FourBoard, GoBoard, LudoBoard, SeaBoard } from "./boards";
import { CarromBoard } from "./CarromBoard"; import { PoolBoard } from "./PoolBoard"; import { BowlingBoard } from "./BowlingBoard";
import { BazaarBoard, DragonBoard, PokerBoard, SparksBoard } from "./cards";
export const BOARDS: Record<string, (p: BoardP<any>) => ReactNode> = { chess: ChessBoard, checkers: CheckersBoard, four: FourBoard, go: GoBoard, backgammon: BackgammonBoard, sea: SeaBoard, ludo: LudoBoard, dominoes: DominoesBoard, poker: PokerBoard, sparks: SparksBoard, dragon: DragonBoard, bazaar: BazaarBoard, pool: PoolBoard, carrom: CarromBoard, bowling: BowlingBoard };
