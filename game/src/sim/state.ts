import type { SimState, ToastKind } from "./types";

export const TICK = 1 / 60; // seconds per sim step
/** Game minutes per real second */
export const TIME_SCALE = 1;
export const START_TIME = 11 * 60; // Day 1, 11:00

export function newState(spawnX: number, spawnZ: number, seed = Date.now() >>> 0): SimState {
  return {
    version: 1,
    time: START_TIME,
    lastDay: 1,
    rng: seed || 1,
    player: {
      x: spawnX,
      y: 0,
      z: spawnZ,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      mode: "walk",
      grounded: true,
      steer: 0,
      stumbleX: 0,
      stumbleZ: 0,
      liftId: null,
      liftS: 0,
      fastForward: false,
      crashT: 0,
      venueId: null,
      speed: 0,
      tuck: false,
      plough: false,
      walkPhase: 0,
      airTime: 0,
      pisteId: null,
      onRoad: false,
    },
    stats: {
      energy: 90,
      warmth: 100,
      money: 2000, // (fix3) was 400: day one affords skis, a pass, a safari or two, a gun and a night out
      intox: 0,
      fun: 0,
      hangover: 0,
      hasLiftPass: false,
      hasSkis: false,
    },
    blackout: null,
    events: [],
    venueLine: "",
    cooldown: { patrol: 0, cold: 0, stumbleMsg: 0, tired: 0 },
    record: { topSpeed: 0, distanceSkied: 0, drinks: 0, crashes: 0 },
  };
}

/** Deterministic RNG (mulberry32), state stored in SimState so it serialises. */
export function rand(s: SimState): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function pick<T>(s: SimState, arr: T[]): T {
  return arr[Math.floor(rand(s) * arr.length) % arr.length];
}

export function toast(s: SimState, text: string, kind: ToastKind = "info"): void {
  s.events.push({ text, kind });
}

/** Flavour text (jokes about falling, stumbling…): at most one per `cd` game minutes (≈ real seconds), the rest are dropped. */
export function quip(s: SimState, text: string, kind: ToastKind = "info", cd = 45): void {
  if ((s.cooldown.quip ?? 0) > 0) return;
  s.cooldown.quip = cd;
  toast(s, text, kind);
}

/**
 * (clock) Skip game time (dance +15, sauna +20, taxi ride…). Online the clock is shared and locked to the world
 * (s.clockShared), so the skip is a no-op there: callers keep applying their effects. Returns the minutes skipped.
 */
export function skipTime(s: SimState, minutes: number): number {
  if (s.clockShared) return 0;
  s.time += minutes;
  return minutes;
}

export const day = (s: SimState) => Math.floor(s.time / 1440) + 1;
export const hourOfDay = (s: SimState) => (s.time % 1440) / 60;

export function clockString(s: SimState): string {
  const m = Math.floor(s.time % 1440);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Serialise for saving (drops transient UI events). */
export function serialize(s: SimState): string {
  return JSON.stringify({ ...s, events: [] });
}

export function deserialize(json: string): SimState | null {
  try {
    const s = JSON.parse(json) as SimState;
    if (s.version !== 1 || !s.player || !s.stats) return null;
    s.events = [];
    s.blackout = null;
    s.clockShared = false; // (clock) re-derived from the connection every frame
    return s;
  } catch {
    return null;
  }
}
