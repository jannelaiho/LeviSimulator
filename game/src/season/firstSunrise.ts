import type { Sun } from "./solar";

const CLEAR_FROM_H = 9.5;
const CLEAR_UNTIL_H = 14.5;
const CLEARING_H = 1;
const LOW_SUN_FADES_FROM_H = 1;
const LOW_SUN_ENDS_H = 4;

const DARKENS_THE_FELL = new Set(["storm", "whiteout"]);

/** How much of the sky belongs to the low sun of the shortest days, 0 to 1. The day's own strength takes over as `half`, half the day's length in hours, grows. */
export function lowSunShare(half: number): number {
  if (half <= 0) return 0;
  const k = Math.min(1, Math.max(0, (half - LOW_SUN_FADES_FROM_H) / (LOW_SUN_ENDS_H - LOW_SUN_FADES_FROM_H)));
  return 1 - k * k * (3 - 2 * k);
}

/** How far along its low path the sun has come over the horizon, 0 to 1, on a short day. */
export function sunEdge(hour: number, noon: number, half: number): number {
  if (half <= 0 || half >= LOW_SUN_ENDS_H) return 0;
  const x = (hour - noon) / half;
  return x <= -1 || x >= 1 ? 0 : 1 - x * x;
}

export const sunRises = (sun: Sun): number => sun.noon - sun.half;
export const sunSets = (sun: Sun): number => sun.noon + sun.half;

export function clearSkies(hour: number): number {
  const k = Math.min((hour - CLEAR_FROM_H) / CLEARING_H, (CLEAR_UNTIL_H - hour) / CLEARING_H);
  return Math.min(1, Math.max(0, k));
}

export const letsTheSunIn = (kind: string): boolean => !DARKENS_THE_FELL.has(kind);

export const clock = (hour: number): string => {
  const min = Math.round(hour * 60);
  return `${Math.floor(min / 60) % 24}:${String(min % 60).padStart(2, "0")}`;
};
