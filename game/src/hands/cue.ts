/**
 * One call for code outside the hands feature to show a hand-over the sim does not hint at itself: the social menu
 * handing an NPC your drink, a bummed cigarette, a tonttu's gift. A no-op until src/hands/hands.feature.ts is mounted.
 * The game state has already changed when this is called; the animation is only what is seen.
 */
import type { Body } from "../npc/common";

export interface HandCue {
  kind: "give" | "take" | "eat" | "drink" | "light";
  item: string;
  body?: Body | null;
  at?: { x: number; z: number } | null;
  pocket?: boolean;
  carried?: boolean;
}

export const handCue: { fn: ((c: HandCue) => void) | null } = { fn: null };

export function cueHand(c: HandCue): void {
  handCue.fn?.(c);
}
