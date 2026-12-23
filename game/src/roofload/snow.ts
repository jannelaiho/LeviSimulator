import { hash01 } from "../npc/rng";
import type { RoofRecord } from "./simTypes";

export const HEAVY_DAYS = 2;
export const OVERDUE_DAYS = 7;
const ROUND_DAYS = OVERDUE_DAYS + 1;
const SPREAD_DAYS = 3;
const LEAST_M = 0.09;
const MORE_M = 0.1;

export const snowfall = (day: number): number => LEAST_M + MORE_M * hash01(day, 17, 5);

/** While no player has cleared a roof for a week someone else looks after it: each roof is cleared on its own day, so they differ in depth. */
const othersCleared = (roof: number, day: number): number => day - ((((day + roof * SPREAD_DAYS) % ROUND_DAYS) + ROUND_DAYS) % ROUND_DAYS);

export function snowAge(rec: RoofRecord | undefined, roof: number, part: number, day: number): number {
  const seen = rec?.days[part] ?? 0;
  if (seen > 0 && seen <= day + 1 && day - seen < OVERDUE_DAYS) return Math.max(0, day - seen);
  return day - othersCleared(roof, day);
}

export function snowDepth(age: number, day: number): number {
  let m = 0;
  for (let i = 0; i < age; i++) m += snowfall(day - i);
  return m;
}

export const isHeavy = (age: number): boolean => age >= HEAVY_DAYS;
export const isOverdue = (age: number): boolean => age >= OVERDUE_DAYS;
export const fellToday = (rec: RoofRecord | undefined, part: number, day: number): boolean => rec?.days[part] === day && (rec.fell[part] ?? 0) > 0;
