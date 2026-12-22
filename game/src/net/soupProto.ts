import type { QuestData, WireState } from "./protocol";
import { MODES } from "./protocol";

/**
 * On the quest relay: `mark []`, the pea soup I ate just gave me a push on my skis. Where, the others know from my last
 * state. Old clients ignore the id and old servers relay it.
 */
export const SOUP_QID = "peasoup";
const SKI = MODES.indexOf("ski");

export const validSoupCall = (op: string, d: readonly unknown[]): boolean => op === "mark" && d.length === 0;

export function validSoup(op: string, d: QuestData, s: WireState | null): boolean {
  return validSoupCall(op, d) && !!s && !s[11] && s[4] === SKI;
}
