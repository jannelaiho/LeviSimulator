import { hourOfDay } from "./state";
import type { SimState } from "./types";

export const NEXT_DAY_FROM_H = 18;

export function grantLiftPass(s: SimState): void {
  s.stats.hasLiftPass = true;
  s.stats.passNextDay = hourOfDay(s) >= NEXT_DAY_FROM_H || undefined;
}

export function takeLiftPass(s: SimState): void {
  s.stats.hasLiftPass = false;
  s.stats.passNextDay = undefined;
}

/** Midnight: true when the pass has just ended. */
export function passMidnight(s: SimState): boolean {
  if (!s.stats.hasLiftPass) return false;
  if (s.stats.passNextDay) {
    s.stats.passNextDay = undefined;
    return false;
  }
  takeLiftPass(s);
  return true;
}
