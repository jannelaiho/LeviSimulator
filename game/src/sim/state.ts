import type { SimState, ToastKind } from "./types";

export const TICK = 1 / 60; // seconds per sim step
export { TIME_SCALE } from "./timeScale";
export const START_TIME = 11 * 60;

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
      money: 2500,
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

export function quip(s: SimState, text: string, kind: ToastKind = "info", cd = 45): void {
  if ((s.cooldown.quip ?? 0) > 0) return;
  s.cooldown.quip = cd;
  toast(s, text, kind);
}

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

export function serialize(s: SimState): string {
  return JSON.stringify({ ...s, events: [] });
}

/** A save made by a newer version, before going back to this one, can be inside a room this version does not have. */
export function leaveUnknownRoom(s: SimState, known: (id: string) => boolean): void {
  if (!s.interior || known(s.interior.id)) return;
  const p = s.player;
  s.interior = null;
  p.mode = "walk";
  p.venueId = null;
  p.vx = p.vy = p.vz = 0;
}

export function deserialize(json: string): SimState | null {
  try {
    const s = JSON.parse(json) as SimState;
    if (s.version !== 1 || !s.player || !s.stats) return null;
    s.events = [];
    s.blackout = null;
    s.clockShared = false;
    if (s.brawl) s.brawl.guardHeld = false;
    return s;
  } catch {
    return null;
  }
}
