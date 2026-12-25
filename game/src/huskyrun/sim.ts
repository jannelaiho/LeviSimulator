import type { Path } from "../events/path";
import { TIME_SCALE } from "../sim/timeScale";
import { clamp } from "../math.ts";
import type { TeamWay } from "../npc/teamWay";

export const TEAM_SIZE = 6;
export const RUN_REACH = 170;
export const V_START = 9.5;
export const V_TIRED = 3.2;
export const TIRE_SECS = 110;
export const SETTLE_SECS = 10;
const ROW_GAP = 2.3;
/** Close enough together that a wide vehicle in the ordinary traffic lane passes beside them. */
const ROW_SIDE = 0.4;
/** Further from the middle of the road than this a dog would be in a car in the other lane. */
const ROW_REACH = 0.8;
const FILE_SIDE = 0.1;
const FILE_GAP = 1.3;
const SLED_GAP = 2.2;
const SLED_HALF = 1;
const TURN_R = 1.7;
const SWING_M = 11;
const STRING_OUT_M = 14;
const SLOW_M = 85;
const SLOW_BY = 0.45;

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

/** The way the team runs, a closed loop: up the road, round in a bend across it, and back. */
const LOOP = { lo: 0, hi: 0, span: 0, r: 0, slow: 0, half: 0 };
function loopOf(road: Path, stop: number): Readonly<typeof LOOP> {
  const from = Math.max(0, stop - RUN_REACH);
  const span = Math.max(1, Math.min(road.total, stop + RUN_REACH) - from);
  LOOP.span = span;
  LOOP.slow = Math.min(SLOW_M, span / 2);
  LOOP.r = Math.min(TURN_R, span / 12);
  const lost = (SLOW_BY * LOOP.slow) / 2 + (Math.PI / 2) * LOOP.r;
  LOOP.lo = from + lost;
  LOOP.hi = from + span - lost;
  LOOP.half = span - SLOW_BY * LOOP.slow;
  return LOOP;
}

const mod = (v: number, by: number): number => ((v % by) + by) % by;
const fromEnd = (d: number, span: number): number => {
  const m = mod(d, span);
  return Math.min(m, span - m);
};
const startOf = (stop: number): number => Math.min(stop, RUN_REACH);

/** Metres along the loop after the team has run for `dist`: it slows down for each turn, so these are fewer. */
export function trackOf(road: Path, stop: number, dist: number): number {
  const { span, slow, half } = loopOf(road, stop);
  const d = dist + startOf(stop);
  const m = mod(d, span);
  const near = Math.min(m, span - m, slow);
  const run = near - (SLOW_BY / 2) * (near + (slow / Math.PI) * Math.sin((Math.PI * near) / slow));
  const at = m < slow ? run : m > span - slow ? half - run : run + m - slow;
  return Math.floor(d / span) * half + at;
}

export function paceAt(road: Path, stop: number, dist: number): number {
  const { span, slow } = loopOf(road, stop);
  const near = Math.min(slow, fromEnd(dist + startOf(stop), span));
  return 1 - (SLOW_BY / 2) * (1 + Math.cos((Math.PI * near) / slow));
}

const PLACE = { s: 0, dir: 1, side: 0, along: 1, across: 0, swung: 0, steep: 0 };
/** Where along the road `track` is, which way the team runs there, and how far it swings to the right of the middle for a turn. */
function placeOn(road: Path, stop: number, track: number): Readonly<typeof PLACE> {
  const { lo, hi, r, half } = loopOf(road, stop);
  const m = mod(track, 2 * half);
  const dir = m < half ? 1 : -1;
  const u = m < half ? m : 2 * half - m;
  const quarter = (Math.PI / 2) * r;
  const p = PLACE;
  p.dir = dir;
  const end = Math.min(u, half - u),
    first = u < half - u;
  if (end < quarter) {
    const a = end / r;
    p.s = first ? lo - r * Math.cos(a) : hi + r * Math.cos(a);
    p.side = dir * r * Math.sin(a);
    p.along = dir * Math.sin(a);
    p.across = (first ? 1 : -1) * Math.cos(a);
    p.swung = 1;
    p.steep = 0;
    return p;
  }
  const swing = Math.min(SWING_M, half / 2 - quarter);
  const k = Math.max(0, 1 - (end - quarter) / swing);
  const swung = k * k * (3 - 2 * k);
  const steep = ((first ? -1 : 1) * 6 * k * (1 - k)) / swing;
  const long = Math.hypot(1, steep * r);
  p.s = lo + u - quarter;
  p.side = dir * r * swung;
  p.along = dir / long;
  p.across = (steep * r) / long;
  p.swung = swung;
  p.steep = steep * dir;
  return p;
}

