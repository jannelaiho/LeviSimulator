import * as THREE from "three";
import type { GameWorld } from "../features/context";

const RINGS_M = [16, 20, 24, 29, 34, 40, 47];
const TURNS = 24;

export interface StandPlace {
  x: number;
  z: number;
  yaw: number;
}

/** A free spot near the village square for a board on posts, facing the square, with room to stand before it. `apart` metres from each of `others`. */
export function standPlace(world: GameWorld, others: readonly { x: number; z: number }[] = [], apart = 0): StandPlace | null {
  const [sx, sz] = world.stats.square;
  const probe = new THREE.Vector3();
  const free = (x: number, z: number, r: number): boolean => {
    probe.set(x, 0, z);
    return !world.collide(probe, r) && !world.isOnRoad(x, z) && !world.keepClear.hit(x, z, r) && !world.placement?.occHit(x, z, r);
  };
  for (const r of RINGS_M)
    for (let i = 0; i < TURNS; i++) {
      const a = (i / TURNS) * Math.PI * 2;
      const x = sx + Math.sin(a) * r,
        z = sz + Math.cos(a) * r;
      const fx = -Math.sin(a),
        fz = -Math.cos(a);
      if (others.some((o) => Math.hypot(o.x - x, o.z - z) < apart)) continue;
      if (world.isOnPath?.(x, z) || !free(x, z, 1.1) || !free(x + fx * 1.8, z + fz * 1.8, 0.8) || !free(x + fx * 3.4, z + fz * 3.4, 0.6)) continue;
      return { x, z, yaw: Math.atan2(fx, fz) };
    }
  return null;
}
