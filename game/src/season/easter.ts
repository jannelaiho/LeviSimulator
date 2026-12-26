const DAY_MS = 86_400_000;
const PALM_SUNDAY = -7;
const GOOD_FRIDAY = -2;
const HOLY_SATURDAY = -1;
const EASTER_MONDAY = 1;

export type EasterDay = "palm" | "weekend" | null;

/** Easter Sunday of the Gregorian calendar (the anonymous "Meeus" rule), as UTC midnight. */
export function easterSunday(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const m = Math.floor((a + 11 * d + 22 * e) / 451);
  const n = d + e - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

const fromEaster = (year: number, month: number, day: number): number => Math.round((Date.UTC(year, month - 1, day) - easterSunday(year)) / DAY_MS);

export const isHolySaturday = (year: number, month: number, day: number): boolean => fromEaster(year, month, day) === HOLY_SATURDAY;

export function easterDay(year: number, month: number, day: number): EasterDay {
  const from = fromEaster(year, month, day);
  if (from === PALM_SUNDAY) return "palm";
  return from >= GOOD_FRIDAY && from <= EASTER_MONDAY ? "weekend" : null;
}
