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
