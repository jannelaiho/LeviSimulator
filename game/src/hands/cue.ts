import type { Body } from "../npc/common";
import { BEND_GRIP_S } from "./timing";

export interface HandCue {
  kind: "give" | "take" | "eat" | "drink" | "light" | "pickup" | "putdown";
  item: string;
  body?: Body | null;
  at?: { x: number; z: number } | null;
  pocket?: boolean;
  carried?: boolean;
}

export const handCue: { fn: ((c: HandCue) => boolean) | null } = { fn: null };

export function cueHand(c: HandCue): boolean {
  return handCue.fn?.(c) ?? false;
}

/** Bends down for something on the ground. Seconds until the hand is there; 0 when the player does not bend. */
export function cueBend(kind: "pickup" | "putdown", item: string, at: { x: number; z: number }, carried = false): number {
  return cueHand({ kind, item, at, carried }) ? BEND_GRIP_S : 0;
}
