// Weather: snowfall intensity, cloud cover, wind and aurora activity, derived deterministically from
// the (server) wall clock so every player in a room sees the same snow and the same northern lights.
// Nothing here is random per client: each real-time slot hashes to a weather "regime" and we blend
// smoothly between neighbouring slots.
//
// The sky (world/sky.ts), snowfall (world/snowfall.ts) and aurora (render/aurora.ts) read the
// `weather` singleton; main.ts calls weatherFrame() once per frame.
import { quality } from "./quality";
import type { SimState } from "../sim/types";
import { wxFrame, wx } from "../weather/runtime"; // (wx) weather events + (season) calendar

export interface WeatherState {
  /** 0 = no snow .. 1 = heavy snowfall */
  snow: number;
  /** 0 = clear sky .. 1 = full overcast */
  cloud: number;
  /** geomagnetic activity 0..1 (independent of cloud / daylight) */
  activity: number;
  /** what you actually see: activity * clear sky * darkness, 0..1 */
  aurora: number;
  /** wind (m/s) towards x / z */
  windX: number;
  windZ: number;
  /** multiplier for fog distance (1 = clear air, ~0.25 = heavy snow) */
  visibility: number;
  /** snow particle budget for the current quality tier */
  maxFlakes: number;
  /** aurora detail: 0 = simple (low tier), 1 = full */
  detail: number;
  /** debug: force values (e.g. window.__leviWeather.force = { snow: 1 }) */
  force: Partial<Pick<WeatherState, "snow" | "cloud" | "activity" | "windX" | "windZ">>;
  /** debug: shift the weather clock (ms) */
  offsetMs: number;
  /** (wx) air temperature (°C) */
  tempC?: number;
  /** (wx) live weather event, null when ordinary (see weather/runtime.ts, weather/report.ts) */
  wxKind?: "blizzard" | "cold" | "bluebird" | "powder" | null;
  /** (wx) event intensity 0..1 */
  wxK?: number;
  /** (wx) extra daylight 0..1: a low sun (bluebird day, spring) */
  daylight?: number;
  /** (wx) length of the sunny day 0 (kaamos) .. 1 (May) */
  dayLen?: number;
}

// Defaults (intro / debug pages that never call weatherFrame): a clear night, light flurries, aurora.
export const weather: WeatherState = {
  snow: 0.3,
  cloud: 0.05,
  activity: 0.8,
  aurora: 0.8,
  windX: 0.6,
  windZ: 0.3,
  visibility: 1,
  maxFlakes: 12000,
  detail: 1,
  force: {},
  offsetMs: 0,
};

const FLAKES = { low: 6000, medium: 16000, high: 30000 } as const;
/** Snow regime slot length (real ms). 5 min real = 5 game hours at the default TIME_SCALE. */
const SNOW_SLOT = 5 * 60_000;
/** Aurora activity slot length (real ms). */
const AURORA_SLOT = 7 * 60_000;
/** Blend window around a slot boundary (fraction of a slot). */
const BLEND = 0.3;

