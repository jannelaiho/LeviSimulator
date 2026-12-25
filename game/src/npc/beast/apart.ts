import * as THREE from "three";
import type { World } from "../../types";

const TRUNK_M = 0.6;
const GIRTH_M = 0.26;

export interface DeerSpot {
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

export const PUSH = { x: 0, z: 0 };

/** Whether two reindeer stand in each other; `PUSH` is then how far `b` has to go from `a`. */
export function deerOverlap(a: DeerSpot, b: DeerSpot): boolean {
  if (Math.abs(a.x - b.x) > 2.4 || Math.abs(a.z - b.z) > 2.4) return false;
  let deepest = 0;
  const least = GIRTH_M * (a.scale + b.scale);
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      const x = b.x - Math.sin(b.yaw) * TRUNK_M * b.scale * j - a.x + Math.sin(a.yaw) * TRUNK_M * a.scale * i,
        z = b.z - Math.cos(b.yaw) * TRUNK_M * b.scale * j - a.z + Math.cos(a.yaw) * TRUNK_M * a.scale * i;
      const d = Math.hypot(x, z);
      if (least - d <= deepest) continue;
      deepest = least - d;
      PUSH.x = x / (d || 1);
      PUSH.z = z / (d || 1);
    }
  if (!deepest) return false;
  // the deepest spot alone pushes a pair that stands crosswise to and fro
  const between = Math.hypot(b.x - a.x, b.z - a.z);
  PUSH.x += between > 1e-3 ? (b.x - a.x) / between : 1;
  PUSH.z += between > 1e-3 ? (b.z - a.z) / between : 0;
  const part = deepest / (Math.hypot(PUSH.x, PUSH.z) || 1);
  PUSH.x *= part;
  PUSH.z *= part;
  return true;
}

const AT = new THREE.Vector3();
/** Moves `d` by (x, z), `most` metres at most, and not into anything solid. */
export function giveWay(world: Pick<World, "collide">, d: DeerSpot, x: number, z: number, most: number): void {
  const part = Math.min(1, most / (Math.hypot(x, z) || 1));
  AT.set(d.x + x * part, 0, d.z + z * part);
  world.collide(AT, 0.45 * d.scale);
  if (!(Math.hypot(AT.x - d.x, AT.z - d.z) <= most * 2)) return;
  d.x = AT.x;
  d.z = AT.z;
}
