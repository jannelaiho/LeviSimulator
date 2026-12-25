import { walkRoutes } from "../events/busRoute";
import type { Pt, RoadData } from "../types";
import { GOATS } from "./rules";
import { smooth } from "../math.ts";

export const PACE = 1.9;
const GAP_M = 1.9;
const EASE_M = 5;
const BUS_M = 30;
const DOOR_REACH_M = 60;
const WALK_MAX_M = 900;
const ARC_M = 2.3;
/** closer than this they would stand in the way of whoever comes out */
const ARC_LEAST_M = 1.6;
const ARC_STEP_M = 0.1;
/** where each goat stands at a door, as an angle from straight out */
const ARC = [-0.95, -0.3, 0.35, 1.0];

export interface CabinDoor {
  id: string;
  door: Pt;
  yaw: number;
}

export interface Porch {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

interface Stop {
  /** index in the cabins given, or -1 where they set out from */
  cabin: number;
  x: number;
  z: number;
  yaw: number;
  /** how far from the door they stand */
  arc: number;
}

interface Leg {
  xs: number[];
  zs: number[];
  at: number[];
  length: number;
  secs: number;
}

export interface Spot {
  x: number;
  z: number;
  yaw: number;
  walking: boolean;
}

/** All of it follows from the map and the clock, so every player sees the goats at the same door. */
export interface GoatRoute {
  stops: Stop[];
  legs: Leg[];
  staySecs: number;
  /** they set out through the door of a house, one after the other, instead of standing in the road */
  porch: boolean;
}

function legOf(pts: Pt[]): Leg {
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  const length = at[at.length - 1];
  return { xs, zs, at, length, secs: (length + GAP_M * (GOATS - 1)) / PACE };
}

const outside = (s: Stop, m = s.arc): Pt => [s.x - Math.sin(s.yaw) * m, s.z - Math.cos(s.yaw) * m];

function backwards(l: Leg): Leg {
  const pts = l.xs.map((x, i): Pt => [x, l.zs[i]]);
  return legOf(pts.reverse());
}

type Clear = (x: number, z: number) => boolean;
const MARGIN_M = 14;

function wayIsClear(a: Pt, b: Pt, clear: Clear): boolean {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.7);
  for (let i = 0; i <= n; i++) if (!clear(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n)) return false;
  return true;
}

/** The shortest way on a grid of one metre, pulled straight; just the two ends when there is none. */
function goRound(a: Pt, b: Pt, clear: Clear): Pt[] {
  const x0 = Math.min(a[0], b[0]) - MARGIN_M;
  const z0 = Math.min(a[1], b[1]) - MARGIN_M;
  const w = Math.ceil(Math.abs(a[0] - b[0]) + 2 * MARGIN_M) + 1;
  const h = Math.ceil(Math.abs(a[1] - b[1]) + 2 * MARGIN_M) + 1;
  const cell = (p: Pt) => Math.round(p[1] - z0) * w + Math.round(p[0] - x0);
  const at = (c: number): Pt => [x0 + (c % w), z0 + Math.floor(c / w)];
  const start = cell(a);
  const goal = cell(b);
  const cameFrom = new Int32Array(w * h).fill(-1);
  cameFrom[goal] = goal;
  const queue = [goal];
  for (let q = 0; q < queue.length && cameFrom[start] < 0; q++) {
    const c = queue[q];
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const x = (c % w) + dx;
      const z = Math.floor(c / w) + dz;
      const n = z * w + x;
      if (x < 0 || z < 0 || x >= w || z >= h || cameFrom[n] >= 0) continue;
      if (n !== start && !clear(x0 + x, z0 + z)) continue;
      cameFrom[n] = c;
      queue.push(n);
    }
  }
  if (cameFrom[start] < 0) return [a, b];
  const steps: Pt[] = [a];
  for (let c = cameFrom[start]; c !== goal; c = cameFrom[c]) steps.push(at(c));
  steps.push(b);
  const out: Pt[] = [a];
  for (let i = 0; i < steps.length - 1; ) {
    let j = steps.length - 1;
    while (j > i + 1 && !wayIsClear(steps[i], steps[j], clear)) j--;
    out.push(steps[j]);
    i = j;
  }
  return out;
}

/** Between a door and its road there may be a house. */
function roundHouses(pts: Pt[], clear: Clear): Pt[] {
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (wayIsClear(pts[i - 1], pts[i], clear)) out.push(pts[i]);
    else out.push(...goRound(pts[i - 1], pts[i], clear).slice(1));
  }
  return out;
}

function standAt(s: Stop, goat: number, out: { x: number; z: number }): void {
  const a = s.yaw + ARC[goat % ARC.length];
  out.x = s.x - Math.sin(a) * s.arc;
  out.z = s.z - Math.cos(a) * s.arc;
}

