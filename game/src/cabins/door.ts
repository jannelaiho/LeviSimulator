import * as THREE from "three";

/** metres a drawn door may sit from the building's outline and still be that building's */
const DOOR_ON_WALL_M = 1.2;

export function drawnDoor(
  pts: [number, number][],
  doors: readonly { x: number; z: number; nx: number; nz: number }[],
  collide: (p: THREE.Vector3, r: number) => boolean,
): { door: [number, number]; yaw: number } | null {
  let best: (typeof doors)[number] | null = null;
  let bd = DOOR_ON_WALL_M;
  for (const d of doors) {
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % pts.length];
      const len2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((d.x - ax) * (bx - ax) + (d.z - az) * (bz - az)) / len2));
      const dist = Math.hypot(ax + (bx - ax) * t - d.x, az + (bz - az) * t - d.z);
      if (dist < bd) {
        bd = dist;
        best = d;
      }
    }
  }
  if (!best) return null;
  const p = new THREE.Vector3();
  let x = best.x + best.nx * 0.8,
    z = best.z + best.nz * 0.8;
  for (let k = 0.8; k < 4; k += 0.3) {
    x = best.x + best.nx * k;
    z = best.z + best.nz * k;
    p.set(x, 0, z);
    if (!collide(p, 0.5)) break;
  }
  return { door: [x, z], yaw: Math.atan2(-best.nx, -best.nz) };
}
