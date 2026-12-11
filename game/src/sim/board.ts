/**
 * Riding a snowboard: whether the player's gear is a board, and how a board handles differently from skis.
 * Plain TS over SimState (no three.js).
 *
 *  - Your own board is a whole-trip rental like downhill skis (sim/skiHire.ts): stats.board marks the pair you own as
 *    a board. A "borrowed" pair (drive.skis) wins over your own while you carry it, so a stolen board is a board and
 *    stolen skis are skis.
 *  - Handling: a board floats in deep snow where skis bog down, is slow to push along on the flat with one foot out
 *    of the binding, and S scrubs speed in a heel-side skid that bites harder than a snowplough.
 */
import type { SimState, Stats } from "./types";
import { SNOWBOARD_ENABLED } from "../flags";

/** Off-piste rolling friction on a board, against 0.12 for skis. */
export const BOARD_POWDER_MU = 0.07;
/** One-footed skating is weaker than double poling. */
export const BOARD_PUSH = 0.6;
/** Friction added by S on a board (a snowplough adds 0.35). */
export const BOARD_SKID_MU = 0.45;

/** The player's own pair, ignoring a "borrowed" one. */
export const ownsBoard = (st: Stats): boolean => SNOWBOARD_ENABLED && st.hasSkis && !!st.board && !st.xcSkis;

/** Whether the gear on (or over the shoulder of) the player is a snowboard. */
export function onBoard(s: SimState): boolean {
  const stolen = s.drive?.skis;
  if (stolen) return stolen.kind === "board";
  return ownsBoard(s.stats);
}
