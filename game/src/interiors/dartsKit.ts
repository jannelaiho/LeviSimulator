/** Dart model and board geometry shared by the thrower (darts.ts) and the friends' view (dartsView.ts). */
import * as THREE from "three";
import type { Prop } from "./layout";

export const FLIGHT = 0.2;

let dartGeo: { barrel: THREE.BufferGeometry; tip: THREE.BufferGeometry; shaft: THREE.BufferGeometry; flight: THREE.BufferGeometry } | null = null;
const mats = new Map<string, THREE.Material>();
function mat(c: string): THREE.Material {
  let m = mats.get(c);
  if (!m) mats.set(c, (m = new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })));
  return m;
}
export function makeDart(color: string): THREE.Group {
  if (!dartGeo) {
    const along = (g: THREE.BufferGeometry, z: number) => g.rotateX(Math.PI / 2).translate(0, 0, z);
    dartGeo = {
      tip: along(new THREE.CylinderGeometry(0.0016, 0.0004, 0.03, 5), 0.015),
      barrel: along(new THREE.CylinderGeometry(0.0038, 0.0034, 0.045, 7), 0.052),
      shaft: along(new THREE.CylinderGeometry(0.002, 0.002, 0.035, 5), 0.092),
      flight: new THREE.PlaneGeometry(0.034, 0.03).rotateY(Math.PI / 2).translate(0, 0, 0.11),
    };
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(dartGeo.tip, mat("#d8d8d8")), new THREE.Mesh(dartGeo.barrel, mat("#9a9aa4")), new THREE.Mesh(dartGeo.shaft, mat("#222")));
  const f1 = new THREE.Mesh(dartGeo.flight, mat(color));
  const f2 = new THREE.Mesh(dartGeo.flight, mat(color));
  f2.rotation.z = Math.PI / 2;
  g.add(f1, f2);
  return g;
}

/** Where the board's face is and which way it looks, from its prop: the thrower's view and a watcher's darts agree. */
export function boardFrame(b: Prop, C: THREE.Vector3, right: THREE.Vector3, n: THREE.Vector3): number {
  const yaw = b.yaw ?? Math.PI;
  const vyaw = Math.atan2(Math.sin(yaw - Math.PI), Math.cos(yaw - Math.PI));
  right.set(Math.cos(vyaw), 0, -Math.sin(vyaw));
  n.set(Math.sin(vyaw), 0, Math.cos(vyaw));
  C.set(b.x, b.y ?? 1.73, b.z).addScaledVector(n, 0.072);
  return vyaw;
}
