import { place } from "../place/index.ts";
const TZ = place.timeZone;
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

export function dateOf(ms: number): string {
  const { y, m, d } = helsinki(ms);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function dayOf(ms: number): number {
  const h = helsinki(ms);
  return Math.round(Date.UTC(h.y, h.m - 1, h.d) / DAY_MS);
}

// performance.now() stands still while a device sleeps, so the server's date is kept against the wall clock
export class ServerWall {
  private ahead: number | null = null;

  /** `fresh`: just asked for, so it cannot be a message that waited while the device slept. */
  heard(serverMs: number, wall: number, fresh = false): void {
    const ahead = serverMs - wall;
    // a late message only looks behind; a device clock that was set forward is followed slowly
    this.ahead = fresh || this.ahead === null || ahead > this.ahead ? ahead : this.ahead + (ahead - this.ahead) * 0.01;
  }

  at(wall: number): number {
    return wall + (this.ahead ?? 0);
  }
}

/** Until the midnight that ends today, or a later one. A day is 23 or 25 hours long when the clocks change. */
export function msToMidnight(ms: number, daysLater = 0): number {
  const left = (1 + daysLater) * DAY_MS - helsinki(ms).ofDay;
  const at = helsinki(ms + left).ofDay;
  return left - (at > DAY_MS / 2 ? at - DAY_MS : at);
}

export const msToReset = (ms: number): number => Math.max(1000, msToMidnight(ms));

export function fmtLeft(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m >= 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
  if (m >= 1) return `${m} min`;
  return `${Math.max(1, Math.round(ms / 1000))} s`;
}
