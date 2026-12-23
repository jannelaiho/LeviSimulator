import type { Command, SimState } from "../sim";
import { inHand, type Equipped } from "../sim/equipped";
import { ladderClimbing } from "../sim/climb";
import { skisAway } from "../sim/skiStash";
import { carriedOf } from "../sim/stolenSkis";
import { actionById, current } from "./actions";

/** The phone's button above Jump: "skis" does what holding C does, "down" lays down what is in the hand or borrowed skis. */
export type Stow = "skis" | "down";

const eq: Equipped = { kind: "empty", id: null };

function canLayDown(s: SimState): boolean {
  const { kind } = inHand(s, null, eq);
  if (kind === "empty") return s.stats.hasSkis && !!s.drive?.skis;
  // the Hands button already puts an empty glass down
  return kind === "weapon" || (kind === "drink" && s.carry!.hand!.sips > 0);
}

export function stowOffer(s: SimState): Stow | null {
  if (s.player.mode !== "walk" || s.interior || s.blackout || ladderClimbing(s)) return null;
  const c = carriedOf(s) || (s.stats.hasSkis && !skisAway(s)) ? current("C", s) : null;
  if (c?.id === "skis" && c.holdLabel?.(s)) return "skis";
  return canLayDown(s) ? "down" : null;
}

export function stow(s: SimState, commands: Command[]): void {
  const what = stowOffer(s);
  if (what === "skis") actionById("skis")?.hold?.(s, commands);
  else if (what === "down") commands.push({ type: "carry", cmd: { a: "drop", put: true } });
}
