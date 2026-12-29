import { isInt } from "../net/checks.ts";
import { HELD_MAX, KEPT, KINDS, TRIES_MAX } from "./limits.ts";

/**
 * New Year's promises ride on the quest relay ("q" / "Q") with questId "promise"; old clients ignore it and old servers relay it.
 *   mark [kind, state, held, tries]   the promise I have on the board: what, how it stands, and how many seconds it lasted
 *   join []                           I just came: tell me yours
 */
export const PROMISE_QID = "promise";
export const TELL = "mark";
export const ASK = "join";

export function validPromise(op: string, data: readonly unknown[]): boolean {
  if (op === ASK) return data.length === 0;
  return (
    op === TELL &&
    data.length === 4 &&
    isInt(data[0], 0, KINDS.length - 1) &&
    isInt(data[1], 0, KEPT) &&
    isInt(data[2], 0, HELD_MAX) &&
    isInt(data[3], 1, TRIES_MAX)
  );
}
