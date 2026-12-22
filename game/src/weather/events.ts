// 1 game minute = 2 real seconds (TIME_SCALE); times are world game minutes.
import { nightOf } from "../coldspot/rules";
import { hash01 } from "../npc/rng";
import type { SeasonId } from "../season/calendar";
import { clock, sunRises, sunSets } from "../season/firstSunrise";
import { sunDay } from "../season/sunDay";

export type WxKind = "blizzard" | "cold" | "bluebird";
export type WxPhase = "warning" | "on" | "easing" | "powder";

export interface WxEvent {
  kind: WxKind;
  day: number;
  warn: number;
  start: number;
  end: number;
  powderEnd: number;
}

const SALT = 0x5eed;
export const WARN_LEAD = 30;
export const RAMP = 25;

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
  if (day <= 1) return null;
  const r = hash01(day * 7919 + SALT, 1, SALT);
  const [pb, pc, pbb] = odds(season);
  const D = (day - 1) * 1440;
  if (r < pb) {
    const start = D + 10 * 60 + Math.floor(hash01(day, 2, SALT) * 16) * 15;
    const end = start + 180 + Math.floor(hash01(day, 3, SALT) * 5) * 30;
    return { kind: "blizzard", day, warn: start - WARN_LEAD, start, end, powderEnd: D + 1440 + 11 * 60 };
  }
  if (r < pb + pc) {
    return { kind: "cold", day, warn: D + 2 * 60, start: D + 3 * 60, end: D + 1440 + 2 * 60, powderEnd: 0 };
  }
  if (r < pb + pc + pbb) {
    return { kind: "bluebird", day, warn: D + 7 * 60, start: D + 8 * 60, end: D + 16 * 60, powderEnd: 0 };
  }
  return null;
}

export function eventOfDay(day: number, season: SeasonId | null): WxEvent | null {
  if (raw(day - 1, season)) return null;
  const ev = raw(day, season);
  return ev && ev.kind !== "cold" && sunDay.sun ? null : ev;
}

export function forcedEvent(kind: WxKind, now: number, lead = WARN_LEAD + 2): WxEvent {
  const start = now + lead;
  const day = Math.floor(now / 1440) + 1;
  if (kind === "blizzard") return { kind, day, warn: start - WARN_LEAD, start, end: start + 240, powderEnd: start + 240 + 600 };
  if (kind === "cold") return { kind, day, warn: now, start: now + 1, end: now + 1440, powderEnd: 0 };
  return { kind, day, warn: now, start: now + 1, end: now + 8 * 60, powderEnd: 0 };
}

const STILL_EVERY = 3;
export const STILL_FROM_H = 18;
const DUSK_MIN = 60;
const DAWN_H = 7;

/** The real sky over Levi is mostly overcast, so every third night clears whatever it does. `day` is the one it begins on. */
export const isStillNight = (day: number): boolean => day % STILL_EVERY === 0;

const sm = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** 1 while a still, clear night lasts, 0 on other nights and by day. */
export function stillNight(now: number): number {
  const night = nightOf(now);
  if (!isStillNight(night)) return 0;
  const dusk = (night - 1) * 1440 + STILL_FROM_H * 60 - DUSK_MIN;
  const dawn = night * 1440 + DAWN_H * 60;
  return sm((now - dusk) / DUSK_MIN) * (1 - sm((now - dawn) / 60));
}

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

export function baseTemp(now: number, season: SeasonId | null): number {
  const day = Math.floor(now / 1440) + 1;
  const h = (((now % 1440) + 1440) % 1440) / 60;
  const dayMean = -8 - hash01(day, 9, SALT) * 9;
  const diurnal = Math.cos(((h - 14) / 24) * Math.PI * 2) * 2.5;
  const shift = season === "spring" ? 10 : season === "vappu" ? 12 : season === "skiweek" ? 3 : season === "early" ? 4 : 0;
  const amp = season === "spring" || season === "vappu" ? 2.6 : 1;
  return dayMean + shift + diurnal * amp;
}

export const fmtTemp = (t: number) => `${Math.round(t) < 0 ? "−" : ""}${Math.abs(Math.round(t))} °C`;

export function forecastLine(day: number, season: SeasonId | null): string {
  const ev = eventOfDay(day, season);
  const D = (day - 1) * 1440;
  const { sun } = sunDay;
  if (sun) return `The sun is back: up ${clock(sunRises(sun))}–${clock(sunSets(sun))}, clear, seen from the top of the fell`;
  const prev = eventOfDay(day - 1, season);
  const t = fmtTemp(baseTemp(D + 13 * 60, season));
  const later = isStillNight(day) ? ", still and clear after dark" : "";
  if (ev?.kind === "blizzard") return `Blizzard ${hhmm(ev.start)}–${hhmm(ev.end)}, upper lifts closed, ${t}${later}`;
  if (ev?.kind === "cold") return "Cold snap −30 °C, clear, strong aurora tonight";
  if (ev?.kind === "bluebird") return `Bluebird day: sun ${hhmm(ev.start)}–${hhmm(ev.end)}, ${t}, bring sunglasses${later}`;
  if (prev?.kind === "blizzard") return `Fresh powder morning, calm, ${t}${later}`;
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
  return `${sky[0].toUpperCase()}${sky.slice(1)}, ${t}${later}`;
}
