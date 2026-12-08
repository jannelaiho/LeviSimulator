/**
 * One call for code outside the hands feature to show a hand-over the sim does not hint at itself: the social menu
 * handing an NPC your drink, a bummed cigarette, a tonttu's gift. A no-op until src/hands/hands.feature.ts is mounted.
 * The game state has already changed when this is called; the animation is only what is seen.
 */
import type { Body } from "../npc/common";

export interface HandCue {
  /** what the player does */
  kind: "give" | "take" | "eat" | "drink" | "light";
  /** an item id, a found thing, or a hand-over kind: "cig", "pack", "eur", "gift", "coal" (src/hands/timing.ts vesselOf) */
  item: string;
  /** the NPC on the other side: it turns to the player and does the other half */
  body?: Body | null;
  /** or just a place to face (someone the crowd code does not pose) */
  at?: { x: number; z: number } | null;
  /** take: it ends up in a pocket (else in the hand) */
  pocket?: boolean;
  /** it is (or was, a moment ago) the drink carried in the right hand: drawn as that cup */
  carried?: boolean;
}

export const handCue: { fn: ((c: HandCue) => void) | null } = { fn: null };

export function cueHand(c: HandCue): void {
  handCue.fn?.(c);
}