/** Across a narrow yard they stand closer to the door, so that nobody is in the neighbour's wall. */
function arcAt(s: Stop, clear: Clear): number {
  const at = { x: 0, z: 0 };
  for (let arc = ARC_M; arc >= ARC_LEAST_M; arc -= ARC_STEP_M) {
    const fits = ARC.every((_, goat) => {
      standAt({ ...s, arc }, goat, at);
      return clear(at.x, at.z);
    });
    if (fits) return arc;
  }
  return ARC_M;
}

/** A round is as long backwards, and browsers round its length differently: they must all choose the same way round. */
const SAME_ROUND_M = 0.001;

function shortestRound(legs: Leg[][]): number[] {
  const n = legs.length;
  let best: number[] = [];
  let least = Number.POSITIVE_INFINITY;
  const go = (order: number[], length: number) => {
    if (length > least - SAME_ROUND_M) return;
    if (order.length === n) {
      least = length;
      best = order;
      return;
    }
    for (let i = 0; i < n; i++) if (!order.includes(i)) go([...order, i], length + (order.length ? legs[order[order.length - 1]][i].length : 0));
  };
  go([], 0);
  return best;
}

/** The bus lets them off a little way up the road they will leave by. */
function offTheBus(first: Stop, way: Leg | undefined): { stop: Stop; leg: Leg } {
  const pts: Pt[] = [outside(first)];
  if (way) for (let i = 1; i < way.xs.length && way.at[i - 1] < BUS_M; i++) pts.push([way.xs[i], way.zs[i]]);
  else pts.push(outside(first, BUS_M));
  const [x, z] = pts[pts.length - 1];
  const [px, pz] = pts[pts.length - 2];
  return { stop: { cabin: -1, x, z, yaw: Math.atan2(x - px, z - pz), arc: ARC_M }, leg: legOf(pts.reverse()) };
}

const PORCH_MAX_M = 60;
const PORCH_FROM_DOOR_M = 12;
const PORCH_STEP_M = 1.6;
const BEHIND_DOOR_M = 0.9;
const PORCH_TRIES = 6;

function nearestPoint(l: Leg, p: Pt): { i: number; d: number } {
  let i = 0;
  let d = Number.POSITIVE_INFINITY;
  for (let k = 0; k < l.xs.length - 1; k++) {
    const far = Math.hypot(l.xs[k] - p[0], l.zs[k] - p[1]);
    if (far < d) {
      d = far;
      i = k;
    }
  }
  return { i, d };
}

/** They have changed in a house by that road: from its door they join the way from the bus. */
function outOfAPorch(first: Stop, bus: Leg, porches: readonly Porch[], clear: Clear): { stop: Stop; leg: Leg } | null {
  const near = porches
    .filter((p) => Math.hypot(p.x - first.x, p.z - first.z) >= PORCH_FROM_DOOR_M)
    .map((p) => {
      const out: Pt = [p.x + p.nx * PORCH_STEP_M, p.z + p.nz * PORCH_STEP_M];
      return { p, out, ...nearestPoint(bus, out) };
    })
    .filter(({ d, out }) => d < PORCH_MAX_M && clear(out[0], out[1]))
    .sort((a, b) => a.d - b.d)
    .slice(0, PORCH_TRIES);
  for (const { p, out, i } of near) {
    const way = roundHouses([out, [bus.xs[i], bus.zs[i]]], clear);
    if (way.some((q, k) => k > 0 && !wayIsClear(way[k - 1], q, clear))) continue;
    const rest = bus.xs.slice(i + 1).map((x, k): Pt => [x, bus.zs[i + 1 + k]]);
    const x = p.x - p.nx * BEHIND_DOOR_M;
    const z = p.z - p.nz * BEHIND_DOOR_M;
    return { stop: { cabin: -1, x, z, yaw: Math.atan2(-p.nx, -p.nz), arc: ARC_M }, leg: legOf([[x, z], ...way, ...rest]) };
  }
  return null;
}

/** Finding the ways takes a while on a phone, so it is done one door at a time: call `step` until it returns the route. */
export class RoutePlan {
  private readonly stops: Stop[];
  private readonly legs: Leg[][];
  private from = 0;

  constructor(
    private readonly roads: RoadData[],
    cabins: readonly CabinDoor[],
    private readonly secs: number,
    private readonly clear: Clear,
    private readonly porches: readonly Porch[] = [],
  ) {
    this.stops = cabins.map((c, i) => {
      const stop = { cabin: i, x: c.door[0], z: c.door[1], yaw: c.yaw, arc: ARC_M };
      return { ...stop, arc: arcAt(stop, clear) };
    });
    this.legs = cabins.map(() => []);
  }

