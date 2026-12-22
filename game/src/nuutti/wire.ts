import type { WireState } from "../net/protocol";

/**
 * Goats on 13 January ride on the quest relay ("q" / "Q") with questId "nuutti"; old clients ignore it and old
 * servers relay it after validQuest, so PROTO stays 1.
 *   prog [worn]      I am out in the goat coat (1) or took it off (0); sent on a change, when somebody arrives, and every WORN_EVERY_S
 *   open [cabin]     a goat knocks at that cabin (index in CABINS); whoever is in one of its rooms hears it
 *   done [to]        I gave leftovers to the goat `to`
 */
export const NUUTTI_QID = "nuutti";
export const WORN_EVERY_S = 25;
export const WORN_KEEP_S = 60;
const CABINS_MAX = 31;

/** The room's stricter rule: only somebody outdoors can knock. */
export const mayNuutti = (op: string, data: readonly unknown[], sender: WireState | null): boolean =>
  validNuutti(op, data) && (op !== "open" || (!!sender && !sender[11]));

export function validNuutti(op: string, data: readonly unknown[]): boolean {
  const v = data[0];
  if (data.length !== 1 || typeof v !== "number" || !Number.isInteger(v)) return false;
  switch (op) {
    case "prog":
      return v === 0 || v === 1;
    case "open":
      return v >= 0 && v <= CABINS_MAX;
    case "done":
      return v >= 1 && v <= 1e7;
  }
  return false;
}
