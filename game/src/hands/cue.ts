import type { Body } from "../npc/common";

export interface HandCue {
  kind: "give" | "take" | "eat" | "drink" | "light" | "pickup" | "putdown";
  item: string;
  body?: Body | null;
  at?: { x: number; y?: number; z: number } | null;
  pocket?: boolean;
  carried?: boolean;
  /** It stands or leans: reached for upright. */
  stands?: boolean;
}

/** True once the hand is at the thing, or the move was cut short. */
export type Reached = () => boolean;

export const handCue: { fn: ((c: HandCue) => Reached | null) | null } = { fn: null };

export function cueHand(c: HandCue): Reached | null {
  return handCue.fn?.(c) ?? null;
}

export type BendFor = "glass" | "weapon" | "pocket";

/** Bends down for something on the ground; null when the player does not bend. */
export function cueBend(kind: "pickup" | "putdown", item: string, at: { x: number; y: number; z: number }, what: BendFor): Reached | null {
  return cueHand({ kind, item, at, carried: what === "glass", pocket: what === "pocket" });
}

/** Reaches for something that stands or leans, or stands it down; null when the player does not reach. */
export function cueReach(kind: "take" | "give", item: string, at: { x: number; y: number; z: number }): Reached | null {
  return cueHand({ kind, item, at, stands: true });
}
