export const DAILY_CASH = 600;
export const DAILY_CASH_STEP = 100;
export const DAILY_CASH_MAX = 1000;

export interface CashRec {
  top: number;
  amt: number;
  n: number;
}

export function cleanCash(x: unknown): CashRec {
  const r = (x && typeof x === "object" ? x : {}) as Partial<CashRec>;
  const num = (v: unknown, def: number) => (typeof v === "number" && Number.isFinite(v) ? v : def);
  return { top: num(r.top, -1), amt: num(r.amt, 0), n: num(r.n, 1) };
}

export const cashFor = (streak: number): number => Math.min(DAILY_CASH_MAX, DAILY_CASH + DAILY_CASH_STEP * Math.max(0, Math.floor(streak)));

export const cashLine = (amt: number, n: number): string => `Daily allowance: €${amt}${n > 1 ? ` (day ${n})` : ""}`;

export const cashDue = (day: number, dev: CashRec, char: CashRec | null): boolean => Number.isFinite(day) && day > dev.top && day > (char?.top ?? -1);
