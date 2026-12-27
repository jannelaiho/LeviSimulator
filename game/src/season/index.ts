import { newYearNear, parseDebugDate, seasonAt, type Season } from "./calendar";
import { sunDay } from "./sunDay";

let offsetMs = 0;
let fromUrl = false;
let neutral = false;
let cur: Season = seasonAt(Date.now());
let told = cur;
let lastWall = Date.now();
let checkT = 99;
const listeners: ((s: Season, prev: Season) => void)[] = [];

const DEFAULT: Season = {
  ...seasonAt(Date.UTC(2027, 0, 20, 10)),
  id: "kaamos",
  name: "Kaamos",
  offSeason: false,
  daylight: 0,
  sun: { noon: 12, half: 0, maxElev: -0.03 },
  crowd: 1,
  snowCover: 1,
  xmas: 0,
  christmasEve: false,
  nuutti: false,
  firstSunrise: false,
  soupDay: false,
  easter: null,
  holySaturday: false,
};

function tellSunDay(): void {
  const now = neutral ? DEFAULT : cur;
  sunDay.sun = now.firstSunrise ? now.sun : null;
}

tellSunDay();

export function season(): Season {
  if (!fromUrl) urlDate(Date.now()); // a ?date= override must hold from the very first schedule built
  return neutral ? DEFAULT : cur;
}

function urlDate(wallMs: number): void {
  fromUrl = true;
  if (typeof location === "undefined") return;
  const qs = new URLSearchParams(location.search);
  const q = qs.get("date");
  const t = q ? parseDebugDate(q, wallMs) : null;
  // an explicit, valid date wins over season=off: asking for a day means asking for that day's season
  neutral = qs.get("season") === "off" && t === null;
  if (t !== null) {
    offsetMs = t - wallMs;
    cur = seasonAt(wallMs + offsetMs);
  }
  told = neutral ? DEFAULT : cur;
  tellSunDay();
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
export function seasonWallMs(): number {
  return lastWall + offsetMs;
}
/** True while a date in the address or a debug call has moved the season off the game's clock. */
export function seasonDateMoved(): boolean {
  return offsetMs !== 0;
}
let nearMinute = Number.NaN;
let nearAt: number | null = null;
/** Real minutes until the year changes in Finland, below zero after it; null except from ten minutes before to twenty after. */
export function toRealNewYear(): number | null {
  const ms = seasonWallMs();
  const minute = Math.floor(ms / 60_000);
  if (minute !== nearMinute) {
    nearMinute = minute;
    nearAt = newYearNear(ms);
  }
  return neutral || nearAt === null ? null : (nearAt - ms) / 60_000;
}
export function onSeasonChange(fn: (s: Season, prev: Season) => void): void {
  listeners.push(fn);
}

export function seasonFrame(wallMs: number, dt: number): Season {
  lastWall = wallMs;
  if (!fromUrl) urlDate(wallMs);
  checkT += dt;
  if (checkT < 0.5) return season();
  checkT = 0;
  const next = seasonAt(wallMs + offsetMs);
  cur = next;
  tellSunDay();
  const now = season();
  const prev = told;
  told = now;
  if (prev.id !== now.id || prev.dateKey !== now.dateKey || (prev === DEFAULT) !== (now === DEFAULT)) for (const f of listeners) f(now, prev);
  return season();
}
