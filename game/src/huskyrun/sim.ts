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
  const lo = Math.max(0, stop - RUN_REACH);
  const hi = Math.min(road.total, stop + RUN_REACH);
  const span = Math.max(1, hi - lo);
  const row = Math.floor(i / 2);
  const d = Math.max(0, runDistance(t, len) - row * ROW_GAP) + (stop - lo);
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
