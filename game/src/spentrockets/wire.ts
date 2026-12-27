import { isInt } from "../net/checks.ts";
import type { WireState } from "../net/protocol";
import { ALL_GONE, DAY_MAX } from "./limits.ts";

/**
 * The spent rockets on the square ride on the quest relay ("q" / "Q") with questId "spentrockets"; old clients ignore it and old servers relay it.
 *   mark [day, gone]     I picked one up; `gone` has a bit for every piece I know is gone that morning
 *   pass [day]           I just came: which are gone?
 *   roster [day, gone]   the answer
 */
export const SPENT_QID = "spentrockets";

export function validSpent(op: string, data: readonly unknown[]): boolean {
  if (!isInt(data[0], 0, DAY_MAX)) return false;
  if (op === "pass") return data.length === 1;
  return (op === "mark" || op === "roster") && data.length === 2 && isInt(data[1], 1, ALL_GONE);
}

export const maySpent = (op: string, data: readonly unknown[], sender: WireState | null): boolean =>
  validSpent(op, data) && (op !== "mark" || (!!sender && !sender[11]));
