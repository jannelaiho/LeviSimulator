/**
 * (wx) Weather events: blizzard, cold snap (−30 °C), bluebird day, and the fresh-powder morning after a blizzard.
 *
 * Pure and deterministic: a function of the shared world day (the same day number the happenings use: the world
 * clock online, the trip clock offline) and the season period (real date, Europe/Helsinki). Every client in a
 * room computes the same events at the same instant, no network traffic.
 *
 * Times are world game minutes (day d starts at (d - 1) * 1440). 1 game minute = 1 real second, so a game day is
 * 24 real minutes.
 *
 * Frequency: about 3 game days in 10 have an event (≈ one every 80 real minutes, so a 45-minute session sees one
 * about half the time). A day directly after an event day never gets one (no two extreme events back to back);
 * the fresh-powder morning after a blizzard is part of the blizzard, not a separate event.
 */
import { hash01 } from "../npc/rng";
import type { SeasonId } from "../season/calendar";

export type WxKind = "blizzard" | "cold" | "bluebird";
export type WxPhase = "warning" | "on" | "easing" | "powder";

export interface WxEvent {
  kind: WxKind;
  /** world day (1-based) */
  day: number;
  /** world minutes: lift warning (blizzard), start, end of the main event */
  warn: number;
  start: number;
  end: number;
  /** blizzard: deep snow on the pistes until this time (next morning, when the groomers are done) */
  powderEnd: number;
}

const SALT = 0x5eed;
/** Lift warning lead (game minutes): "closing in 30", "closing in 10", closed. */
export const WARN_LEAD = 30;
/** Ramp in / out (game minutes). */
export const RAMP = 25;

/** Odds per season (blizzard, cold, bluebird). */
function odds(season: SeasonId | null): [number, number, number] {
  switch (season) {
    case "spring":
    case "vappu":
      return [0.08, 0, 0.22];
    case "skiweek":
      return [0.1, 0.06, 0.14];
    case "early":
      return [0.1, 0.05, 0.04];
    default:
      return [0.13, 0.11, 0.07];
  }
}

function raw(day: number, season: SeasonId | null): WxEvent | null {
  if (day <= 1) return null; // a calm first day for a fresh offline trip
  const r = hash01(day * 7919 + SALT, 1, SALT);
  const [pb, pc, pbb] = odds(season);
  const D = (day - 1) * 1440;
  if (r < pb) {
    const start = D + 10 * 60 + Math.floor(hash01(day, 2, SALT) * 16) * 15; // 10:00 .. 13:45
    const end = start + 180 + Math.floor(hash01(day, 3, SALT) * 5) * 30; // 3 .. 5 game hours
    return { kind: "blizzard", day, warn: start - WARN_LEAD, start, end, powderEnd: D + 1440 + 11 * 60 };
  }
  if (r < pb + pc) {
    // the whole day, from the small hours to the next small hours
    return { kind: "cold", day, warn: D + 2 * 60, start: D + 3 * 60, end: D + 1440 + 2 * 60, powderEnd: 0 };
  }
  if (r < pb + pc + pbb) {
    return { kind: "bluebird", day, warn: D + 7 * 60, start: D + 8 * 60, end: D + 16 * 60, powderEnd: 0 };
  }
  return null;
}

/** The event of world day `day` (null when the day is ordinary). Never two event days in a row. */
export function eventOfDay(day: number, season: SeasonId | null): WxEvent | null {
  if (raw(day - 1, season)) return null;
  return raw(day, season);
}

/** Debug override (window.__leviWx.force): an event starting `lead` minutes from `now`. */
export function forcedEvent(kind: WxKind, now: number, lead = WARN_LEAD + 2): WxEvent {
  const start = now + lead;
  const day = Math.floor(now / 1440) + 1;
  if (kind === "blizzard") return { kind, day, warn: start - WARN_LEAD, start, end: start + 240, powderEnd: start + 240 + 600 };
  if (kind === "cold") return { kind, day, warn: now, start: now + 1, end: now + 1440, powderEnd: 0 };
  return { kind, day, warn: now, start: now + 1, end: now + 8 * 60, powderEnd: 0 };
}

const sm = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Event live at world minute `now` (yesterday's blizzard still counts during its powder morning). */
export function eventAt(now: number, season: SeasonId | null, forced: WxEvent | null = null): { ev: WxEvent; phase: WxPhase; k: number } | null {
  const day = Math.floor(now / 1440) + 1;
  const cands = forced ? [forced] : [eventOfDay(day, season), eventOfDay(day - 1, season)];
  for (const ev of cands) {
    if (!ev) continue;
    if (now >= ev.warn && now < ev.start) return { ev, phase: "warning", k: 0 };
    if (now >= ev.start && now < ev.end) {
      const k = sm((now - ev.start) / RAMP) * sm((ev.end - now) / RAMP);
      return { ev, phase: now > ev.end - RAMP ? "easing" : "on", k };
    }
    if (ev.kind === "blizzard" && now >= ev.end && now < ev.powderEnd) return { ev, phase: "powder", k: 1 - sm((now - (ev.powderEnd - 60)) / 60) };
  }
  return null;
}

const hhmm = (m: number) => {
  const t = ((Math.floor(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

/** Baseline temperature (°C) for a world minute when no event is on: −6 .. −18, coldest before dawn. */
export function baseTemp(now: number, season: SeasonId | null): number {
  const day = Math.floor(now / 1440) + 1;
  const h = (((now % 1440) + 1440) % 1440) / 60;
  const dayMean = -8 - hash01(day, 9, SALT) * 9;
  const diurnal = Math.cos(((h - 14) / 24) * Math.PI * 2) * 2.5;
  const shift = season === "spring" ? 10 : season === "vappu" ? 12 : season === "skiweek" ? 3 : season === "early" ? 4 : 0;
  const amp = season === "spring" || season === "vappu" ? 2.6 : 1; // spring: warm afternoons, frozen mornings
  return dayMean + shift + diurnal * amp;
}

/** "−12 °C" (a real minus sign) */
export const fmtTemp = (t: number) => `${Math.round(t) < 0 ? "−" : ""}${Math.abs(Math.round(t))} °C`;

/** One-line forecast for a world day. */
export function forecastLine(day: number, season: SeasonId | null): string {
  const ev = eventOfDay(day, season);
  const D = (day - 1) * 1440;
  const prev = eventOfDay(day - 1, season);
  const t = fmtTemp(baseTemp(D + 13 * 60, season));
  if (ev?.kind === "blizzard") return `Blizzard ${hhmm(ev.start)}–${hhmm(ev.end)}, upper lifts closed, ${t}`;
  if (ev?.kind === "cold") return "Cold snap −30 °C, clear, strong aurora tonight";
  if (ev?.kind === "bluebird") return `Bluebird day: sun ${hhmm(ev.start)}–${hhmm(ev.end)}, ${t}, bring sunglasses`;
  if (prev?.kind === "blizzard") return `Fresh powder morning, calm, ${t}`;
  const r = hash01(day, 11, SALT);
  const sky =
    season === "spring" || season === "vappu"
      ? r < 0.5
        ? "sunny spells, slush after lunch"
        : "bright, icy morning"
      : r < 0.35
        ? "light snow"
        : r < 0.7
          ? "cloudy"
          : "clear spells";
  return `${sky[0].toUpperCase()}${sky.slice(1)}, ${t}`;
}
