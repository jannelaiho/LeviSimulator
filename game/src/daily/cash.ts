/**
 * (dailycash) The daily allowance: once per Helsinki calendar day (./clock.ts, the daily challenges' day) the first
 * calm moment in the game pays DAILY_CASH, plus DAILY_CASH_STEP per day of the daily-challenge streak (./book.ts,
 * days in a row with all three done), DAILY_CASH_MAX at most. Pure: no DOM; ./index.ts pays and stores it.
 *
 * Stored twice, both only ever moving forward (a clock set back never pays again):
 *  - on the character's state (s.dailyCash, saved with the money it paid, so a reload never pays twice);
 *  - per device (localStorage "levisim.dailycash.v1", like the daily book), so switching slots can't farm it.
 */
export const DAILY_CASH = 500;
export const DAILY_CASH_STEP = 100;
export const DAILY_CASH_MAX = 1000;

export interface CashRec {
  /** the highest day paid */
  top: number;
  /** what that day paid and the streak day it showed (for the phone) */
  amt: number;
  n: number;
}

export function cleanCash(x: unknown): CashRec {
  const r = (x && typeof x === "object" ? x : {}) as Partial<CashRec>;
  const num = (v: unknown, def: number) => (typeof v === "number" && Number.isFinite(v) ? v : def);
  return { top: num(r.top, -1), amt: num(r.amt, 0), n: num(r.n, 1) };
}

/** the allowance for a streak of `streak` finished days before today */
export const cashFor = (streak: number): number => Math.min(DAILY_CASH_MAX, DAILY_CASH + DAILY_CASH_STEP * Math.max(0, Math.floor(streak)));

/** "Daily allowance: €600 (day 2)"; day 1 has no "(day 1)" */
export const cashLine = (amt: number, n: number): string => `Daily allowance: €${amt}${n > 1 ? ` (day ${n})` : ""}`;

/** pay today? only for a day after both records (the device's and the character's) */
export const cashDue = (day: number, dev: CashRec, char: CashRec | null): boolean => Number.isFinite(day) && day > dev.top && day > (char?.top ?? -1);
