import type { SimState } from "../sim/types";
import { VEHICLE_SPECS } from "../sim/vehicleBase";
import { setThinSolids } from "../world/thinSolids";

const PARKED_SNOWMOBILE: SledShape = {
  owner: "ownsled:parked",
  halfW: VEHICLE_SPECS.snowmobile.wid / 2,
  halfL: VEHICLE_SPECS.snowmobile.len / 2,
};
const TOP_M = 1;
/** the collision lets feet this close to the top step on */
const STEP_M = 0.45;
const BODY_R = 0.4;
const NEAR_M = 8;
/** metres inside a solid sled before it lets go: ordinary contact is pushed out again every tick, so only someone pinned gets this deep */
const PINNED_M = 0.25;

export interface SledShape {
  owner: string;
  halfW: number;
  halfL: number;
  /** Never vaulted or stood on, for a sled with somebody sitting in it. */
  wall?: boolean;
}

export interface Stand {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  solid: boolean;
}

/** How far a circle reaches into the sled, in metres; 0 or less is clear of it. */
export function depthIn(q: Stand, x: number, z: number, r: number, shape = PARKED_SNOWMOBILE): number {
  const dx = x - q.x,
    dz = z - q.z;
  const c = Math.cos(q.yaw),
    s = Math.sin(q.yaw);
  const ox = Math.abs(dx * c - dz * s) - shape.halfW,
    oz = Math.abs(dx * s + dz * c) - shape.halfL;
  if (ox <= 0 && oz <= 0) return r - Math.max(ox, oz);
  return r - Math.hypot(Math.max(0, ox), Math.max(0, oz));
}

function vehiclesDepth(q: Stand, s: SimState, shape: SledShape): number {
  let worst = -Infinity;
  if (!s.drive) return worst;
  for (const v of s.drive.vehicles) {
    if (Math.abs(v.x - q.x) > NEAR_M || Math.abs(v.z - q.z) > NEAR_M) continue;
    const sp = VEHICLE_SPECS[v.kind];
    const r = sp.wid / 2;
    const off = Math.max(0, sp.len / 2 - r);
    for (let i = -1; i <= 1; i++) worst = Math.max(worst, depthIn(q, v.x - Math.sin(v.yaw) * off * i, v.z - Math.cos(v.yaw) * off * i, r, shape));
  }
  return worst;
}

function playerDepth(q: Stand, s: SimState, shape: SledShape): number {
  const p = s.player;
  if (s.interior || p.clm || Math.abs(p.x - q.x) > NEAR_M || Math.abs(p.z - q.z) > NEAR_M) return -Infinity;
  if (p.mode === "drive" && s.drive && s.drive.current >= 0) return -Infinity;
  if (p.y >= q.y + TOP_M - STEP_M) {
    // the collision knows no height for a skier in the air: let them fly over
    return p.mode === "ski" && !p.grounded && !p.perch ? Infinity : -Infinity;
  }
  return depthIn(q, p.x, p.z, BODY_R, shape);
}

/**
 * Makes parked sleds solid: the other players' snowmobiles unless given another shape. A sled that turns up on top of the player or one of their vehicles stays
 * open until they are clear of it, and one that pins somebody against a wall opens again.
 */
export class SledSolids {
  private readonly boxes: number[] = [];
  private readonly heights: number[] = [];
  private count = 0;

  constructor(private readonly shape: SledShape = PARKED_SNOWMOBILE) {}

  /** `moved`: the stands were placed anew, so their boxes have to be published again. */
  update(stands: readonly Stand[], s: SimState, moved: boolean): void {
    let changed = moved || stands.length !== this.count;
    for (const q of stands) {
      const solid = Math.max(playerDepth(q, s, this.shape), vehiclesDepth(q, s, this.shape)) <= (q.solid ? PINNED_M : 0);
      if (solid === q.solid) continue;
      q.solid = solid;
      changed = true;
    }
    if (changed) this.publish(stands);
  }

  private publish(stands: readonly Stand[]): void {
    this.count = stands.length;
    this.boxes.length = this.heights.length = 0;
    for (const q of stands) {
      if (!q.solid) continue;
      this.boxes.push(q.x, q.z, this.shape.halfW, this.shape.halfL, q.yaw);
      this.heights.push(q.y, TOP_M);
    }
    setThinSolids(this.shape.owner, this.boxes, this.shape.wall ? undefined : this.heights);
  }

  /** Asks about the ground as if no parked sled stood on it. */
  without<T>(ask: () => T): T {
    setThinSolids(this.shape.owner, []);
    const answer = ask();
    setThinSolids(this.shape.owner, this.boxes, this.shape.wall ? undefined : this.heights);
    return answer;
  }

  dispose(): void {
    this.count = 0;
    setThinSolids(this.shape.owner, []);
  }
}
