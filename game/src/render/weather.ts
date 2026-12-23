// `weather` singleton; main.ts calls weatherFrame() once per frame.
import { quality } from "./quality";
import type { SimState } from "../sim/types";
import { stillNightNow, wxFrame, wx } from "../weather/runtime";
import { liveNow, liveWx } from "../weather/live";
import { place } from "../place";
import { twilightAt } from "../season/solar";
import { smooth01, clamp01 } from "../math.ts";

const NO_SUN_ELEV = -0.03;

export interface WeatherState {
  snow: number;
  cloud: number;
  activity: number;
  aurora: number;
  windX: number;
  windZ: number;
  visibility: number;
  maxFlakes: number;
  detail: number;
  force: Partial<Pick<WeatherState, "snow" | "cloud" | "activity" | "windX" | "windZ">>;
  offsetMs: number;
  tempC?: number;
  wxKind?: "blizzard" | "cold" | "bluebird" | "powder" | null;
  wxK?: number;
  daylight?: number;
  dayLen?: number;
  sunNoon?: number;
  sunHalf?: number;
  sunElev?: number;
  dateKey?: string;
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
const SNOW_SLOT = 5 * 60_000;
const AURORA_SLOT = 7 * 60_000;
const BLEND = 0.3;

function hash(n: number, salt: number): number {
  let h = (Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul(salt, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function slotted(t: number, slotMs: number, f: (slot: number) => number): number {
  const x = t / slotMs;
  const k = Math.floor(x);
  const fr = x - k;
  const cur = f(k);
  if (fr > 1 - BLEND / 2) return cur + (f(k + 1) - cur) * smooth01((fr - (1 - BLEND / 2)) / BLEND);
  if (fr < BLEND / 2) {
    const prev = f(k - 1);
    return prev + (cur - prev) * smooth01((fr + BLEND / 2) / BLEND);
  }
  return cur;
}

function snowOf(slot: number): number {
  const r = hash(slot, 11);
  const v = hash(slot, 12);
  if (r < 0.35) return 0;
  if (r < 0.65) return 0.15 + 0.2 * v;
  if (r < 0.87) return 0.45 + 0.2 * v;
  return 0.8 + 0.2 * v;
}
function hazeOf(slot: number): number {
  const r = hash(slot, 21);
  return r < 0.6 ? 0 : (r - 0.6) * 1.2;
}
function activityOf(slot: number): number {
  const r = hash(slot, 31);
  if (r < 0.3) return 0;
  return 0.35 + 0.65 * hash(slot, 32);
}

export function weatherAt(tMs: number): { snow: number; cloud: number; activity: number; windX: number; windZ: number } {
  const t = tMs;
  let snow = slotted(t, SNOW_SLOT, snowOf);
  const s = t / 1000;
  const wob = 0.5 + 0.5 * Math.sin(s * 0.11 + Math.sin(s * 0.037) * 2.0);
  if (snow > 0.01) snow = clamp01(snow * (0.65 + 0.35 * wob + 0.25 * snow * (1 - wob)));
  const cloud = clamp01(Math.max(slotted(t, SNOW_SLOT, hazeOf), smooth01(snow * 3.0) * (0.75 + 0.25 * snow)));
  const activity = slotted(t, AURORA_SLOT, activityOf);
  const dir = slotted(t, SNOW_SLOT * 2, (k) => hash(k, 41) * Math.PI * 2) + Math.sin(s * 0.013) * 0.4;
  const speed = 0.4 + 2.4 * snow + 0.6 * wob * snow;
  return { snow, cloud, activity, windX: Math.cos(dir) * speed, windZ: Math.sin(dir) * speed };
}

/** 1 in full night, 0 once the sun is near the horizon: the same dusk as the sky draws. */
export const nightNow = (hour: number): number => 1 - twilightAt(place.latitude, weather.sunNoon ?? 12, weather.sunElev ?? NO_SUN_ELEV, hour);

let hintedNight = -1;
let evAurora = 0;
let evStorm = 0;
let seenT = 0;
let debugMounted = false;

export const snowVisibility = (snow: number): number => 1 - 0.9 * snow ** 1.2;

export function weatherFrame(s: SimState, dt: number, serverNow: number, active: boolean, live?: (kind: "aurora" | "storm") => boolean): void {
  const now = Math.abs(serverNow - Date.now()) < 6 * 3600_000 ? serverNow : Date.now();
  const w = weatherAt(now + weather.offsetMs);
  const liveData = liveNow(now);
  liveWx.blend = clamp01(liveWx.blend + (liveData ? dt : -dt) / 10);
  if (liveWx.ambient && liveWx.blend > 0) {
    const l = liveWx.ambient;
    const b = liveWx.blend;
    w.snow += (l.snow - w.snow) * b;
    w.cloud += (l.cloud - w.cloud) * b;
    w.windX += (l.windX - w.windX) * b;
    w.windZ += (l.windZ - w.windZ) * b;
  }
  const hush = stillNightNow(s, now);
  w.snow *= 1 - hush;
  w.cloud *= 1 - hush;
  w.windX *= 1 - 0.9 * hush;
  w.windZ *= 1 - 0.9 * hush;
  const k = 1 - Math.exp(-dt / 20);
  evAurora += ((live?.("aurora") ? 1 : 0) - evAurora) * k;
  evStorm += ((live?.("storm") ? 1 : 0) - evStorm) * k;
  w.snow += (Math.max(w.snow, 0.95) - w.snow) * evStorm;
  w.snow *= 1 - evAurora;
  w.cloud += (Math.max(w.cloud, 1) - w.cloud) * evStorm;
  w.cloud *= 1 - 0.9 * evAurora;
  w.activity = w.activity * (1 - 0.6 * evAurora) + 0.3 * evAurora;
  wxFrame(s, dt, now, w, active);
  weather.tempC = wx.tempC;
  weather.wxKind = wx.kind;
  weather.wxK = wx.k;
  weather.daylight = wx.daylight;
  weather.dayLen = wx.dayLen;
  weather.sunNoon = wx.sunNoon;
  weather.sunHalf = wx.sunHalf;
  weather.sunElev = wx.sunElev;
  weather.dateKey = wx.season?.dateKey;
  const f = weather.force;
  weather.snow = f.snow ?? w.snow;
  weather.cloud = f.cloud ?? (f.snow !== undefined ? clamp01(Math.max(f.snow * 2.5, 0)) : w.cloud);
  weather.activity = f.activity ?? w.activity;
  weather.windX = f.windX ?? w.windX;
  weather.windZ = f.windZ ?? w.windZ;
  const hour = (s.time % 1440) / 60;
  const clear = (1 - weather.cloud) * (1 - weather.cloud);
  weather.aurora = weather.activity * clear * nightNow(hour) ** 2;
  weather.visibility = snowVisibility(weather.snow);
  const tier = quality.tier;
  weather.maxFlakes = FLAKES[tier];
  weather.detail = tier === "low" ? 0 : 1;

  if (!debugMounted && typeof window !== "undefined" && (import.meta.env.DEV || location.search.includes("debug"))) {
    debugMounted = true;
    Object.assign(window, { __leviWeather: weather });
  }

  const night = Math.floor((s.time + 720) / 1440);
  if (!active || s.interior || s.player.mode === "inside") {
    seenT = 0;
    return;
  }
  seenT = weather.aurora > 0.3 ? seenT + dt : 0;
  if (evAurora > 0.05) hintedNight = night;
  if (seenT > 2 && hintedNight !== night) {
    hintedNight = night;
    s.events.push({ text: "Revontulet! Look up. (Northern lights over the fell.)", kind: "good" });
  }
}
