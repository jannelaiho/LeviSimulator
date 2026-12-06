/**
 * (season) Real-date season calendar. Pure: a wall-clock time (ms since epoch) -> the season period.
 *
 * Time zone: Europe/Helsinki (Levi's own local time, EET/EEST). Online the wall clock is the server clock
 * (RemotePlayers.serverNow), offline Date.now(), so everyone in a room is in the same period at the same instant.
 *
 * Periods are generous real-date WINDOWS (weeks, never a single day or moment): their showpieces recur inside the
 * window on the shared GAME clock (a game day is 24 real minutes), so anyone who plays at any time during the window
 * sees them. Local dates, inclusive:
 *   early    Oct 1 – Nov 30      early season: thin snow, a few lifts only, fewer people (advent lights from Nov 23)
 *   advent   Dec 1 – Dec 17      kaamos look + Christmas: decorations, market, Joulupukki + elves, gift NPCs
 *   xmas     Dec 18 – Dec 26     Christmas week(s): the densest Christmas content (twice the Santa visits, more trees)
 *   nye      Dec 27 – Jan 6      New Year window: EVERY game midnight is New Year's Eve (crowds, countdown in bars,
 *                                fireworks over the village and the front slope); decorations still up. Bonus: real
 *                                midnight 31 Dec → 1 Jan (Helsinki) gets an extra-large show for whoever is there.
 *   kaamos   Jan 7 – Feb 14      midwinter, the default look (the sun is creeping back: a little daylight)
 *   skiweek  Feb 15 – Mar 15     Finnish ski-holiday weeks: crowds, longer days
 *   spring   Mar 16 – Apr 24     bright days, afternoon slush, icy mornings, terraces
 *   vappu    Apr 25 – May 5      May Day week: student caps, sima (small)
 *   spring   May 6 – May 31      late spring skiing
 *   kaamos   Jun 1 – Sep 30      off-season: it is a ski game, so the game stays in the default winter period
 *                                (offSeason = true; the calendar resumes with "early" on Oct 1). Fireworks stay for
 *                                sale all year (the big shows only in the New Year window).
 */

export type SeasonId = "early" | "kaamos" | "advent" | "xmas" | "nye" | "skiweek" | "spring" | "vappu";

export interface Season {
  id: SeasonId;
  name: string;
  /** Helsinki local date "YYYY-MM-DD" */
  dateKey: string;
  /** Helsinki local month (1..12), day, hour (0..23), minute */
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** true in summer, when the game keeps its winter default */
  offSeason: boolean;
  /** extra daylight 0 (polar night) .. 1 (spring: sun all day) */
  daylight: number;
  /** crowd multiplier for NPC skiers / pedestrians / bars */
  crowd: number;
  /** snow cover 0.3 (early season) .. 1 */
  snowCover: number;
  /** Christmas content: 0 none, 0.3 lights only, 0.6 decorations (New Year window), 0.75 advent (market, Santa), 1 densest */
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
/** Helsinki local calendar parts of a wall-clock time. */
export function helsinkiParts(ms: number): { y: number; mo: number; d: number; h: number; mi: number } {
  try {
    if (!fmtCache.f)
      fmtCache.f = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Helsinki",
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
    // no Intl time-zone data: approximate EET (+2) / EEST (+3, end of March .. end of October)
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
  return { id: "kaamos", off: true }; // June .. September: the game stays in winter
}

/** True during the real New Year minutes (Helsinki 23:50 Dec 31 .. 00:20 Jan 1): bonus extra-large show. */
export function realNewYear(ms: number): boolean {
  const p = helsinkiParts(ms);
  return (p.mo === 12 && p.d === 31 && p.h === 23 && p.mi >= 50) || (p.mo === 1 && p.d === 1 && p.h === 0 && p.mi < 20);
}

/** Season period at a wall-clock time (ms since epoch). */
export function seasonAt(ms: number): Season {
  const p = helsinkiParts(ms);
  const { id, off } = idOf(p.mo, p.d);
  // daylight: polar night in Dec / early Jan, then the sun comes back (Levi 67.8° N)
  let daylight = 0;
  if (p.mo === 1) daylight = Math.max(0, (p.d - 6) / 25) * 0.25;
  else if (p.mo === 2) daylight = 0.25 + (p.d / 28) * 0.25;
  else if (p.mo === 3) daylight = 0.5 + (p.d / 31) * 0.3;
  else if (p.mo === 4 || p.mo === 5) daylight = 0.85 + (p.mo === 5 ? 0.15 : 0);
  else if (p.mo === 10) daylight = 0.45 - (p.d / 31) * 0.2;
  else if (p.mo === 11) daylight = 0.25 - (p.d / 30) * 0.25;
  if (off) daylight = 0;
  const crowd = { early: 0.6, kaamos: 0.9, advent: 1.0, xmas: 1.25, nye: 1.35, skiweek: 1.4, spring: 1.05, vappu: 1.1 }[id];
  const snowCover = id === "early" ? (p.mo === 10 ? 0.3 : 0.3 + (p.d / 30) * 0.5) : 1;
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
    crowd,
    snowCover,
    xmas,
  };
}

/**
 * Parse a debug date: "2026-12-31", "2026-12-31T23:50", "12-24" (this year). Interpreted as Helsinki local time
 * (approximated as UTC+2 in winter, +3 in summer). Returns ms since epoch, or null.
 */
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