export const placeOf = (road: Path, stop: number, dist: number): Readonly<typeof PLACE> => placeOn(road, stop, trackOf(road, stop, dist));

/** Metres along the loop from the middle of the nearest turn: below zero before it. */
export function turnNear(road: Path, stop: number, dist: number): number {
  const track = trackOf(road, stop, dist);
  const { half } = loopOf(road, stop);
  return track - Math.round(track / half) * half;
}

/** The leader is past the turn by this much when the sled has come round too. */
export const TEAM_LONG = (TEAM_SIZE - 1) * FILE_GAP + SLED_GAP + SLED_HALF;
const TURN_HALF_M = (Math.PI / 2) * TURN_R;

/** 0 in pairs, 1 one behind the other: for a turn, and to fit between a bus and a car. */
function filed(road: Path, stop: number, dist: number, lean: number): number {
  const turn = turnNear(road, stop, dist);
  const off = Math.max(-turn, turn - TEAM_LONG) - TURN_HALF_M;
  const squeezed = (ROW_SIDE - rowSide(lean)) / (ROW_SIDE - FILE_SIDE);
  return Math.max(clamp(1 - off / STRING_OUT_M, 0, 1), Math.min(1, squeezed));
}

/** How far over the team runs between its turns. What `lean` is more than this only moves the turn. */
export const LEAN_MOST_M = 0.7;
const leanOnRoad = (lean: number): number => clamp(lean, -LEAN_MOST_M, LEAN_MOST_M);
const rowSide = (lean: number): number => clamp(ROW_REACH - Math.abs(leanOnRoad(lean)), FILE_SIDE, ROW_SIDE);

/** The middle of the way, `lag` metres behind the leader. `lean` is how far it lies to the right of its usual place, seen along the road. */
export function wayAt(road: Path, stop: number, dist: number, lag: number, out: number[], lean = 0): number[] {
  const p = placeOn(road, stop, trackOf(road, stop, dist) - lag);
  road.at(p.s, out);
  const onRoad = leanOnRoad(lean),
    more = lean - onRoad;
  const fx = out[2],
    fz = out[3],
    side = p.side + onRoad + more * p.swung;
  const across = p.across + more * p.steep,
    long = Math.hypot(p.along, across);
  out[0] -= fz * side;
  out[1] += fx * side;
  out[2] = (fx * p.along - fz * across) / long;
  out[3] = (fz * p.along + fx * across) / long;
  return out;
}

export function dogAtDist(road: Path, stop: number, dist: number, i: number, out: number[], lean = 0): number[] {
  const file = filed(road, stop, dist, lean);
  const pair = Math.floor(i / 2) * ROW_GAP;
  wayAt(road, stop, dist, pair + (i * FILE_GAP - pair) * file, out, lean);
  const side = (i % 2 ? 1 : -1) * Math.min(rowSide(lean), ROW_SIDE + (FILE_SIDE - ROW_SIDE) * file);
  out[0] -= out[3] * side;
  out[1] += out[2] * side;
  return out;
}

const SLED_PAIRS = (TEAM_SIZE / 2) * ROW_GAP;
const SLED_FILE = (TEAM_SIZE - 1) * FILE_GAP + SLED_GAP;
/** How far the middle of the sled is behind the leader. */
export const sledLag = (road: Path, stop: number, dist: number, lean = 0): number => SLED_PAIRS + (SLED_FILE - SLED_PAIRS) * filed(road, stop, dist, lean);

const REAR = [0, 0, 0, 0];
export function sledAt(road: Path, stop: number, dist: number, out: number[], lean = 0): number[] {
  const lag = sledLag(road, stop, dist, lean);
  wayAt(road, stop, dist, lag + SLED_HALF, REAR, lean);
  wayAt(road, stop, dist, lag - SLED_HALF, out, lean);
  const dx = out[0] - REAR[0],
    dz = out[1] - REAR[1],
    long = Math.hypot(dx, dz) || 1;
  out[0] = (out[0] + REAR[0]) / 2;
  out[1] = (out[1] + REAR[1]) / 2;
  out[2] = dx / long;
  out[3] = dz / long;
  return out;
}