  step(): GoatRoute | null {
    const { stops, legs } = this;
    const i = this.from++;
    if (i < stops.length - 1) {
      this.walkFrom(i);
      return null;
    }
    const round = shortestRound(legs);
    const setOut = (order: number[]) => {
      const first = stops[order[0]];
      const ways = order.slice(1).map((to, k) => legs[order[k]][to]);
      const bus = offTheBus(first, ways[0]);
      return { order, ways, bus, porch: outOfAPorch(first, bus.leg, this.porches, this.clear) };
    };
    let { order, ways, bus, porch } = setOut(round);
    if (!porch) {
      const other = setOut([...round].reverse());
      if (other.porch) ({ order, ways, bus, porch } = other);
    }
    const start = porch ?? bus;
    const all = [start.leg, ...ways];
    const walked = all.reduce((t, l) => t + l.secs, 0);
    return {
      stops: [start.stop, ...order.map((k) => stops[k])],
      legs: all,
      staySecs: Math.max(20, (this.secs - walked) / stops.length),
      porch: porch !== null,
    };
  }

  private walkFrom(i: number): void {
    const { stops, legs } = this;
    const from = stops[i];
    const a = outside(from);
    const rest = stops.slice(i + 1);
    const ways = walkRoutes(
      this.roads,
      a,
      [-Math.sin(from.yaw), -Math.cos(from.yaw)],
      rest.map((to) => ({ front: outside(to), door: outside(to) })),
      WALK_MAX_M,
      DOOR_REACH_M,
    );
    rest.forEach((to, k) => {
      const way = ways[k];
      const leg = legOf(roundHouses(way ? [a, ...way.pts] : [a, outside(to)], this.clear));
      legs[i][i + 1 + k] = leg;
      legs[i + 1 + k][i] = backwards(leg);
    });
  }
}

export interface Phase {
  /** the leg being walked, or the one that led to this door */
  leg: number;
  /** seconds since it began */
  t: number;
  atDoor: boolean;
}

export function phaseAt(r: GoatRoute, secs: number, out: Phase): Phase {
  let t = Math.max(0, secs);
  for (let i = 0; i < r.legs.length; i++) {
    const walk = r.legs[i].secs;
    const last = i === r.legs.length - 1;
    if (t < walk || last || t < walk + r.staySecs) {
      out.leg = i;
      out.t = t;
      out.atDoor = t >= walk;
      return out;
    }
    t -= walk + r.staySecs;
  }
  return out;
}

const _a = { x: 0, z: 0 };
const _b = { x: 0, z: 0 };

export function goatAt(r: GoatRoute, p: Phase, goat: number, out: Spot): Spot {
  const leg = r.legs[p.leg];
  const from = r.stops[p.leg];
  const to = r.stops[p.leg + 1];
  const s = Math.min(leg.length, Math.max(0, p.t * PACE - goat * GAP_M));
  if (s >= leg.length) {
    standAt(to, goat, out);
    out.yaw = Math.atan2(out.x - to.x, out.z - to.z);
    out.walking = false;
    return out;
  }
  let i = 1;
  while (i < leg.at.length - 1 && leg.at[i] < s) i++;
  const span = leg.at[i] - leg.at[i - 1] || 1;
  const k = (s - leg.at[i - 1]) / span;
  const dx = leg.xs[i] - leg.xs[i - 1];
  const dz = leg.zs[i] - leg.zs[i - 1];
  out.x = leg.xs[i - 1] + dx * k;
  out.z = leg.zs[i - 1] + dz * k;
  out.yaw = Math.atan2(-dx, -dz);
  out.walking = s > 0;
  const ease = Math.min(EASE_M, leg.length / 2);
  if (s < ease && !(r.porch && p.leg === 0)) {
    standAt(from, goat, _a);
    const w = smooth(s / ease);
    out.x = _a.x + (out.x - _a.x) * w;
    out.z = _a.z + (out.z - _a.z) * w;
    if (!out.walking) out.yaw = Math.atan2(_a.x - from.x, _a.z - from.z);
  } else if (leg.length - s < ease) {
    standAt(to, goat, _b);
    const w = smooth((leg.length - s) / ease);
    out.x = _b.x + (out.x - _b.x) * w;
    out.z = _b.z + (out.z - _b.z) * w;
  }
  return out;
}

/** Still behind the door they set out from. */
export const isIndoors = (r: GoatRoute, p: Phase, goat: number): boolean => r.porch && p.leg === 0 && p.t * PACE <= goat * GAP_M;

/** For the map and the beacon, which ask outside the feature. */
export const goatRoute: { now: GoatRoute | null } = { now: null };
