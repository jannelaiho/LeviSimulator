import type * as THREE from "three";

const STEP_M = 0.15;
const FAR_STEP_M = 0.4;
const TREE_THICK_M = 1;
const WALL_GAP_M = 0.05;
/** Up to here only what stands as high as this counts, so a snowbank or a crate beside the vehicle does not pull the camera in. */
export const NEAR_LOOK_H = 2.2;
const FAR_FROM = 1 / 3;
const CLOSE_PART = 0.45;
const OVER_RIDER_M = 2.5;
const LOOK_AHEAD_M = 3;
const LOOK_AHEAD_CLOSE_M = 1.2;

type Blocked = (x: number, z: number, y?: number) => boolean;

/** How far behind a vehicle its camera can stand before a wall. Farther back, what is no thicker than a tree does not count, so one passing by does not jerk the picture. */
export function chaseRoom(x: number, y: number, z: number, sx: number, sz: number, dist: number, blocked: Blocked): number {
  const near = dist * FAR_FROM;
  for (let d = STEP_M; d < near; d += STEP_M) if (blocked(x + sx * d, z + sz * d, y + NEAR_LOOK_H)) return Math.max(0, d - STEP_M - WALL_GAP_M);
  const steps = Math.ceil((dist - near) / FAR_STEP_M);
  const step = (dist - near) / steps;
  let front = -1;
  for (let i = 0; i <= steps; i++) {
    const far = near + i * step;
    if (!blocked(x + sx * far, z + sz * far)) {
      front = -1;
      continue;
    }
    if (front < 0) front = far;
    if (far - front < TREE_THICK_M && i < steps) continue;
    let d = Math.max(0, front - step);
    while (d + STEP_M < front && !blocked(x + sx * (d + STEP_M), z + sz * (d + STEP_M))) d += STEP_M;
    d = Math.max(0, d - WALL_GAP_M);
    const usualClosest = dist * CLOSE_PART;
    return d < usualClosest && !tallBetween(x, y, z, sx, sz, d, usualClosest, blocked) ? usualClosest : d;
  }
  return dist;
}

function tallBetween(x: number, y: number, z: number, sx: number, sz: number, from: number, to: number, blocked: Blocked): boolean {
  for (let d = from; d < to; d += STEP_M) if (blocked(x + sx * d, z + sz * d, y + NEAR_LOOK_H)) return true;
  return blocked(x + sx * to, z + sz * to, y + NEAR_LOOK_H);
}

/** 0 with the usual room behind the vehicle, 1 with a wall right behind the driver. */
export function chaseTight(dist: number, usual: number): number {
  return Math.min(1, Math.max(0, 1 - dist / (usual * CLOSE_PART)));
}

/** With no room behind, the camera stands over the driver instead of in the wall. */
export function chaseHeight(flat: number, usual: number, tight: number): number {
  return tight > 0 ? Math.max(flat, flat + (Math.max(usual, OVER_RIDER_M) - flat) * Math.min(1, tight * 2)) : flat;
}

export function chaseLook(tight: number): number {
  return LOOK_AHEAD_M + (LOOK_AHEAD_CLOSE_M - LOOK_AHEAD_M) * tight;
}

/** The camera trails behind where it should be; round a house's corner that way can lead through the house. */
export function keepOutside(pos: THREE.Vector3, to: THREE.Vector3, blocked: Blocked): void {
  for (let i = 0; i < 4 && blocked(pos.x, pos.z, pos.y); i++) pos.lerp(to, i < 3 ? 0.35 : 1);
}

const FORESEEN_S = [0.15, 0.3, 0.45, 0.6, 0.8, 1];
/** The camera trails its place, and a turn grows quicker than it began: it has to be in this long before the wall is. */
const EARLY_S = 0.4;
/** Both by the camera's usual distance, a second. */
const PULL_IN = 1.2;
const PULL_IN_FASTEST = 3;
const LET_OUT = 4;
const RATE_EASE = 12;
const SLIDE_EASE = 6;
const FASTEST_TURN = 3;
const JUMP_M = 15;

/**
 * The room behind a turning vehicle ends all at once where a house's corner comes in between. The camera is on its way in
 * before that, from where the vehicle will be in a moment, so that it does not have to jump out of the wall.
 */
export class ChaseBoom {
  length = 0;
  private slide = 0;
  private x = Number.NaN;
  private z = 0;
  private yaw = 0;
  private vx = 0;
  private vz = 0;
  private turn = 0;

  snap(): void {
    this.x = Number.NaN;
    this.slide = 0;
  }

  /** A taxi stands at the end of its ride at once, while the picture is dark. */
  jumped(x: number, z: number): boolean {
    return Math.hypot(x - this.x, z - this.z) > JUMP_M;
  }

  step(x: number, y: number, z: number, yaw: number, dist: number, dt: number, blocked?: Blocked): number {
    const fresh = Number.isNaN(this.x);
    if (fresh) this.vx = this.vz = this.turn = 0;
    else if (dt > 0) {
      const k = 1 - Math.exp(-RATE_EASE * dt);
      const turned = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) / dt;
      this.vx += ((x - this.x) / dt - this.vx) * k;
      this.vz += ((z - this.z) / dt - this.vz) * k;
      this.turn += (Math.min(FASTEST_TURN, Math.max(-FASTEST_TURN, turned)) - this.turn) * k;
    }
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    const now = blocked ? chaseRoom(x, y, z, Math.sin(yaw), Math.cos(yaw), dist, blocked) : dist;
    if (fresh) return (this.length = now);
    let want = now;
    if (blocked)
      for (const t of FORESEEN_S) {
        const a = yaw + this.turn * t;
        const nx = x + this.vx * t;
        const nz = z + this.vz * t;
        if (blocked(nx, nz, y + NEAR_LOOK_H)) break;
        const sx = Math.sin(a);
        const sz = Math.cos(a);
        const room = chaseRoom(nx, y, nz, sx, sz, dist, blocked);
        if (room >= dist) continue;
        const backedUp = Math.max(0, this.vx * sx + this.vz * sz) * t;
        want = Math.min(want, room + backedUp + dist * PULL_IN * Math.max(0, t - EARLY_S));
      }
    if (want > this.length) this.length += (want - this.length) * (1 - Math.exp(-LET_OUT * dt));
    else this.length = Math.max(want, this.length - dist * PULL_IN_FASTEST * dt);
    return (this.length = Math.min(this.length, now));
  }

  /** The sideways slide of a car counts only from a certain speed on, and the view must not snap round when it is reached. */
  slideTo(slip: number, dt: number): number {
    return (this.slide += (slip - this.slide) * (1 - Math.exp(-SLIDE_EASE * dt)));
  }
}
