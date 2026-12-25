import type { Path } from "../events/path";
import { TIME_SCALE } from "../sim/timeScale";
import { clamp } from "../math.ts";

export const TEAM_SIZE = 6;
export const RUN_REACH = 170;
export const V_START = 9.5;
export const V_TIRED = 3.2;
export const TIRE_SECS = 110;
export const SETTLE_SECS = 10;
const ROW_GAP = 2.3;
/** Close enough together that a wide vehicle in the ordinary traffic lane passes beside them. */
const ROW_SIDE = 0.4;

export const realSecs = (gameMinutes: number): number => gameMinutes / TIME_SCALE;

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

export function runSpeed(t: number, len: number): number {
  const end = Math.max(len, TIRE_SECS + SETTLE_SECS + 1);
  const settle = end - SETTLE_SECS;
  if (t >= end) return 0;
  if (t < TIRE_SECS) return V_START - ((V_START - V_TIRED) / TIRE_SECS) * Math.max(0, t);
  if (t < settle) return V_TIRED;
  return V_TIRED * (1 - (t - settle) / SETTLE_SECS);
}

export function dogAt(road: Path, stop: number, t: number, len: number, i: number, out: number[]): number[] {
  return dogAtDist(road, stop, runDistance(t, len), i, out);
}

const PLACE = { s: 0, dir: 1 };
/** Where along the road the leader is after `dist` metres, and which way it runs there. */
export function placeOf(road: Path, stop: number, dist: number): Readonly<typeof PLACE> {
  const lo = Math.max(0, stop - RUN_REACH);
  const hi = Math.min(road.total, stop + RUN_REACH);
  const span = Math.max(1, hi - lo);
  const d = dist + (stop - lo);
  const m = ((d % (2 * span)) + 2 * span) % (2 * span);
  const fwd = m < span;
  PLACE.s = lo + (fwd ? m : 2 * span - m);
  PLACE.dir = fwd ? 1 : -1;
  return PLACE;
}

/** `lean` is how far the whole team runs to the right of the middle of the road, seen along the road. */
export function dogAtDist(road: Path, stop: number, dist: number, i: number, out: number[], lean = 0): number[] {
  const { s, dir } = placeOf(road, stop, Math.max(0, dist - Math.floor(i / 2) * ROW_GAP));
  road.at(s, out);
  out[2] *= dir;
  out[3] *= dir;
  const side = (i % 2 ? 1 : -1) * ROW_SIDE + lean * dir;
  out[0] += -out[3] * side;
  out[1] += out[2] * side;
  return out;
}

const TURN_SPAN = 2.5;
const ABOUT_TURN = 2.6;
const BEHIND = [0, 0, 0, 0];
const AHEAD = [0, 0, 0, 0];
/** How sharply the road turns under a dog, in radians a metre, left positive. Nothing where the team turns back. */
export function dogTurn(road: Path, stop: number, dist: number, i: number): number {
  dogAtDist(road, stop, dist - TURN_SPAN, i, BEHIND);
  dogAtDist(road, stop, dist + TURN_SPAN, i, AHEAD);
  const turn = Math.atan2(BEHIND[3] * AHEAD[2] - BEHIND[2] * AHEAD[3], BEHIND[2] * AHEAD[2] + BEHIND[3] * AHEAD[3]);
  return Math.abs(turn) > ABOUT_TURN ? 0 : turn / (2 * TURN_SPAN);
}

export const MUSHER_ARRIVE_SECS = 7;
export const MUSHER_GREET_SECS = 2.5;
export const MUSHER_DRIVE_SECS = 11;
export const MUSHER_FADE_SECS = 2;
export const MUSHER_TOTAL_SECS = MUSHER_ARRIVE_SECS + MUSHER_GREET_SECS + MUSHER_DRIVE_SECS;
export const MUSHER_HOLD = 9.5;
export const MUSHER_START = 42;
const DRIVE_ACCEL = 1.4;
const DRIVE_TOP = 8;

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

export function musherGap(c: number): number {
  const k = Math.min(1, Math.max(0, c / MUSHER_ARRIVE_SECS));
  return MUSHER_HOLD + (MUSHER_START - MUSHER_HOLD) * (1 - k) * (1 - 0.35 * k);
}

export const PAY_BASE = 15;
export const PAY_CHASE_MAX = 30;
export const PAY_CHASE_PER_M = 0.04;
export const PAY_FAST_MAX = 25;
export const PAY_GENTLE_MAX = 10;
export const GENTLE_FULL = 2.5;
export const GENTLE_NONE = 5;

export interface CalmResult {
  chased: number;
  teamSpeed: number;
  approachSpeed: number;
}

const chasePay = (chased: number): number => Math.min(PAY_CHASE_MAX, Math.max(0, chased) * PAY_CHASE_PER_M);
const fastPay = (teamSpeed: number): number => PAY_FAST_MAX * clamp((teamSpeed - V_TIRED) / (V_START - V_TIRED), 0, 1);

export function calmPay(r: CalmResult): number {
  const chase = chasePay(r.chased);
  const fast = fastPay(r.teamSpeed);
  const gentle = PAY_GENTLE_MAX * clamp((GENTLE_NONE - r.approachSpeed) / (GENTLE_NONE - GENTLE_FULL), 0, 1);
  return Math.round(PAY_BASE + chase + fast + gentle);
}

export const HELP_MIN_M = 60;

export function helperPay(gained: number, teamSpeed: number): number {
  return gained < HELP_MIN_M ? 0 : Math.round(chasePay(gained) + fastPay(teamSpeed) / 2);
}
