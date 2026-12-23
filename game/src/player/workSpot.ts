import * as THREE from "three";
import type { SimState } from "../sim/types";
import { driveOf, pushOffVehicle, VEHICLE_PAD_M } from "../sim/vehicleBase";

const BODY_R = 0.3;
const TAKEN_M = 0.9;
const _at = new THREE.Vector3();

/** Whether somebody can be stepped to a spot to work there without a wall or a parked vehicle pushing them out again. */
export function standFree(collide: (at: THREE.Vector3, r: number) => boolean, s: SimState, x: number, y: number, z: number): boolean {
  if (collide(_at.set(x, y, z), BODY_R)) return false;
  for (const q of driveOf(s).vehicles) if (pushOffVehicle(q, _at.set(x, y, z), VEHICLE_PAD_M)) return false;
  return true;
}

export function takenByFriend(friends: Iterable<{ cur?: { x: number; z: number } | null }>, x: number, z: number): boolean {
  for (const { cur } of friends) if (cur && Math.hypot(cur.x - x, cur.z - z) < TAKEN_M) return true;
  return false;
}
