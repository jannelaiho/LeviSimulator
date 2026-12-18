export const BAIT_PRICE = 12;
export const BAIT_MAX = 3;
export const ARRIVE_S: readonly [number, number] = [60, 150];
export const BAIT_LIFE_S = 720;
export const COME_RANGE = 130;
export const MAX_START_FROM_PLAYER = 360;
export const GIVE_UP_TRIES = 15;
export const START_DIST: readonly [number, number] = [90, 130];
export const FEED_S = 50;
export const FEED_NOTICE = 22;
export const FEED_AT = 5;

export interface BaitSpot {
  x: number;
  z: number;
  age: number;
  due: number;
  sent: boolean;
}

export type BaitStep = "wait" | "send" | "expire";

export function baitStep(b: BaitSpot, playerDist: number, bearOut: boolean): BaitStep {
  if (b.age >= BAIT_LIFE_S) return "expire";
  if (!b.sent && b.age >= b.due && playerDist <= COME_RANGE && !bearOut) return "send";
  return "wait";
}

export function canCarryMore(n: number): boolean {
  return n < BAIT_MAX;
}
