// Periods are real-date windows in Europe/Helsinki; offSeason (Jun 1 - Sep 30) keeps the kaamos winter, snow included.
import { place } from "../place/index.ts";
import pack from "../../../places/levi/seasons.json" with { type: "json" };
import { easterDay, type EasterDay, isHolySaturday } from "./easter";
import { dayStrength, summerTime, sunOn, type Sun } from "./solar";

export type SeasonId = "early" | "kaamos" | "advent" | "xmas" | "nye" | "skiweek" | "spring" | "vappu";

export interface Season {
  id: SeasonId;
  name: string;
  dateKey: string;
  month: number;
  day: number;
  hour: number;
  minute: number;
  offSeason: boolean;
  daylight: number;
  sun: Sun;
  crowd: number;
  snowCover: number;
  xmas: number;
  christmasEve: boolean;
  nuutti: boolean;
  firstSunrise: boolean;
  soupDay: boolean;
  easter: EasterDay;
  holySaturday: boolean;
}

const NAMES = pack.names as Record<SeasonId, string>;
const CROWD = pack.crowd as Record<SeasonId, number>;
const XMAS = pack.xmas as Partial<Record<SeasonId, number>>;

const fmtCache: { f: Intl.DateTimeFormat | null } = { f: null };
export function helsinkiParts(ms: number): { y: number; mo: number; d: number; h: number; mi: number } {
  try {
    if (!fmtCache.f)
      fmtCache.f = new Intl.DateTimeFormat("en-GB", {
        timeZone: place.timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
    const o: Record<string, number> = {};
    for (const p of fmtCache.f.formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
    return { y: o.year, mo: o.month, d: o.day, h: o.hour % 24, mi: o.minute };
  } catch {
    const g = new Date(ms + 2 * 3600_000);
    const mo = g.getUTCMonth() + 1;
    const dst = mo > 3 && mo < 11 ? 3600_000 : 0;
    const t = new Date(ms + 2 * 3600_000 + dst);
    return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes() };
  }
}

function inWindow(key: number, from: number[], to: number[]): boolean {
  const f = from[0] * 100 + from[1];
  const t = to[0] * 100 + to[1];
  return f <= t ? key >= f && key <= t : key >= f || key <= t;
}

function idOf(mo: number, d: number): { id: SeasonId; off: boolean } {
  const key = mo * 100 + d;
  for (const w of pack.windows) if (inWindow(key, w.from, w.to)) return { id: w.id as SeasonId, off: false };
  return { id: pack.offSeason.id as SeasonId, off: true };
}

const MELT: [number, number][] = [
  [5.8, 1],
  [6.3, 0.85],
  [6.77, 0.6],
  [7.1, 0.45],
  [7.6, 0.2],
  [7.97, 0.1],
];

export function meltCover(mo: number, d: number): number {
  const t = ((mo + 2) % 12) + (d - 1) / 31;
  if (t <= MELT[0][0] || t >= 8) return 1;
  for (let i = 1; i < MELT.length; i++) {
    const [t1, v1] = MELT[i];
    if (t <= t1) {
      const [t0, v0] = MELT[i - 1];
      return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return MELT[MELT.length - 1][1];
}

const MINUTE_MS = 60_000;

/** When the year changes in Finland, for a time from ten minutes before it to twenty after, else null. */
export function newYearNear(ms: number): number | null {
  const { mo, d, h, mi } = helsinkiParts(ms);
  const before = mo === 12 && d === 31 && h === 23 && mi >= 50;
  const after = mo === 1 && d === 1 && h === 0 && mi < 20;
  if (!before && !after) return null;
  return (Math.floor(ms / MINUTE_MS) + (before ? 60 - mi : -mi)) * MINUTE_MS;
}

const THURSDAY = 4;
const EASTER_CROWD = 1.35;

export function seasonAt(ms: number): Season {
  const p = helsinkiParts(ms);
  const { id, off } = idOf(p.mo, p.d);
  const sunAt = (y: number, mo: number, d: number) => sunOn(y, mo, d, summerTime(y, mo, d), place.latitude, place.longitude, place.zoneMeridian);
  const sun = sunAt(p.y, p.mo, p.d);
  const eve = new Date(Date.UTC(p.y, p.mo - 1, p.d - 1));
  const firstSunrise = sun.half > 0 && sunAt(eve.getUTCFullYear(), eve.getUTCMonth() + 1, eve.getUTCDate()).half === 0;
  const daylight = off ? 0 : dayStrength(sun);
  const easter = easterDay(p.y, p.mo, p.d);
  const crowd = easter === "weekend" ? EASTER_CROWD : CROWD[id];
  const snowCover = id === "early" ? (p.mo === 10 ? 0.3 : 0.3 + (p.d / 30) * 0.5) : meltCover(p.mo, p.d);
  const xmas = XMAS[id] ?? (id === "early" && p.mo === 11 && p.d >= 23 ? 0.3 : 0);
  const christmasEve = id === "xmas" && p.mo === 12 && p.d === 24;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    id,
    name: off ? pack.offSeason.name : christmasEve ? "Christmas Eve" : easter ? (easter === "palm" ? "Palm Sunday" : "Easter") : NAMES[id],
    dateKey: `${p.y}-${pad(p.mo)}-${pad(p.d)}`,
    month: p.mo,
    day: p.d,
    hour: p.h,
    minute: p.mi,
    offSeason: off,
    daylight,
    sun: off ? { noon: 12, half: 0, maxElev: -0.03 } : sun,
    crowd,
    snowCover,
    xmas,
    christmasEve,
    nuutti: p.mo === 1 && p.d === 13,
    firstSunrise,
    soupDay: new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay() === THURSDAY,
    easter,
    holySaturday: isHolySaturday(p.y, p.mo, p.d),
  };
}

export function parseDebugDate(s: string, nowMs = Date.now()): number | null {
  const m = /^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2})(?::(\d{2}))?)?$/.exec(s.trim());
  if (!m) return null;
  const y = m[1] ? Number(m[1]) : helsinkiParts(nowMs).y;
  const mo = Number(m[2]),
    d = Number(m[3]),
    h = Number(m[4] ?? 12),
    mi = Number(m[5] ?? 0);
  const off = mo > 3 && mo < 11 ? 3 : 2;
  return Date.UTC(y, mo - 1, d, h - off, mi);
}
