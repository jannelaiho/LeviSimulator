import * as THREE from "three";

const SHADOW_SEEN_M = 80;
const PAD_PER_M = 0.06;
const SPOT = new THREE.Vector3();
const TIP = new THREE.Vector3();
const TO_LIGHT = new THREE.Vector3(0, 1, 0);
let shadowM = Number.POSITIVE_INFINITY;

/** How far from its owner a shadow can fall, in metres: 0 without shadows, endless until the light is known. */
export function setShadowReach(metres: number, toLight?: THREE.Vector3): void {
  shadowM = metres;
  if (toLight) TO_LIGHT.copy(toLight);
}

/** Neither the things within `radius` of the point nor their shadows can be in the picture. */
export function outOfSight(frustum: THREE.Frustum, x: number, y: number, z: number, radius: number, dist: number): boolean {
  const near = dist <= SHADOW_SEEN_M;
  if (near && shadowM === Number.POSITIVE_INFINITY) return false;
  const r = radius + dist * PAD_PER_M;
  SPOT.set(x, y, z);
  TIP.copy(SPOT);
  if (near) TIP.addScaledVector(TO_LIGHT, -shadowM);
  for (const plane of frustum.planes) if (plane.distanceToPoint(SPOT) < -r && plane.distanceToPoint(TIP) < -r) return true;
  return false;
}
