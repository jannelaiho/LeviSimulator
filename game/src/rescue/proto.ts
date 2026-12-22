import type { WireState } from "../net/protocol";

/**
 * A shared injured skier rides on the quest relay with quest id "rescue". `day` is the world day of the happening; `step` goes up
 * by one each time somebody takes the skier or lets them go, so the later step is always the true one:
 *   open  [day, step, ageDs, xDm, zDm, caller]  that player called the ski patrol this long ago for the skier lying at x, z;
 *                                             once the caller has fallen silent the others say it for them
 *   prog  [day, step, ageDs, xDm, zDm]   I have had the skier on my sled this long
 *   leave [day, step, ageDs, xDm, zDm, sure]  the skier was let go this long ago and lies at x, z; sure = 1 when their driver
 *                                             said so, 0 when the driver fell silent and the place is where they were last seen
 *   mark  [day, step, ask]               I calmed the skier when they asked for the nth time
 *   done  [day, step, lead]              the skier is safe; lead = the player who saw to it, 0 when not known
 * Old servers relay these unchecked, so a client runs validRescue on what it hears too.
 */
export const RESCUE_QID = "rescue";
export type RescueOp = "open" | "prog" | "leave" | "mark" | "done";

const MAX_ID = 1e7;
const MAX_STEP = 9999;
const MAX_AGE_DS = 72_000;
const MAX_ASK = 1000;
const MAX_POS_DM = 1e6;
/** the sled follows a few metres behind its driver, whose last known position may be a moment old */
const SLED_RANGE_CM = 6000;

export function validRescue(op: string, d: readonly unknown[], s?: WireState | null): boolean {
  const n = (i: number, lo: number, hi: number): boolean => Number.isInteger(d[i]) && (d[i] as number) >= lo && (d[i] as number) <= hi;
  // validQuest clamps at 1e7, so a clamped number names no day
  if (!n(0, 0, MAX_ID - 1) || !n(1, 0, MAX_STEP)) return false;
  if (op === "mark") return d.length === 3 && n(2, 0, MAX_ASK);
  if (op === "done") return d.length === 3 && n(2, 0, MAX_ID - 1);
  if (op !== "open" && op !== "prog" && op !== "leave") return false;
  if (d.length !== (op === "prog" ? 5 : 6) || (op === "leave" && !n(5, 0, 1)) || (op === "open" && !n(5, 1, MAX_ID - 1))) return false;
  if (!n(1, 1, MAX_STEP) || !n(2, 0, MAX_AGE_DS) || !n(3, -MAX_POS_DM, MAX_POS_DM) || !n(4, -MAX_POS_DM, MAX_POS_DM)) return false;
  if (op !== "prog" || s === undefined) return true;
  return !!s && !s[11] && Math.hypot((d[3] as number) * 10 - s[0], (d[4] as number) * 10 - s[2]) <= SLED_RANGE_CM;
}
