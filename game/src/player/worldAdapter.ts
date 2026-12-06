/** Adapts the render-side World (three.js) to the plain SimWorld interface the sim uses. */
import * as THREE from "three";
import type { PisteData, World } from "../types";
import type { LiftPath, SimWorld, Vec3 } from "../sim";
import { collideThin } from "../world/thinSolids"; // (solid) lamp posts and poles: on foot only

export function makeSimWorld(world: World): SimWorld {
  const tmpN = new THREE.Vector3();
  const tmpP = new THREE.Vector3();
  const paths = new Map<string, LiftPath | null>();

  // pisteAt / isOnRoad can be expensive: only re-query after moving a few metres.
  let pX = 1e9,
    pZ = 1e9,
    pRes: PisteData | null = null;
  let rX = 1e9,
    rZ = 1e9,
    rRes = false;
  let fX = 1e9,
    fZ = 1e9,
    fRes = false; // (pathski)

  return {
    features: world.features,
    heightAt: (x, z) => world.heightAt(x, z),
    normalAt(x, z, out: Vec3) {
      world.normalAt(x, z, tmpN);
      out.x = tmpN.x;
      out.y = tmpN.y;
      out.z = tmpN.z;
      return out;
    },
    pisteAt(x, z) {
      if (Math.abs(x - pX) + Math.abs(z - pZ) > 3) {
        pX = x;
        pZ = z;
        pRes = world.pisteAt(x, z);
      }
      return pRes;
    },
    isOnRoad(x, z) {
      if (Math.abs(x - rX) + Math.abs(z - rZ) > 2) {
        rX = x;
        rZ = z;
        rRes = world.isOnRoad(x, z);
      }
      return rRes;
    },
    isOnPath(x, z) {
      // (pathski)
      if (Math.abs(x - fX) + Math.abs(z - fZ) > 2) {
        fX = x;
        fZ = z;
        fRes = world.isOnPath?.(x, z) ?? false;
      }
      return fRes;
    },
    collide(pos: Vec3, r: number, feetY?: number) {
      tmpP.set(pos.x, pos.y, pos.z);
      const hit = world.collide(tmpP, r, feetY); // (climb) feetY
      pos.x = tmpP.x;
      pos.z = tmpP.z;
      return hit;
    },
    collideThin: (pos: Vec3, r: number) => collideThin(pos, r), // (solid)
    snowBankAt: (x, z) => world.snowBankAt?.(x, z) ?? 0, // (banks)
    climbShapes: (x, z, r, out) => world.climbShapes?.(x, z, r, out) ?? 0, // (climb)
    liftPath(id: string) {
      if (paths.has(id)) return paths.get(id)!;
      const lift = world.features.lifts.find((l) => l.id === id);
      let res: LiftPath | null = null;
      if (lift) {
        const pts = world.liftPath(lift).map((v) => ({ x: v.x, y: v.y, z: v.z }));
        if (pts.length >= 2) {
          const cum = [0];
          for (let i = 1; i < pts.length; i++) {
            cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z));
          }
          res = { type: lift.type, name: lift.name, points: pts, cum, total: cum[cum.length - 1] };
        }
      }
      paths.set(id, res);
      return res;
    },
  };
}