/** 32-bit integer hash -> [0, 1) */
function hash(n: number, salt: number): number {
  let h = (Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul(salt, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Value of a slotted field at time t: constant within a slot, blending across boundaries. */
function slotted(t: number, slotMs: number, f: (slot: number) => number): number {
  const x = t / slotMs;
  const k = Math.floor(x);
  const fr = x - k;
  const cur = f(k);
  if (fr > 1 - BLEND / 2) return cur + (f(k + 1) - cur) * smooth((fr - (1 - BLEND / 2)) / BLEND);
  if (fr < BLEND / 2) {
    const prev = f(k - 1);
    return prev + (cur - prev) * smooth((fr + BLEND / 2) / BLEND);
  }
  return cur;
}

/** Snow regime of a slot: ~35% clear spells, light flurries, moderate, occasionally heavy. */
function snowOf(slot: number): number {
  const r = hash(slot, 11);
  const v = hash(slot, 12);
  if (r < 0.35) return 0;
  if (r < 0.65) return 0.15 + 0.2 * v; // flurries
  if (r < 0.87) return 0.45 + 0.2 * v; // steady snow
  return 0.8 + 0.2 * v; // heavy
}
/** Extra cloud without snow (high thin overcast) for a slot. */
function hazeOf(slot: number): number {
  const r = hash(slot, 21);
  return r < 0.6 ? 0 : (r - 0.6) * 1.2;
}
/** Aurora activity: a quiet sky about a third of the time, otherwise anything up to a big show. */
function activityOf(slot: number): number {
  const r = hash(slot, 31);
  if (r < 0.3) return 0;
  return 0.35 + 0.65 * hash(slot, 32);
}

/** Pure weather at a given wall-clock time (ms since epoch). */
export function weatherAt(tMs: number): { snow: number; cloud: number; activity: number; windX: number; windZ: number } {
  const t = tMs;
  let snow = slotted(t, SNOW_SLOT, snowOf);
  // flurries come and go within a regime (~40-90 s), heavier snow is steadier
  const s = t / 1000;
  const wob = 0.5 + 0.5 * Math.sin(s * 0.11 + Math.sin(s * 0.037) * 2.0);
  if (snow > 0.01) snow = clamp01(snow * (0.65 + 0.35 * wob + 0.25 * snow * (1 - wob)));
  const cloud = clamp01(Math.max(slotted(t, SNOW_SLOT, hazeOf), smooth(snow * 3.0) * (0.75 + 0.25 * snow)));
  const activity = slotted(t, AURORA_SLOT, activityOf);
  // wind: slowly veering direction, stronger with the snow
  const dir = slotted(t, SNOW_SLOT * 2, (k) => hash(k, 41) * Math.PI * 2) + Math.sin(s * 0.013) * 0.4;
  const speed = 0.4 + 2.4 * snow + 0.6 * wob * snow;
  return { snow, cloud, activity, windX: Math.cos(dir) * speed, windZ: Math.sin(dir) * speed };
}

/** Darkness for the aurora from the game hour (same kaamos curve as the sky: twilight peaks at noon). */
function darkness(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const x = clamp01(1 - (Math.abs(h - 12) - 1.8) / 2.6);
  const tw = x * x * (3 - 2 * x);
  return (1 - tw) * (1 - tw);
}

// ---- per-frame driver + the once-a-night HUD hint
let hintedNight = -1;
let evAurora = 0;
let evStorm = 0;
let seenT = 0;
let debugMounted = false;

/**
 * Update the shared weather for this frame.
 * `serverNow` is the multiplayer server clock (ms since epoch) when known; otherwise the local wall clock.
 * When the aurora first shows up during a (game) night, a toast is pushed into `s.events`.
 */
export function weatherFrame(s: SimState, dt: number, serverNow: number, active: boolean, live?: (kind: "aurora" | "storm") => boolean): void {
  // the net layer's clock is performance.now() based until the first server sample: fall back to Date.now()
  const now = Math.abs(serverNow - Date.now()) < 6 * 3600_000 ? serverNow : Date.now();
  const w = weatherAt(now + weather.offsetMs);
  // scheduled happenings (src/events) win over the ambient weather: the "Revontulet" night clears up,
  // a whiteout warning brings the heavy snow. Eased so nothing pops.
  const k = 1 - Math.exp(-dt / 20);
  evAurora += ((live?.("aurora") ? 1 : 0) - evAurora) * k;
  evStorm += ((live?.("storm") ? 1 : 0) - evStorm) * k;
  w.snow += (Math.max(w.snow, 0.95) - w.snow) * evStorm;
  w.snow *= 1 - evAurora;
  w.cloud += (Math.max(w.cloud, 1) - w.cloud) * evStorm;
  w.cloud *= 1 - 0.9 * evAurora;
  // the happening draws its own big curtain (events/fx.ts): ours becomes a softer backdrop
  w.activity = w.activity * (1 - 0.6 * evAurora) + 0.3 * evAurora;
  wxFrame(s, dt, now, w, active); // (wx) blizzard / cold snap / bluebird overlay + (season) calendar
  weather.tempC = wx.tempC; // (wx)
  weather.wxKind = wx.kind; // (wx)
  weather.wxK = wx.k; // (wx)
  weather.daylight = wx.daylight; // (wx)
  weather.dayLen = wx.dayLen; // (wx)
  const f = weather.force;
  weather.snow = f.snow ?? w.snow;
  weather.cloud = f.cloud ?? (f.snow !== undefined ? clamp01(Math.max(f.snow * 2.5, 0)) : w.cloud);
  weather.activity = f.activity ?? w.activity;
  weather.windX = f.windX ?? w.windX; // (flags) force.windX / windZ: debug wind for the flag cloth
  weather.windZ = f.windZ ?? w.windZ;
  const hour = (s.time % 1440) / 60;
  const clear = (1 - weather.cloud) * (1 - weather.cloud);
  weather.aurora = weather.activity * clear * darkness(hour);
  weather.visibility = 1 - 0.9 * Math.pow(weather.snow, 1.2);
  const tier = quality.tier;
  weather.maxFlakes = FLAKES[tier];
  weather.detail = tier === "low" ? 0 : 1;

  if (!debugMounted && typeof window !== "undefined" && (import.meta.env.DEV || location.search.includes("debug"))) {
    debugMounted = true;
    (window as unknown as Record<string, unknown>).__leviWeather = weather;
  }

  // once per game night (evening of day N through the morning of N+1)
  const night = Math.floor((s.time + 720) / 1440);
  if (!active || s.interior || s.player.mode === "inside") {
    seenT = 0;
    return;
  }
  seenT = weather.aurora > 0.3 ? seenT + dt : 0;
  if (evAurora > 0.05) hintedNight = night; // the happening announces itself (src/events/rules.ts)
  if (seenT > 2 && hintedNight !== night) {
    hintedNight = night;
    s.events.push({ text: "Revontulet! Look up. (Northern lights over the fell.)", kind: "good" });
  }
}
