import type { Season } from "../season/calendar";

export interface NewYearNow {
  season: boolean;
  eve: boolean;
  firstDay: boolean;
  yearTurns: boolean;
  tinRead: boolean;
}

export const SQUARE_M = 60;
const GAME_MIDNIGHT_MIN = 3;
const REAL_MIDNIGHT_MIN = 2;

export const noNewYear = (): NewYearNow => ({ season: false, eve: false, firstDay: false, yearTurns: false, tinRead: false });

const CLOCK_SLACK_MS = 60_000;

/** False while the season follows another date than the game's clock, as under a date in the address. */
export const ownClock = (seasonMs: number, clockMs: number): boolean => Math.abs(seasonMs - clockMs) < CLOCK_SLACK_MS;

export function forgetNewYear(out: NewYearNow): void {
  out.season = out.eve = out.firstDay = out.yearTurns = false;
}

/** `realMin` is the real minutes until the year changes in Finland, null when it is not near. */
export function tellNewYear(out: NewYearNow, { id, month, day, hour }: Pick<Season, "id" | "month" | "day" | "hour">, realMin: number | null): void {
  out.season = id === "nye";
  out.eve = out.season && ((month === 12 && day === 31 && hour >= 18) || (month === 1 && day === 1 && hour < 2));
  out.firstDay = month === 1 && day === 1;
  out.yearTurns = out.season && realMin !== null && realMin <= 0 && realMin > -REAL_MIDNIGHT_MIN;
}

export function gameMidnight(time: number): boolean {
  return ((time % 1440) + 1440) % 1440 < GAME_MIDNIGHT_MIN;
}
