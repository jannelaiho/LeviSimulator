import { MODES, type WireState } from "../net/protocol";
import { HOLD_S } from "./rules";

/**
 * A stopped chairlift on the quest relay:
 *   open [lift, leftDs]  the lift I ride stands still for this much longer; said again now and then for those who join
 *   done [lift]          it runs again before its time
 * Old clients ignore the id and old servers relay it unchecked, so a client runs validLiftStop on what it hears too.
 */
export const LIFTSTOP_QID = "liftstop";
const LIFT = MODES.indexOf("lift");
const MAX_LEFT_DS = HOLD_S * 10;

export function validLiftStop(op: string, d: readonly unknown[], s?: WireState | null): boolean {
  if (typeof d[0] !== "string" || !d[0]) return false;
  if (op === "open") {
    if (d.length !== 2 || !Number.isInteger(d[1]) || (d[1] as number) < 1 || (d[1] as number) > MAX_LEFT_DS) return false;
  } else if (op !== "done" || d.length !== 1) return false;
  return s === undefined || (!!s && !s[11] && s[4] === LIFT);
}
