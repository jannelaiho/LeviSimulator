import * as THREE from "three";

const e = new THREE.Euler();
const t = new THREE.Matrix4();

export function loc(
  out: THREE.Matrix4,
  parent: THREE.Matrix4,
  tx: number,
  ty: number,
  tz: number,
  rx: number,
  ry: number,
  rz: number,
  order: THREE.EulerOrder,
): THREE.Matrix4 {
  e.set(rx, ry, rz, order);
  t.makeRotationFromEuler(e);
  t.elements[12] = tx;
  t.elements[13] = ty;
  t.elements[14] = tz;
  return out.multiplyMatrices(parent, t);
}
