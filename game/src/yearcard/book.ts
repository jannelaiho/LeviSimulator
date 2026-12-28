import { isInt } from "../net/checks.ts";

const SUMS = { down: "km_down", xc: "km_xc", lifts: "lifts", falls: "crashes", fish: "fish", drinks: "drinks", arrests: "arrests" } as const;
const BESTS = { speed: "b:ski.speed", jump: "b:ski.jump" } as const;
export const KEPT: readonly string[] = [...Object.values(SUMS), ...Object.values(BESTS)];

/** The game's first year: whatever was counted before books were kept belongs to it. */
export const FIRST_YEAR = 2026;

export type Counts = Record<string, number>;

/** The lifetime counters as they stood when each closed year ended; the open year `y` runs from the latest of them. */
export interface YearBook {
  y: number;
  ends: Record<string, Counts>;
  /** the latest year whose card has opened by itself */
  shown?: number;
}

const ENDS_KEPT = 3;

/** Distances in metres. A best that was not beaten this year is null: the counters do not say how close it came. */
export type Year = { y: number } & Record<keyof typeof SUMS, number> & Record<keyof typeof BESTS, number | null>;

const isYear = (v: unknown): v is number => isInt(v, FIRST_YEAR, 9999);

function cleanCounts(v: unknown): Counts {
  const src = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: Counts = {};
  for (const k of KEPT) {
    const n = src[k];
    if (typeof n === "number" && Number.isFinite(n) && n > 0) out[k] = n;
  }
  return out;
}

/** A metric kept as a list of different things counts as many as the list is long. */
export function countsOf(c: { m: Record<string, number>; s: Record<string, string[]> }): Counts {
  const all: Record<string, unknown> = { ...c.m };
  for (const k of KEPT) if (Array.isArray(c.s[k])) all[k] = c.s[k].length;
  return cleanCounts(all);
}

export function cleanBook(v: unknown): YearBook {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof YearBook, unknown>>;
  if (!isYear(o.y)) return { y: FIRST_YEAR, ends: {} };
  const book: YearBook = { y: o.y, ends: {} };
  for (const [y, c] of Object.entries(o.ends && typeof o.ends === "object" ? o.ends : {}))
    if (isYear(Number(y)) && Number(y) < o.y) book.ends[y] = cleanCounts(c);
  if (isYear(o.shown)) book.shown = o.shown;
  return book;
}

const closedBefore = (book: YearBook, year: number): string[] =>
  Object.keys(book.ends)
    .filter((y) => Number(y) < year)
    .sort();

/** Goes back as well: a device clock that was ahead closed years that have not ended, and putting it right opens them again. */
export function turnTo(book: YearBook, year: number, now: Counts): YearBook {
  if (year === book.y) return book;
  const all: YearBook = year > book.y ? { ...book, ends: { ...book.ends, [book.y]: now } } : book;
  const ends = Object.fromEntries(
    closedBefore(all, year)
      .slice(-ENDS_KEPT)
      .map((y) => [y, all.ends[y]]),
  );
  const turned: YearBook = { ...book, y: year, ends };
  if (turned.shown !== undefined && turned.shown > year) delete turned.shown;
  return turned;
}

export function yearIn(book: YearBook, year: number, now: Counts): Year | null {
  const to = year === book.y ? now : book.ends[year];
  if (!to) return null;
  const before = closedBefore(book, year).at(-1);
  const from = before ? book.ends[before] : {};
  const sum = (k: string): number => Math.max(0, (to[k] ?? 0) - (from[k] ?? 0));
  const best = (k: string): number | null => ((to[k] ?? 0) > (from[k] ?? 0) ? to[k] : null);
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
