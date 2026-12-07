/**
 * (season) Live season state: the calendar period for the shared wall clock (server clock online, Date.now()
 * offline), Europe/Helsinki dates. Updated from weatherFrame (render/weather.ts) a few times a second.
 *
 * Debug: URL ?date=2026-12-31T23:50 (Helsinki local), or window.__leviSeason.setDate("12-24") / .clear().
 * The debug date is an offset added to the wall clock, so it keeps running from the given moment.
 */
import { SEASON_ENABLED } from "../flags";
import { parseDebugDate, realNewYear, seasonAt, type Season } from "./calendar";

let offsetMs = 0;
let fromUrl = false;
/** ?season=off: the neutral default period (e2e tests run without seasonal content unless they opt in) */
let neutral = false;
let cur: Season = seasonAt(Date.now());
let lastWall = Date.now();
let checkT = 99;
const listeners: ((s: Season, prev: Season) => void)[] = [];

const DEFAULT: Season = {
  ...seasonAt(Date.UTC(2027, 0, 20, 10)),
  id: "kaamos",
  name: "Kaamos",
  offSeason: false,
  daylight: 0,
  crowd: 1,
  snowCover: 1,
  xmas: 0,
};

/** Current season period (the default kaamos when SEASON_ENABLED is false). */
export function season(): Season {
  if (!fromUrl) urlDate(Date.now()); // a ?date= override must hold from the very first schedule built
  return SEASON_ENABLED && !neutral ? cur : DEFAULT;
}

function urlDate(wallMs: number): void {
  fromUrl = true;
  if (typeof location === "undefined") return;
  const qs = new URLSearchParams(location.search);
  neutral = qs.get("season") === "off";
  const q = qs.get("date");
  const t = q ? parseDebugDate(q, wallMs) : null;
  if (t !== null) {
    offsetMs = t - wallMs;
    cur = seasonAt(wallMs + offsetMs);
  }
  if (typeof window !== "undefined" && (import.meta.env.DEV || location.search.includes("debug")))
    Object.assign(window, {
      __leviSeason: {
        get season() {
          return season();
        },
        get neutral() {
          return neutral;
        },
        set neutral(v: boolean) {
          neutral = v;
          checkT = 99;
        },
        setDate(s: string) {
          neutral = false;
          const t = parseDebugDate(s, lastWall);
          if (t !== null) {
            offsetMs = t - lastWall;
            checkT = 99;
          }
          return t !== null;
        },
        clear() {
          offsetMs = 0;
          checkT = 99;
        },
        get offsetMs() {
          return offsetMs;
        },
      },
    });
}
/** Wall clock (ms) the season is computed from, debug offset included. */
export function seasonWallMs(): number {
  return lastWall + offsetMs;
}
/** Bonus: the real New Year minutes (Helsinki) are on. */
export function isRealNewYear(): boolean {
  return SEASON_ENABLED && !neutral && realNewYear(lastWall + offsetMs);
}
/** Called when the period changes (decorations, schedules). */
export function onSeasonChange(fn: (s: Season, prev: Season) => void): void {
  listeners.push(fn);
}

/** Per frame (cheap: recomputes twice a second). `wallMs` = shared wall clock. */
export function seasonFrame(wallMs: number, dt: number): Season {
  lastWall = wallMs;
  if (!fromUrl) urlDate(wallMs);
  checkT += dt;
  if (checkT < 0.5) return season();
  checkT = 0;
  const next = seasonAt(wallMs + offsetMs);
  const prev = season();
  cur = next;
  const now = season();
  if (prev.id !== now.id || prev.xmas !== now.xmas) for (const f of listeners) f(now, prev);
  return season();
}
