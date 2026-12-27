import type { Season } from "../season/calendar";
import { realNewYearsEve } from "../season/realEve";

export interface NewYearNow {
  season: boolean;
  eve: boolean;
  firstDay: boolean;
  yearTurns: boolean;
}

export const SQUARE_M = 60;
const GAME_MIDNIGHT_MIN = 3;
const REAL_MIDNIGHT_MIN = 2;

export const noNewYear = (): NewYearNow => ({ season: false, eve: false, firstDay: false, yearTurns: false });

export function forgetNewYear(out: NewYearNow): void {
  out.season = out.eve = out.firstDay = out.yearTurns = false;
}

/** `realMin` is the real minutes until the year changes in Finland, null when it is not near. */
export function tellNewYear(out: NewYearNow, now: Pick<Season, "id" | "month" | "day" | "hour">, realMin: number | null): void {
  out.season = now.id === "nye";
  out.eve = out.season && realNewYearsEve(now);
  out.firstDay = now.month === 1 && now.day === 1;
  out.yearTurns = out.season && realMin !== null && realMin <= 0 && realMin > -REAL_MIDNIGHT_MIN;
}

export function gameMidnight(time: number): boolean {
  return ((time % 1440) + 1440) % 1440 < GAME_MIDNIGHT_MIN;
}
