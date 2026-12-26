// three modules do not import each other. carry.ts re-exports all of it.
import type { HandItem } from "../hands/timing";
import type { CarryState, HandHintKind } from "./carryTypes";
import type { SimState } from "./types";

export const DRAGS = 7;
export const BURN_S = 150;
/** How far ahead the hand of someone who bends down reaches the ground. */
export const PUT_M = 0.58;

export type { HandHintKind, HandHints } from "./carryTypes";
export const HAND_RING = 4;

export function noteHand(s: SimState, kind: HandHintKind, item: HandItem): void {
  const h = (carryOf(s).act ??= { seq: 0, ring: [] });
  h.seq++;
  h.ring[h.seq % HAND_RING] = `${kind}:${item}`;
}

export function carryOf(s: SimState): CarryState {
  if (!s.carry) {
    s.carry = {
      hand: null,
      smoke: null,
      cigs: 0,
      ground: [],
      nextId: 1,
      sipT: 0,
      dragT: 0,
      sipSeq: 0,
      dragSeq: 0,
      lightSeq: 0,
      litSeq: 0,
      coughSeq: 0,
      spillSeq: 0,
      fly: null,
      spillCd: 0,
      emptyT: 0,
    };
  }
  return s.carry;
}
