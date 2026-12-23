import * as THREE from "three";

const e = new THREE.Euler();
const t = new THREE.Matrix4();

/** A turn about x alone, as most limbs need: the same matrix as the long way for a third of the work. */
function bent(out: THREE.Matrix4, parent: THREE.Matrix4, tx: number, ty: number, tz: number, rx: number): THREE.Matrix4 {
  const c = Math.cos(rx),
    s = Math.sin(rx);
  const p = parent.elements,
    o = out.elements;
  for (let r = 0; r < 4; r++) {
    const x = p[r],
      y = p[4 + r],
      z = p[8 + r];
    o[r] = x;
    o[4 + r] = y * c + z * s;
    o[8 + r] = z * c - y * s;
    o[12 + r] = x * tx + y * ty + z * tz + p[12 + r];
  }
  return out;
}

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
  if (ry === 0 && rz === 0) return bent(out, parent, tx, ty, tz, rx);
  e.set(rx, ry, rz, order);
  t.makeRotationFromEuler(e);
  t.elements[12] = tx;
  t.elements[13] = ty;
  t.elements[14] = tz;
  return out.multiplyMatrices(parent, t);
}
