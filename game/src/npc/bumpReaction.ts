import type { FightMode } from "./common";

/** An accidental physical bump has no fight or flee follow-up. */
export function bumpReaction(): FightMode | null {
  return null;
}
