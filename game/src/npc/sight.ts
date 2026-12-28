/** Whether the camera can see a spot (a leaf module: anything that must only change out of sight can use it). */
import * as THREE from "three";

const sph = new THREE.Sphere();

export interface Sight {
  cam: THREE.Vector3;
  frustum: THREE.Frustum;
}

export function unseen(c: Sight, x: number, y: number, z: number, far = 380): boolean {
  const d2 = (x - c.cam.x) ** 2 + (y - c.cam.y) ** 2 + (z - c.cam.z) ** 2;
  if (d2 > far * far) return true;
  sph.center.set(x, y + 1, z);
  sph.radius = 4;
  return !c.frustum.intersectsSphere(sph);
}

const LIP_STEP_M = 12;
const LIP_OVER_HEAD_M = 4;

/** whether the fell itself hides a place from an eye, as beyond the lip where a piste steepens */
export function behindGround(world: { heightAt(x: number, z: number): number }, ex: number, ey: number, ez: number, x: number, y: number, z: number): boolean {
  const dx = x - ex,
    dz = z - ez;
  const far = Math.hypot(dx, dz);
  for (let m = LIP_STEP_M; m < far - LIP_STEP_M; m += LIP_STEP_M) {
    const t = m / far;
    if (world.heightAt(ex + dx * t, ez + dz * t) > ey + (y + LIP_OVER_HEAD_M - ey) * t) return true;
  }
  return false;
}
