/**
 * (daily) The challenge day: the calendar date in Helsinki (Europe/Helsinki, the game's own time zone), so
 * everybody gets the same three on the same day wherever they play, and the reset is midnight in Lapland.
 * Pure: no DOM. Falls back to a fixed UTC+2 if the browser has no time zone data.
 */
const TZ = "Europe/Helsinki";
const DAY_MS = 86_400_000;
let fmt: Intl.DateTimeFormat | null = null;
try {
  fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  });
} catch {
  fmt = null;
}

/** wall clock in Helsinki: y, m (1-12), d, and ms since local midnight */
export function helsinki(ms: number): { y: number; m: number; d: number; ofDay: number } {
  if (fmt) {
    const p: Record<string, number> = {};
    for (const x of fmt.formatToParts(new Date(ms))) if (x.type !== "literal") p[x.type] = Number(x.value);
    if (p.year && p.month && p.day)
      return { y: p.year, m: p.month, d: p.day, ofDay: (((p.hour % 24) * 60 + p.minute) * 60 + p.second) * 1000 + (((ms % 1000) + 1000) % 1000) };
  }
  const t = new Date(ms + 2 * 3600_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), ofDay: ms + 2 * 3600_000 - Math.floor((ms + 2 * 3600_000) / DAY_MS) * DAY_MS };
}

/** day number (days since 1970-01-01 of the Helsinki date) */
export function dayOf(ms: number): number {
  const h = helsinki(ms);
  return Math.round(Date.UTC(h.y, h.m - 1, h.d) / DAY_MS);
}

/** ms until the next Helsinki midnight */
export function msToReset(ms: number): number {
  return Math.max(1000, DAY_MS - helsinki(ms).ofDay);
}

/** "2026-12-05" */
export function dayLabel(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** "5 h 12 min", "12 min", "40 s" */
export function fmtLeft(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m >= 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
  if (m >= 1) return `${m} min`;
  return `${Math.max(1, Math.round(ms / 1000))} s`;
}
