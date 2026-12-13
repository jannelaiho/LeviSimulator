/** The giant pike's prize: money and fun for the player who landed it first. */
import type { SimState } from "../sim/types";
import { PRIZE_EURO, PRIZE_FUN } from "./rules";

export type PikeCommand = { type: "pike"; kg: number };

export function applyPikeCommand(s: SimState, _cmd: PikeCommand): void {
  s.stats.money += PRIZE_EURO;
  s.stats.fun += PRIZE_FUN;
}
