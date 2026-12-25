import type { Path } from "../events/path";
import { placeOf } from "./sim";

export interface Wide {
  readonly x: number;
  readonly z: number;
  readonly prop: { readonly active: boolean };
}

/** Leaves the team clear of a village bus in its lane, and of a car that meets them both. */
export const LEAN_M = 0.4;
/** A long bus cuts the corners of the road, so the team moves further over where it bends. */
export const LEAN_MOST_M = 0.98;
const PER_BEND = 1.7;
const BEND_M = 24;
const LOOK_M = 130;
const ON_ROAD_M = 4;
const LEAN_PER_M = 0.05;
const JUMP_M = 5;

const lead = [0, 0, 0, 0];
const on = { s: 0, side: 0, away: 0 };

function project(road: Path, x: number, z: number): void {
  const { pts, cum } = road;
  on.away = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      dx = pts[i][0] - a[0],
      dz = pts[i][1] - a[1],
      len = Math.hypot(dx, dz) || 1;
    const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (len * len)));
    const ox = x - a[0] - dx * u,
      oz = z - a[1] - dz * u,
      away = Math.hypot(ox, oz);
    if (away >= on.away) continue;
    on.away = away;
    on.s = cum[i - 1] + len * u;
    on.side = Math.sign(oz * dx - ox * dz);
  }
}

/** How much the road turns near `s`, in radians. */
function bendNear(road: Path, s: number): number {
  const { pts, cum } = road;
  let turn = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    if (Math.abs(cum[i] - s) > BEND_M) continue;
    const ax = pts[i][0] - pts[i - 1][0],
      az = pts[i][1] - pts[i - 1][1],
      bx = pts[i + 1][0] - pts[i][0],
      bz = pts[i + 1][1] - pts[i][1];
    turn += Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
  }
  return turn;
}

/** How far the team runs to the right of the middle of the road, seen along the road, to let the nearest bus by. */
export function leanWanted(road: Path, stop: number, dist: number, buses: readonly Wide[]): number {
  const { s } = placeOf(road, stop, dist);
  road.at(s, lead);
  let near = LOOK_M,
    side = 0;
  for (const b of buses) {
    if (!b.prop.active || Math.hypot(b.x - lead[0], b.z - lead[1]) > near) continue;
    project(road, b.x, b.z);
    const far = Math.abs(on.s - s);
    if (on.away > ON_ROAD_M || far >= near) continue;
    near = far;
    side = -on.side;
  }
  return side && side * Math.min(LEAN_MOST_M, LEAN_M + PER_BEND * bendNear(road, s));
}

/** Changes only as the dogs run, so a team that sits does not slide. */
export class Lean {
  now = 0;
  private last = NaN;

  forget(): void {
    this.last = NaN;
  }

  follow(road: Path, stop: number, dist: number, buses: readonly Wide[]): number {
    const want = leanWanted(road, stop, dist, buses);
    const ran = Math.abs(dist - this.last);
    this.last = dist;
    if (!(ran < JUMP_M)) this.now = want;
    else this.now += Math.max(-ran * LEAN_PER_M, Math.min(ran * LEAN_PER_M, want - this.now));
    return this.now;
  }
}
