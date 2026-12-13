/** Bear bait: the numbers and the pure decisions (src/bait/bait.feature.ts does the placing and drawing). */

export const BAIT_PRICE = 12;
export const BAIT_MAX = 3;
/** seconds after hanging it until a bear is due: a bear needs time to smell it */
export const ARRIVE_S: readonly [number, number] = [60, 150];
/** an uneaten bait is gone after this many seconds */
export const BAIT_LIFE_S = 720;
/** the bear only comes while the player is this close, so it is not wasted on nobody */
export const COME_RANGE = 300;
/** where the bear starts, from the bait, in metres */
export const START_DIST: readonly [number, number] = [90, 130];
/** how long a bear eats at the bait, in seconds */
export const FEED_S = 50;
/** a feeding bear is wary only this close; otherwise bears notice at 40 m */
export const FEED_NOTICE = 22;
export const FEED_AT = 5;

export interface BaitSpot {
  x: number;
  z: number;
  /** seconds since it was hung */
  age: number;
  /** when a bear is due, in seconds since it was hung */
  due: number;
  /** a bear has been sent */
  sent: boolean;
}

export type BaitStep = "wait" | "send" | "expire";

/** What a bait does this frame: wait, send its bear (due, someone close, no bear out) or rot away. */
export function baitStep(b: BaitSpot, playerDist: number, bearOut: boolean): BaitStep {
  if (b.age >= BAIT_LIFE_S) return "expire";
  if (!b.sent && b.age >= b.due && playerDist <= COME_RANGE && !bearOut) return "send";
  return "wait";
}

export function canCarryMore(n: number): boolean {
  return n < BAIT_MAX;
}
