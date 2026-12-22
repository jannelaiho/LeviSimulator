import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const C = new THREE.Color();

export function tinted(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const f = g.index ? g.toNonIndexed() : g;
  if (f !== g) g.dispose();
  f.deleteAttribute("uv");
  f.computeVertexNormals();
  const n = f.getAttribute("position").count;
  const rgb = new Float32Array(n * 3);
  C.set(color);
  for (let i = 0; i < n; i++) C.toArray(rgb, i * 3);
  f.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
  return f;
}

export function rod(a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, r0: number, r1 = r0, sides = 6): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a),
    dir = new THREE.Vector3(...b).sub(from);
  const g = new THREE.CylinderGeometry(r1, r0, dir.length(), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  return g.translate(from.x + dir.x / 2, from.y + dir.y / 2, from.z + dir.z / 2);
}

export const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

export function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  g.userData.shared = true;
  return g;
}
