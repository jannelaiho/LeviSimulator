import type { QuestData, WireState } from "./protocol";
import { MODES } from "./protocol";

/**
 * On the quest relay: `mark []`, I sounded the horn of the vehicle I drive. Where and what it is, the others know from
 * my last state. Old clients ignore the id and old servers relay it.
 */
export const HORN_QID = "horn";
const DRIVE = MODES.indexOf("drive");

export const validHornCall = (op: string, d: readonly unknown[]): boolean => op === "mark" && d.length === 0;

export function validHorn(op: string, d: QuestData, s: WireState | null): boolean {
  return validHornCall(op, d) && !!s && !s[11] && s[4] === DRIVE && s[9] > 0;
}
