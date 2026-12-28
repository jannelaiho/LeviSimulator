import { isInt } from "../net/checks.ts";

const SUMS = { down: "km_down", xc: "km_xc", lifts: "lift_rides", falls: "crashes", fish: "fish", drinks: "drinks", arrests: "arrests" } as const;
const BESTS = { speed: "b:ski.speed", jump: "b:ski.jump" } as const;
const KEPT = [...Object.values(SUMS), ...Object.values(BESTS)];

/** The game's first year: whatever was counted before books were kept belongs to it. */
export const FIRST_YEAR = 2026;

export type Counts = Record<string, number>;

interface Closed {
  y: number;
  from: Counts;
  to: Counts;
}

/** The lifetime counters as they stood when the year began, and for the year before, also when it ended. */
export interface YearBook {
  y: number;
  from: Counts;
  last?: Closed;
  /** the latest year whose card has opened by itself */
  shown?: number;
}

/** Distances in metres. A best that was not beaten this year is null: the counters do not say how close it came. */
export type Year = { y: number } & Record<keyof typeof SUMS, number> & Record<keyof typeof BESTS, number | null>;

const isYear = (v: unknown): v is number => isInt(v, FIRST_YEAR, 9999);

export function countsOf(m: unknown): Counts {
  const src = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
  const out: Counts = {};
  for (const k of KEPT) {
    const v = src[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
  }
  return out;
}

export function cleanBook(v: unknown): YearBook {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof YearBook, unknown>>;
  if (!isYear(o.y)) return { y: FIRST_YEAR, from: {} };
  const book: YearBook = { y: o.y, from: countsOf(o.from) };
  const last = o.last as Partial<Closed> | undefined;
  if (last && typeof last === "object" && isYear(last.y)) book.last = { y: last.y, from: countsOf(last.from), to: countsOf(last.to) };
  if (isYear(o.shown)) book.shown = o.shown;
  return book;
}

export function turnTo(book: YearBook, year: number, now: Counts): YearBook {
  if (year > book.y) return { ...book, y: year, from: now, last: { y: book.y, from: book.from, to: now } };
  // a device clock that was ahead and has been put right
  if (book.last?.y === year) return { ...book, y: year, from: book.last.from, last: undefined };
  return book;
}

export function yearIn(book: YearBook, year: number, now: Counts): Year | null {
  const c = year === book.y ? { from: book.from, to: now } : book.last?.y === year ? book.last : null;
  if (!c) return null;
  const sum = (k: string): number => Math.max(0, (c.to[k] ?? 0) - (c.from[k] ?? 0));
  const best = (k: string): number | null => ((c.to[k] ?? 0) > (c.from[k] ?? 0) ? c.to[k] : null);
  return {
    y: year,
    down: sum(SUMS.down),
    xc: sum(SUMS.xc),
    lifts: sum(SUMS.lifts),
    falls: sum(SUMS.falls),
    fish: sum(SUMS.fish),
    drinks: sum(SUMS.drinks),
    arrests: sum(SUMS.arrests),
    speed: best(BESTS.speed),
    jump: best(BESTS.jump),
  };
}
