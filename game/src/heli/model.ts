import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artMaterial } from "../art/hooks";
import { ROTOR_R } from "./pilot";

/** metres: the main rotor's radius, and the skids' height off the ground */
export { ROTOR_R };
export const SKID_Y = 0.05;

export interface Helicopter {
  group: THREE.Group;
  spin(dt: number, rpm: number): void;
}

const RED = "#b3261e";
const WHITE = "#e9edf0";
const GLASS = "#25323d";
const STEEL = "#3c4147";

type Role = "red" | "white" | "glass" | "steel" | "yellow" | "lamp";

let mats: Record<Role, THREE.MeshStandardMaterial> | null = null;
function material(): NonNullable<typeof mats> {
  if (mats) return mats;
  mats = {
    red: new THREE.MeshStandardMaterial({ color: RED, roughness: 0.45, metalness: 0.2 }),
    white: new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.5, metalness: 0.1 }),
    glass: new THREE.MeshStandardMaterial({ color: GLASS, roughness: 0.12, metalness: 0.5 }),
    steel: new THREE.MeshStandardMaterial({ color: STEEL, roughness: 0.6, metalness: 0.4 }),
    yellow: new THREE.MeshStandardMaterial({ color: "#e8b923", roughness: 0.5 }),
    lamp: new THREE.MeshStandardMaterial({ color: "#fff1c8", emissive: "#fff1c8", emissiveIntensity: 0.6, roughness: 0.3 }),
  };
  for (const [role, m] of Object.entries(mats)) artMaterial(role === "glass" ? "glass" : "things", m);
  return mats;
}

class Batch {
  private readonly by = new Map<Role, THREE.BufferGeometry[]>();
  put(role: Role, geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute("uv");
    g.applyMatrix4(
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)),
    );
    (this.by.get(role) ?? this.by.set(role, []).get(role)!).push(g);
  }
  into(parent: THREE.Object3D, m: Record<Role, THREE.Material>): void {
    for (const [role, gs] of this.by) parent.add(new THREE.Mesh(mergeGeometries(gs)!, m[role]));
  }
}

const sphere = (w = 12, h = 8) => new THREE.SphereGeometry(1, w, h);
const tube = (r0: number, r1: number, len: number, seg = 8) => new THREE.CylinderGeometry(r0, r1, len, seg);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

export function buildHelicopter(): Helicopter {
  const m = material();
  const group = new THREE.Group();
  group.name = "helicopter";
  const b = new Batch();
  const HALF = Math.PI / 2;

  b.put("red", sphere(), 0, 1.55, -0.2, 0, 0, 0, 1.15, 1.05, 2.1);
  b.put("white", new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, HALF), 0, 1.75, -0.2, 0, 0, 0, 1.16, 0.9, 2.12);
  b.put("glass", new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), 0, 1.7, -1.55, -HALF + 0.2, 0, 0, 1, 0.9, 1);
  for (const sx of [-1, 1]) {
    b.put("glass", box(0.12, 0.62, 1.3), sx * 1.0, 1.8, -0.75, 0, sx * 0.3, 0);
    b.put("glass", box(0.12, 0.55, 0.9), sx * 1.05, 1.8, 0.7, 0, -sx * 0.2, 0);
    b.put("white", box(0.14, 0.7, 0.07), sx * 1.06, 1.78, 0.0, 0, 0, 0);
    b.put("steel", box(0.08, 0.05, 0.2), sx * 1.13, 1.55, 0.2, 0, 0, 0);
    b.put("yellow", box(0.1, 0.06, 0.5), sx * 1.04, 1.0, 1.1, 0, -sx * 0.1, 0);
  }
  b.put("lamp", sphere(8, 6), 0, 1.2, -1.95, 0, 0, 0, 0.16, 0.12, 0.2);

  b.put("white", sphere(12, 8), 0, 2.55, 0.5, 0, 0, 0, 0.78, 0.5, 1.25);
  b.put("steel", tube(0.12, 0.12, 0.5, 8), 0, 2.7, 1.85, HALF, 0, 0);
  b.put("steel", tube(0.11, 0.16, 0.5, 8), 0, 3.0, 0, 0, 0, 0);

  b.put("red", tube(0.16, 0.42, 5.2), 0, 2.05, 3.6, HALF, 0, 0);
  b.put("red", box(0.12, 1.5, 1.0), 0, 2.6, 6.1, 0.28, 0, 0);
  b.put("white", box(0.13, 0.4, 0.6), 0, 3.2, 6.32, 0.28, 0, 0);
  b.put("red", box(1.5, 0.06, 0.5), 0, 2.08, 5.1, 0, 0, 0);
  b.put("lamp", sphere(6, 4), 0, 3.35, 6.35, 0, 0, 0, 0.07, 0.07, 0.07);
  b.put("steel", tube(0.015, 0.015, 0.4, 4), 0, 3.05, 1.2, 0.1, 0, 0);

  for (const sx of [-1, 1]) {
    b.put("steel", tube(0.06, 0.06, 4.2, 6), sx * 1.15, SKID_Y + 0.06, -0.1, HALF, 0, 0);
    b.put("steel", tube(0.06, 0.06, 0.5, 6), sx * 1.15, SKID_Y + 0.22, -2.25, HALF - 0.8, 0, 0);
    for (const sz of [-0.9, 0.9]) b.put("steel", tube(0.05, 0.05, 0.9, 5), sx * 1.05, SKID_Y + 0.5, sz, 0, 0, -sx * 0.12);
  }
  for (const sz of [-0.9, 0.9]) b.put("steel", tube(0.04, 0.04, 2.2, 5), 0, SKID_Y + 0.95, sz, 0, 0, HALF);
  b.put("steel", box(0.5, 0.06, 0.6), 0, SKID_Y + 1.0, 0, 0, 0, 0);
  b.into(group, m);

  const main = new THREE.Group();
  main.position.set(0, 3.5, 0);
  group.add(main);
  const blades = new Batch();
  const tips = new Batch();
  for (const a of [0, HALF]) {
    blades.put("steel", box(ROTOR_R * 2 - 0.9, 0.04, 0.32), 0, 0, 0, 0, a, 0);
    for (const s of [-1, 1]) tips.put("yellow", box(0.45, 0.045, 0.32), Math.cos(a) * s * (ROTOR_R - 0.22), 0, -Math.sin(a) * s * (ROTOR_R - 0.22), 0, a, 0);
  }
  blades.put("steel", tube(0.2, 0.2, 0.14, 8), 0, 0, 0);
  blades.into(main, m);
  tips.into(main, m);
  const tail = new THREE.Group();
  tail.position.set(0.16, 2.6, 6.3);
  group.add(tail);
  const tb = new Batch();
  for (const a of [0, HALF]) tb.put("steel", box(0.03, 1.5, 0.12), 0, 0, 0, a, 0, 0);
  tb.into(tail, m);

  let mainA = 0;
  let tailA = 0;
  return {
    group,
    spin(dt, rpm) {
      mainA += dt * rpm * 38;
      tailA += dt * rpm * 70;
      main.rotation.y = mainA;
      tail.rotation.x = tailA;
    },
  };
}
