import type { SimState } from "../sim/types";
import { PRIZE_EURO, PRIZE_FUN, ROOM_WON_KEY, WON_KEY } from "./rules";
import type { PikeCommand } from "./simTypes";
export type { PikeCommand } from "./simTypes";

export function applyPikeCommand(s: SimState, cmd: PikeCommand): void {
  s.stats.money += PRIZE_EURO;
  s.stats.fun += PRIZE_FUN;
  s.claims ??= {};
  s.claims[WON_KEY] = String(Math.floor(s.time / 1440) + 1);
  if (cmd.room) s.claims[ROOM_WON_KEY] = cmd.room;
}
