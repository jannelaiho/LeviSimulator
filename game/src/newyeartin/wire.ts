import { isInt } from "../net/checks.ts";
import type { WireState } from "../net/protocol";
import { SEED_MAX } from "./limits.ts";

/**
 * New Year's tin rides on the quest relay ("q" / "Q") with questId "tin"; old clients ignore it and old servers relay it.
 *   open [seed]   I hold a tin horseshoe over the fire; the seed says what comes of it
 *   done [seed]   I tipped it into the bucket
 *   leave []      I walked off with it still in the ladle
 */
export const TIN_QID = "tin";

export function validTin(op: string, data: readonly unknown[]): boolean {
  if (op === "leave") return data.length === 0;
  return (op === "open" || op === "done") && data.length === 1 && isInt(data[0], 0, SEED_MAX);
}

export const mayTin = (op: string, data: readonly unknown[], sender: WireState | null): boolean => validTin(op, data) && !!sender && !sender[11];