/** Who overtakes the team just before has to be out of the way too. */
const HOLD_AHEAD_M = 24;
const LANE_SIDE = 1.875;
const GATE_BEYOND_M = 5;
const SWINGS_M = TURN_HALF_M + SWING_M;
const GATE_M = SWINGS_M + 8;
/** Told this much further from the bus than it is, the team does not stop it. */
const CLEAR_OF_BUS_M = 0.35;
const HOLD = [0, 0, 0, 0];
export interface Held {
  readonly herd: number[];
  readonly gates: number[];
}
/** Adds, as x and z, the places where traffic has to wait while the team turns. */
export function holdTraffic(road: Path, stop: number, dist: number, lean: number, traffic: Held): void {
  const turn = turnNear(road, stop, dist);
  if (turn < -SWINGS_M - HOLD_AHEAD_M || turn > GATE_M + TEAM_LONG) return;
  const { lo, hi } = loopOf(road, stop);
  const s = placeOn(road, stop, trackOf(road, stop, dist) - turn).s;
  const outward = s < (lo + hi) / 2 ? -1 : 1;
  gate(road, s - outward * GATE_M, outward, traffic.gates);
  gate(road, s + outward * GATE_BEYOND_M, -outward, traffic.gates);
  if (turn < -SWINGS_M || turn > SWINGS_M + TEAM_LONG) return;
  const past = lean + Math.sign(lean) * CLEAR_OF_BUS_M;
  for (let i = 0; i < TEAM_SIZE; i++) {
    dogAtDist(road, stop, dist, i, HOLD, past);
    traffic.herd.push(HOLD[0], HOLD[1]);
  }
  sledAt(road, stop, dist, HOLD, past);
  traffic.herd.push(HOLD[0], HOLD[1]);
}

function gate(road: Path, s: number, way: number, out: number[]): void {
  road.at(s, HOLD);
  out.push(HOLD[0] - HOLD[3] * way * LANE_SIDE, HOLD[1] + HOLD[2] * way * LANE_SIDE);
}

const WAY_STEP_M = 1.5;
/** Who is in the way sees the team coming this long before, and who stands beside a team that waits keeps this far from its nose. */
const WARN_S = 3.5;
const WARN_LEAST_M = 3;
/** Fills in the strip of road from behind the sled to where the team will soon be, at `speed` metres a second. */
export function fillWay(road: Path, stop: number, dist: number, speed: number, lean: number, way: TeamWay): void {
  const back = sledLag(road, stop, dist, lean) + SLED_HALF;
  const ahead = WARN_LEAST_M + speed * WARN_S;
  for (let lag = back; lag > -ahead; lag -= WAY_STEP_M) {
    wayAt(road, stop, dist, lag, HOLD, lean);
    way.add(HOLD[0], HOLD[1]);
  }
}

const TURN_SPAN = 2.5;
const BEHIND = [0, 0, 0, 0];
const AHEAD = [0, 0, 0, 0];
/** How sharply the way turns under a dog, in radians a metre, left positive. */
export function dogTurn(road: Path, stop: number, dist: number, i: number): number {
  dogAtDist(road, stop, dist - TURN_SPAN, i, BEHIND);
  dogAtDist(road, stop, dist + TURN_SPAN, i, AHEAD);
  const turn = Math.atan2(BEHIND[3] * AHEAD[2] - BEHIND[2] * AHEAD[3], BEHIND[2] * AHEAD[2] + BEHIND[3] * AHEAD[3]);
  return turn / (2 * TURN_SPAN);
}

export const MUSHER_ARRIVE_SECS = 7;
export const MUSHER_GREET_SECS = 2.5;
export const MUSHER_DRIVE_SECS = 11;
export const MUSHER_FADE_SECS = 2;
export const MUSHER_TOTAL_SECS = MUSHER_ARRIVE_SECS + MUSHER_GREET_SECS + MUSHER_DRIVE_SECS;
/** Behind the middle of the sled. */
export const MUSHER_HOLD = 2.6;
export const MUSHER_START = 35;
/** The last of the greeting goes to stepping up on the runners. */
export const MUSHER_STEP_SECS = 0.9;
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

/** 0 while the musher is still on the snow, 1 on the runners. */
export const musherAboard = (c: number): number => clamp((c - MUSHER_ARRIVE_SECS - MUSHER_GREET_SECS) / MUSHER_STEP_SECS + 1, 0, 1);

/** How far a sled at speed swings to the side. */
export const sledSway = (dist: number, speed: number): number => Math.sin(dist * 0.35) * 0.18 * clamp((speed - 3.8) / 1.6, 0, 1);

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
