/**
 * Space that things placed by rule must leave empty: the ground in front of a door and the way out to the street,
 * and the queue in front of a serving counter (ticket booths, rental huts, market stalls). Parked cars and
 * decorations ask it before they stand somewhere. It holds no solids: walking into a zone is fine.
 */
import type { VenueData } from "../types";

/** Metres round a venue door that stay empty. */
export const VENUE_DOOR_R = 3;
/** The way out of a venue door: this far out along the door's normal, this wide either side of it. */
export const VENUE_PATH_M = 6;
export const VENUE_PATH_HALF = 2;
/** The same for an ordinary building door (homes, shops' back doors). */
export const DOOR_R = 1.5;
export const DOOR_PATH_M = 3;
export const DOOR_PATH_HALF = 1;
/** How deep the queue in front of a counter is. */
export const COUNTER_QUEUE_M = 4;

const CELL = 16;

/** A door as the town draws it: (x, z) on the wall, (nx, nz) the outward normal. */
export interface DoorLike {
  x: number;
  z: number;
  nx: number;
  nz: number;
  venue?: VenueData;
}

/** Capsules (a segment and a radius) in a coarse grid. */
export class KeepClear {
  /** flat [ax, az, bx, bz, r] */
  private readonly caps: number[] = [];
  private readonly cells = new Map<number, number[]>();

  get count(): number {
    return this.caps.length / 5;
  }

  /** The capsule zones as flat [ax, az, bx, bz, r] (tests and audits). */
  get zones(): readonly number[] {
    return this.caps;
  }

  /** A segment from (ax, az) to (bx, bz) with everything within r of it. */
  capsule(ax: number, az: number, bx: number, bz: number, r: number): void {
    const i = this.caps.length;
    this.caps.push(ax, az, bx, bz, r);
    const x0 = Math.floor((Math.min(ax, bx) - r) / CELL),
      x1 = Math.floor((Math.max(ax, bx) + r) / CELL),
      z0 = Math.floor((Math.min(az, bz) - r) / CELL),
      z1 = Math.floor((Math.max(az, bz) + r) / CELL);
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        const k = key(cx, cz);
        const l = this.cells.get(k);
        if (l) l.push(i);
        else this.cells.set(k, [i]);
      }
  }

  /** A door: a circle round it and the way out along its normal. */
  door(d: DoorLike): void {
    const venue = !!d.venue;
    const r = venue ? VENUE_DOOR_R : DOOR_R;
    const len = venue ? VENUE_PATH_M : DOOR_PATH_M;
    const half = venue ? VENUE_PATH_HALF : DOOR_PATH_HALF;
    this.capsule(d.x, d.z, d.x, d.z, r);
    this.capsule(d.x, d.z, d.x + d.nx * len, d.z + d.nz * len, half);
  }

  /**
   * Every drawn door, and the door of every venue the town draws no door for (its entrance point from the map
   * data, facing away from the venue's centre).
   */
  doors(drawn: readonly DoorLike[], venues: readonly VenueData[]): void {
    const hasDoor = new Set<VenueData>();
    for (const d of drawn) {
      this.door(d);
      if (d.venue) hasDoor.add(d.venue);
    }
    for (const v of venues) {
      if (hasDoor.has(v)) continue;
      const ox = v.door[0] - v.x,
        oz = v.door[1] - v.z;
      const l = Math.hypot(ox, oz) || 1;
      this.door({ x: v.door[0], z: v.door[1], nx: ox / l, nz: oz / l, venue: v });
    }
  }

  /**
   * The queue in front of a counter. (x, z, yaw) is the thing's centre and heading (the counter faces
   * (sin yaw, cos yaw)); the counter is `front` m ahead of the centre and `halfWidth` m either side.
   */
  counter(x: number, z: number, yaw: number, front: number, halfWidth: number, depth = COUNTER_QUEUE_M): void {
    const fx = Math.sin(yaw),
      fz = Math.cos(yaw);
    const ax = x + fx * front,
      az = z + fz * front;
    this.capsule(ax, az, ax + fx * depth, az + fz * depth, halfWidth);
  }

  /** Does a circle of radius r at (x, z) reach into any zone? */
  hit(x: number, z: number, r: number): boolean {
    const x0 = Math.floor((x - r) / CELL),
      x1 = Math.floor((x + r) / CELL),
      z0 = Math.floor((z - r) / CELL),
      z1 = Math.floor((z + r) / CELL);
    const c = this.caps;
    for (let cz = z0; cz <= z1; cz++)
      for (let cx = x0; cx <= x1; cx++) {
        const l = this.cells.get(key(cx, cz));
        if (!l) continue;
        for (let j = 0; j < l.length; j++) {
          const i = l[j];
          const rr = c[i + 4] + r;
          if (segDistSq(x, z, c[i], c[i + 1], c[i + 2], c[i + 3]) < rr * rr) return true;
        }
      }
    return false;
  }

  /**
   * Does a box reach into any zone? Centre (x, z), heading yaw (its length along (sin yaw, cos yaw)), half
   * width hw and half length hl. The box is covered by circles of radius hw along its length.
   */
  hitBox(x: number, z: number, yaw: number, hw: number, hl: number): boolean {
    const fx = Math.sin(yaw),
      fz = Math.cos(yaw);
    const reach = Math.max(0, hl - hw);
    const n = Math.max(1, Math.ceil(reach / hw));
    for (let k = -n; k <= n; k++) {
      const s = (reach * k) / n;
      // a circle of radius hw·√2 covers the box's full width between two centres hw apart
      if (this.hit(x + fx * s, z + fz * s, hw * Math.SQRT2)) return true;
    }
    return false;
  }
}

function key(cx: number, cz: number): number {
  return cz * 100003 + cx;
}

function segDistSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const ux = bx - ax,
    uz = bz - az;
  const L = ux * ux + uz * uz;
  const t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * ux + (pz - az) * uz) / L)) : 0;
  const dx = px - ax - ux * t,
    dz = pz - az - uz * t;
  return dx * dx + dz * dz;
}
