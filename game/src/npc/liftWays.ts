import { dist2 } from "../sim/dist";
import type { Pt } from "../types";

/** The top of a lift, with the way it goes there. */
export interface LiftTop {
  x: number;
  z: number;
  ux: number;
  uz: number;
}
export interface RunLine {
  pts: Float32Array;
  n: number;
}
export interface Ground {
  heightAt(x: number, z: number): number;
  free(x: number, z: number): boolean;
  /** metres to the nearest other lift people are towed along */
  towAt(x: number, z: number): number;
}
export interface LiftWay {
  pts: Pt[];
  run: number;
  /** the point of the run where the way joins it */
  at: number;
}

const RUN_STEP = 4;
const NEAR_M = 120;
const LEFT_OF_RUN = 12;
const JOIN_EVERY = 3;
const SAMPLE_M = 2;
const HANDLES = [0.35, 0.7, 1.1];
const STATION_M = 5;
const OWN_LINE_M = 6;
const OWN_LINE_BACK_M = 60;
const MAX_TURN = 0.42;
const MAX_CLIMB = 0.25;
const TOW_M = 4;
const TURN_COST = 6;
const CLIMB_COST = 12;
const DROP_COST = 4;
const EASY_DROP = 0.35;
const TOW_COST = 6;
const MAX_WAYS = 3;
const WORSE = 1.5;

/** Ways a skier can take from the top of a lift onto the runs nearby, best first, each onto another run. It stops between tries, so it can be spread over frames. */
export function* planLiftWays(top: LiftTop, runs: readonly RunLine[], ground: Ground): Generator<void, LiftWay[]> {
  const found: { way: LiftWay; cost: number }[] = [];
  for (let i = 0; i < runs.length; i++) {
    const tries = curvesOnto(top, runs[i]);
    let best = Infinity;
    let way: LiftWay | null = null;
    for (const t of tries) {
      if (t.cost >= best) break;
      yield;
      const cost = t.cost + groundCost(t.pts, top, ground, best - t.cost);
      if (cost >= best) continue;
      best = cost;
      way = { pts: t.pts, run: i, at: t.at };
    }
    if (way) found.push({ way, cost: best });
  }
  found.sort((p, q) => p.cost - q.cost);
  return found
    .filter((f) => f.cost < found[0].cost * WORSE + RUN_STEP)
    .slice(0, MAX_WAYS)
    .map((f) => f.way);
}

interface Try {
  pts: Pt[];
  at: number;
  cost: number;
}

function curvesOnto(top: LiftTop, run: RunLine): Try[] {
  const tries: Try[] = [];
  for (let j = 1; j < run.n - LEFT_OF_RUN; j += JOIN_EVERY) {
    const x = run.pts[j * 2],
      z = run.pts[j * 2 + 1];
    const d = dist2(x - top.x, z - top.z);
    if (d > NEAR_M) continue;
    const tx = run.pts[j * 2 + 2] - x,
      tz = run.pts[j * 2 + 3] - z;
    const l = dist2(tx, tz) || 1;
    for (const a of HANDLES)
      for (const b of HANDLES) {
        const pts = curve(top, x, z, tx / l, tz / l, Math.max(8, a * d), Math.max(6, b * d));
        const cost = shapeCost(pts);
        if (cost < Infinity) tries.push({ pts, at: j, cost });
      }
  }
  return tries.sort((p, q) => p.cost - q.cost);
}

function curve(top: LiftTop, x: number, z: number, tx: number, tz: number, h0: number, h1: number): Pt[] {
  const ax = top.x + top.ux * h0,
    az = top.z + top.uz * h0,
    bx = x - tx * h1,
    bz = z - tz * h1;
  const long = h0 + dist2(bx - ax, bz - az) + h1;
  const n = Math.max(4, Math.ceil(long / SAMPLE_M));
  const pts: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n,
      s = 1 - t;
    const w0 = s * s * s,
      w1 = 3 * s * s * t,
      w2 = 3 * s * t * t,
      w3 = t * t * t;
    pts.push([top.x * w0 + ax * w1 + bx * w2 + x * w3, top.z * w0 + az * w1 + bz * w2 + z * w3]);
  }
  return pts;
}

function shapeCost(pts: readonly Pt[]): number {
  let cost = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1];
    const dx = pts[k][0] - ax,
      dz = pts[k][1] - az;
    cost += dist2(dx, dz);
    if (k < 2) continue;
    const px = ax - pts[k - 2][0],
      pz = az - pts[k - 2][1];
    const turn = Math.abs(Math.atan2(px * dz - pz * dx, px * dx + pz * dz));
    if (turn > MAX_TURN) return Infinity;
    cost += turn * TURN_COST;
  }
  return cost;
}

function groundCost(pts: readonly Pt[], top: LiftTop, ground: Ground, limit: number): number {
  let cost = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1],
      [bx, bz] = pts[k];
    const ox = bx - top.x,
      oz = bz - top.z;
    if (dist2(ox, oz) < STATION_M) continue;
    const along = ox * top.ux + oz * top.uz;
    if (along < 0 && along > -OWN_LINE_BACK_M && Math.abs(ox * top.uz - oz * top.ux) < OWN_LINE_M) return Infinity;
    if (!ground.free(bx, bz)) return Infinity;
    const long = dist2(bx - ax, bz - az) || 1;
    const rise = ground.heightAt(bx, bz) - ground.heightAt(ax, az);
    if (rise > MAX_CLIMB * long) return Infinity;
    cost += rise > 0 ? rise * CLIMB_COST : Math.max(0, -rise - EASY_DROP * long) * DROP_COST;
    if (ground.towAt(bx, bz) < TOW_M) cost += TOW_COST;
    if (cost >= limit) return Infinity;
  }
  return cost;
}
