/**
 * The airport bus and the taxi for the ride film: a few boxes each (under 150 triangles, nothing textured).
 * Local space: forward is -z, up is +y, the wheels rest on y = 0.
 */
import * as THREE from "three";
import type { Kind } from "./route";

const mats: Record<string, THREE.MeshStandardMaterial> = {};
const mat = (c: string, rough = 0.6, metal = 0.1): THREE.MeshStandardMaterial =>
  (mats[c] ??= new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal }));
const lamp = new THREE.MeshBasicMaterial({ color: "#fff2c4" });
const tail = new THREE.MeshBasicMaterial({ color: "#d4271f" });

function box(g: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number): void {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y, z);
  g.add(o);
}

export function buildRoadCar(kind: Kind): THREE.Group {
  const g = new THREE.Group();
  g.name = `roadride-${kind}`;
  const bus = kind === "bus";
  const w = bus ? 2.5 : 1.8;
  const len = bus ? 12 : 4.6;
  const body = mat(bus ? "#2f6f4f" : "#e8c53a");
  const glass = mat("#1d2a33", 0.15, 0.5);
  const dark = mat("#1b1d20", 0.9, 0);
  box(g, w, bus ? 2.3 : 0.8, len, body, 0, bus ? 1.55 : 0.75, 0);
  if (bus) {
    box(g, w + 0.02, 0.9, len - 1.2, glass, 0, 2.0, 0);
    box(g, w - 0.2, 0.15, len - 0.4, mat("#e9edf0"), 0, 2.78, 0);
  } else {
    box(g, w - 0.15, 0.7, 2.4, body, 0, 1.45, 0.3);
    box(g, w - 0.1, 0.5, 2.3, glass, 0, 1.5, 0.3);
    box(g, 0.7, 0.22, 0.3, mat("#f4f4f2"), 0, 1.9, 0.3);
  }
  const hl = len / 2;
  for (const sx of [-1, 1]) {
    box(g, 0.35, 0.2, 0.1, lamp, sx * (w / 2 - 0.4), bus ? 0.9 : 0.85, -hl - 0.02);
    box(g, 0.3, 0.2, 0.1, tail, sx * (w / 2 - 0.4), bus ? 0.9 : 0.85, hl + 0.02);
  }
  for (const sz of bus ? [-3.6, 3.4] : [-1.45, 1.4]) {
    for (const sx of [-1, 1]) {
      const r = bus ? 0.52 : 0.33;
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.3, 10), dark);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(sx * (w / 2 - 0.1), r, sz);
      g.add(wheel);
    }
  }
  return g;
}
