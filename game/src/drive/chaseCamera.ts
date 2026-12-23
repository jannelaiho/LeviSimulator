import type * as THREE from "three";

const STEP_M = 0.15;
const WALL_GAP_M = 0.05;
/** Up to here only what stands as high as this counts, so a snowbank or a crate beside the vehicle does not pull the camera in. */
export const NEAR_LOOK_H = 2.2;
const FAR_FROM = 1 / 3;
const CLOSE_PART = 0.45;
const OVER_RIDER_M = 2.5;
const LOOK_AHEAD_M = 3;
const LOOK_AHEAD_CLOSE_M = 1.2;

type Blocked = (x: number, z: number, y?: number) => boolean;

/** How far behind a vehicle its camera can stand before a wall. Farther back only every sixth is looked at, so a thin tree passing by does not jerk the picture. */
export function chaseRoom(x: number, y: number, z: number, sx: number, sz: number, dist: number, blocked: Blocked): number {
  const near = dist * FAR_FROM;
  for (let d = STEP_M; d < near; d += STEP_M) if (blocked(x + sx * d, z + sz * d, y + NEAR_LOOK_H)) return Math.max(0, d - STEP_M - WALL_GAP_M);
  for (let i = 2; i <= 6; i++) {
    const far = (dist * i) / 6;
    if (!blocked(x + sx * far, z + sz * far)) continue;
    let d = far - dist / 6;
    while (d + STEP_M < far && !blocked(x + sx * (d + STEP_M), z + sz * (d + STEP_M))) d += STEP_M;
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
