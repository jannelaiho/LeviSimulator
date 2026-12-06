/**
 * A free spot to put a player down next to someone: the "near players" start (src/social/spawnNear.ts) and the
 * meet-up beam (src/social/meetup.ts). Placement only; who goes where is the caller's business.
 */
import * as THREE from "three";
import type { World } from "../types";

const POS = new THREE.Vector3();

/**
 * Rings of candidates round x/z, not pushed by buildings, within 2.5 m of their height, off the pistes (a piste spot
 * only as the fallback). skip = extra hard test (true = never use); face = a heading (yaw) whose candidates come first per ring.
 */
export function freeSpotNear(
  w: World,
  x: number,
  z: number,
  rings: number[],
  skip?: (x: number, z: number) => boolean,
  face?: number,
): [number, number] | null {
  const h0 = w.heightAt(x, z);
  let fallback: [number, number] | null = null;
  for (const r of rings) {
    const n = r === 0 ? 1 : 16;
    const order = [...Array(n).keys()].map((i) => (i / n) * Math.PI * 2 + r * 0.7);
    if (face !== undefined) {
      const fa = Math.atan2(-Math.cos(face), -Math.sin(face)); // forward (-sin yaw, -cos yaw) as an angle of (cos a, sin a)
      const off = (a: number) => Math.abs(Math.atan2(Math.sin(a - fa), Math.cos(a - fa)));
      order.sort((a, b) => off(a) - off(b));
    }
    for (const a of order) {
      const cx = x + Math.cos(a) * r,
        cz = z + Math.sin(a) * r;
      POS.set(cx, 0, cz);
      if (w.collide(POS, 0.5) || Math.abs(POS.x - cx) + Math.abs(POS.z - cz) > 1e-6) continue;
      if (Math.abs(w.heightAt(cx, cz) - h0) > 2.5) continue;
      if (skip?.(cx, cz)) continue;
      if (w.pisteAt(cx, cz)) {
        fallback ??= [cx, cz];
        continue;
      }
      return [cx, cz];
    }
  }
  return fallback;
}
