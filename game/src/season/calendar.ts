// Periods are real-date windows in Europe/Helsinki; offSeason (Jun 1 - Sep 30) falls back to the default kaamos look.
import { SNOW_SEASON_ENABLED } from "../flags.ts";
import { place } from "../place/index.ts";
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
}

const NAMES: Record<SeasonId, string> = {
  early: "Early season",
  kaamos: "Kaamos",
  advent: "Kaamos & Christmas lights",
  xmas: "Christmas weeks",
  nye: "New Year (every midnight)",
  skiweek: "Ski-holiday weeks",
  spring: "Spring skiing",
  vappu: "Vappu (May Day)",
};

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

function idOf(mo: number, d: number): { id: SeasonId; off: boolean } {
  if (mo === 12 && d >= 27) return { id: "nye", off: false };
  if (mo === 1 && d <= 6) return { id: "nye", off: false };
  if (mo === 12 && d >= 18) return { id: "xmas", off: false };
  if (mo === 12) return { id: "advent", off: false };
  if (mo === 1 || (mo === 2 && d <= 14)) return { id: "kaamos", off: false };
  if (mo === 2 || (mo === 3 && d <= 15)) return { id: "skiweek", off: false };
  if ((mo === 4 && d >= 25) || (mo === 5 && d <= 5)) return { id: "vappu", off: false };
  if (mo === 3 || mo === 4 || mo === 5) return { id: "spring", off: false };
  if (mo === 10 || mo === 11) return { id: "early", off: false };
  return { id: "kaamos", off: true };
}

const REGROW = 0.1;
const EARLY_START = 0.3;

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
  if (t > 8) return t >= 11 ? REGROW + (EARLY_START - REGROW) * (t - 11) : REGROW;
  if (t <= MELT[0][0]) return 1;
  for (let i = 1; i < MELT.length; i++) {
    const [t1, v1] = MELT[i];
    if (t <= t1) {
      const [t0, v0] = MELT[i - 1];
      return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return MELT[MELT.length - 1][1];
}

export function realNewYear(ms: number): boolean {
  const p = helsinkiParts(ms);
  return (p.mo === 12 && p.d === 31 && p.h === 23 && p.mi >= 50) || (p.mo === 1 && p.d === 1 && p.h === 0 && p.mi < 20);
}

export function seasonAt(ms: number): Season {
  const p = helsinkiParts(ms);
  const { id, off } = idOf(p.mo, p.d);
  const sun = sunOn(p.y, p.mo, p.d, summerTime(p.y, p.mo, p.d), place.latitude, place.longitude, place.zoneMeridian);
  const daylight = off ? 0 : dayStrength(sun);
  const crowd = { early: 0.6, kaamos: 0.9, advent: 1.0, xmas: 1.25, nye: 1.35, skiweek: 1.4, spring: 1.05, vappu: 1.1 }[id];
  const snowCover = id === "early" ? (p.mo === 10 ? 0.3 : 0.3 + (p.d / 30) * 0.5) : SNOW_SEASON_ENABLED ? meltCover(p.mo, p.d) : 1;
  const xmas = id === "xmas" ? 1 : id === "advent" ? 0.75 : id === "nye" ? 0.6 : id === "early" && p.mo === 11 && p.d >= 23 ? 0.3 : 0;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    id,
    name: off ? "Kaamos (off-season: the game keeps winter)" : NAMES[id],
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
