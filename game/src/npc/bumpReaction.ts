import type { Body, FightMode } from "./common";

/** An accidental physical bump staggers an NPC without turning a minor nudge into a fight. */
export function bumpReaction(_body: Body): FightMode {
  return "flee";
}
