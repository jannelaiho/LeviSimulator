/**
 * Where the runaway husky team is: a pure function of the clock, so every client sees the dogs in the same place
 * without any network traffic (the day plan in events/schedule.ts decides when it happens). The team bolts up and
 * down a stretch of the village main road, tiring as it goes, and is only catchable late. No three.js.
 */
import type { Path } from "../events/path";
import { TIME_SCALE } from "../sim/timeScale";

export const TEAM_SIZE = 6;
/** The team runs this far either side of the bus stop, turning at both ends. */
export const RUN_REACH = 170;
/** m/s at the start and once tired, and the seconds it takes to tire */
export const V_START = 9.5;
export const V_TIRED = 3.2;
export const TIRE_SECS = 110;
/** the team slows to a stop over this many seconds before the happening ends */
export const SETTLE_SECS = 10;
/** metres between rows of dogs along the gangline, and between the two dogs of a row */
const ROW_GAP = 2.3;
const ROW_SIDE = 0.55;

/** Game minutes (what happenings are timed in) as the real seconds the team runs on, so its pace ignores the day length. */
export const realSecs = (gameMinutes: number): number => gameMinutes / TIME_SCALE;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Metres the leader has run `t` seconds after the start, of a happening `len` seconds long. */
export function runDistance(t: number, len: number): number {
  const end = Math.max(len, TIRE_SECS + SETTLE_SECS + 1);
  const settle = end - SETTLE_SECS;
  t = clamp(t, 0, end);
  const a = (V_START - V_TIRED) / TIRE_SECS;
  const tire = Math.min(t, TIRE_SECS);
  let d = V_START * tire - 0.5 * a * tire * tire;
  if (t > TIRE_SECS) d += V_TIRED * (Math.min(t, settle) - TIRE_SECS);
  if (t > settle) {
    const u = t - settle;
    d += V_TIRED * u - (V_TIRED / (2 * SETTLE_SECS)) * u * u;
  }
  return d;
}

/** The leader's speed in m/s `t` seconds after the start. */
export function runSpeed(t: number, len: number): number {
  const end = Math.max(len, TIRE_SECS + SETTLE_SECS + 1);
  const settle = end - SETTLE_SECS;
  if (t >= end) return 0;
  if (t < TIRE_SECS) return V_START - ((V_START - V_TIRED) / TIRE_SECS) * Math.max(0, t);
  if (t < settle) return V_TIRED;
  return V_TIRED * (1 - (t - settle) / SETTLE_SECS);
}

/**
 * Dog `i` (0..TEAM_SIZE-1, two to a row) `t` seconds in: out = [x, z, heading x, heading z]. The team starts at the
 * bus stop heading up the road and bounces off both ends of its stretch.
 */
export function dogAt(road: Path, stop: number, t: number, len: number, i: number, out: number[]): number[] {
  return dogAtDist(road, stop, runDistance(t, len), i, out);
}

/** Like dogAt, for a leader that has run `dist` metres (the calmed team is driven on past where it stopped). */
export function dogAtDist(road: Path, stop: number, dist: number, i: number, out: number[]): number[] {
  const lo = Math.max(0, stop - RUN_REACH);
  const hi = Math.min(road.total, stop + RUN_REACH);
  const span = Math.max(1, hi - lo);
  const row = Math.floor(i / 2);
  const d = Math.max(0, dist - row * ROW_GAP) + (stop - lo);
  const m = ((d % (2 * span)) + 2 * span) % (2 * span);
  const fwd = m < span;
  road.at(lo + (fwd ? m : 2 * span - m), out);
  const dir = fwd ? 1 : -1;
  out[2] *= dir;
  out[3] *= dir;
  const side = (i % 2 ? 1 : -1) * ROW_SIDE;
  out[0] += -out[3] * side;
  out[1] += out[2] * side;
  return out;
}

/** The handover after the player calms the team (real seconds): the musher jogs up, greets, then drives the team off. */
export const MUSHER_ARRIVE_SECS = 7;
export const MUSHER_GREET_SECS = 2.5;
export const MUSHER_DRIVE_SECS = 11;
/** the last seconds of the drive-off the team and musher fade out in */
export const MUSHER_FADE_SECS = 2;
export const MUSHER_TOTAL_SECS = MUSHER_ARRIVE_SECS + MUSHER_GREET_SECS + MUSHER_DRIVE_SECS;
/** where the musher stands behind the leader (just behind the sled) and where she starts her jog, in metres */
export const MUSHER_HOLD = 9.5;
export const MUSHER_START = 42;
const DRIVE_ACCEL = 1.4;
const DRIVE_TOP = 8;

/** Metres the leader has been driven on `u` seconds after the musher took the team, and its speed. */
export function driveAway(u: number, out = { dist: 0, speed: 0 }): { dist: number; speed: number } {
  u = Math.max(0, u);
  const ramp = DRIVE_TOP / DRIVE_ACCEL;
  if (u < ramp) {
    out.dist = 0.5 * DRIVE_ACCEL * u * u;
    out.speed = DRIVE_ACCEL * u;
  } else {
    out.dist = 0.5 * DRIVE_ACCEL * ramp * ramp + DRIVE_TOP * (u - ramp);
    out.speed = DRIVE_TOP;
  }
  return out;
}

/** Metres the musher still has to jog to reach the sled, `c` seconds after the calm (eased: she slows as she arrives). */
export function musherGap(c: number): number {
  const k = Math.min(1, Math.max(0, c / MUSHER_ARRIVE_SECS));
  return MUSHER_HOLD + (MUSHER_START - MUSHER_HOLD) * (1 - k) * (1 - 0.35 * k);
}
