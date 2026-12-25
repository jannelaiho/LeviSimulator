import type { Path } from "../events/path";
import { LEAN_MOST_M, placeOf, TEAM_LONG, turnNear } from "./sim";

export interface Wide {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly active: boolean;
  readonly type: number;
}

/** Leaves the team clear of a village bus in its lane, and of a car that meets them both. */
export const LEAN_M = 0.4;
/** A long bus cuts the corners of the road, so the team moves further over where it bends: LEAN_MOST_M, in a file. Turning, it needs the whole other half of the road. */
export const LEAN_TURN_M = 1.95;
const TURN_AHEAD_M = 45;
const TURN_OUT_M = 6;
const PER_BEND = 0.85;
const BEND_M = 24;
/** How far from the leader a bus counts: one that comes towards the team, one that goes its way, one that has met it. */
const COMES_M = 65;
const ALONG_M = 35;
const MET_M = 20;
/** The team is slow when it turns, and a bus from either side passes all of it. */
const TURNING_M = 120;
/** With a bus this near on either side the team stays in the middle. */
const BETWEEN_M = 30;
const ON_ROAD_M = 4;
const LEAN_PER_M = 0.1;
const SHUFFLE_MPS = 0.25;
const JUMP_M = 5;

const BUS = 2;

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
  const { s, dir } = placeOf(road, stop, dist);
  road.at(s, lead);
  const turn = turnNear(road, stop, dist);
  const turns = turn > -TURN_AHEAD_M && turn < TEAM_LONG + TURN_OUT_M;
  const reach = turns ? TURNING_M : COMES_M;
  let near = reach,
    right = reach,
    left = reach,
    side = 0;
  for (const b of buses) {
    if (!b.active || b.type !== BUS || Math.hypot(b.x - lead[0], b.z - lead[1]) > reach) continue;
    project(road, b.x, b.z);
    const far = Math.abs(on.s - s);
    if (on.away > ON_ROAD_M || far >= reach) continue;
    const alike = (-Math.sin(b.yaw) * lead[2] - Math.cos(b.yaw) * lead[3]) * dir;
    if (!turns && far > (alike > 0 ? ALONG_M : (on.s - s) * dir < 0 ? MET_M : COMES_M)) continue;
    if (on.side > 0) right = Math.min(right, far);
    else left = Math.min(left, far);
    if (far >= near) continue;
    near = far;
    side = -on.side;
  }
  if (Math.max(left, right) < BETWEEN_M) return 0;
  if (turns) return side * LEAN_TURN_M;
  return side && side * Math.min(LEAN_MOST_M, LEAN_M + PER_BEND * bendNear(road, s));
}

/** Changes as the dogs run. A team that stands only shuffles out of the way, and then stays there. */
export class Lean {
  now = 0;
  private last = NaN;
  private lastSecs = 0;

  forget(): void {
    this.last = NaN;
  }

  follow(road: Path, stop: number, dist: number, buses: readonly Wide[], secs: number): number {
    const want = leanWanted(road, stop, dist, buses);
    const ran = Math.abs(dist - this.last);
    const passed = Math.max(0, secs - this.lastSecs);
    this.last = dist;
    this.lastSecs = secs;
    if (!(ran < JUMP_M)) this.now = want;
    else {
      const most = Math.max(ran * LEAN_PER_M, want ? Math.min(passed, 0.25) * SHUFFLE_MPS : 0);
      this.now += Math.max(-most, Math.min(most, want - this.now));
    }
    return this.now;
  }
}
