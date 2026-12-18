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
