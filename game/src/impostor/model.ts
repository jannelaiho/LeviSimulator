import * as THREE from "three";
import { mergeOrThrow, prep } from "../npc/animalRig";

const COLOR = {
  coat: "#c8141c",
  fur: "#f4f4f4",
  skin: "#d9a384",
  belt: "#1b1b1b",
  boot: "#16130f",
  trainer: "#e9edf0",
  stripe: "#2f6fc0",
};

export const santaMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });

type Vec = readonly [number, number, number];

export function santaGeometry(fake: boolean, bulk: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const at = new THREE.Object3D();
  const add = (g: THREE.BufferGeometry, color: string, pos: Vec, rot: Vec = [0, 0, 0], scale: Vec = [1, 1, 1]): void => {
    at.position.set(...pos);
    at.rotation.set(...rot);
    at.scale.set(...scale);
    at.updateMatrix();
    parts.push(prep(g.applyMatrix4(at.matrix), color));
  };
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.2, 0.17, 0.34), fake ? COLOR.trainer : COLOR.boot, [s * 0.14, 0.085, -0.04]);
  add(new THREE.CylinderGeometry(0.22, 0.26, 0.8, 8), COLOR.coat, [0, 0.55, 0], [0, 0, 0], [bulk, 1, bulk]);
  add(new THREE.CylinderGeometry(0.34, 0.46, 0.85, 10), COLOR.coat, [0, 1.15, 0], [0, 0, 0], [bulk, 1, bulk]);
  add(new THREE.BoxGeometry(0.9, 0.08, 0.5), COLOR.belt, [0, 1.0, 0], [0, 0, 0], [0.8 * bulk, 1, 0.9 * bulk]);
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.09, 0.1, 0.65, 6), COLOR.coat, [s * 0.42 * bulk, 1.18, 0], [0, 0, s * 0.25]);
  add(new THREE.SphereGeometry(0.19, 10, 8), COLOR.skin, [0, 1.78, 0]);
  add(new THREE.ConeGeometry(0.22, 0.5, 8), COLOR.fur, [0, fake ? 1.5 : 1.66, -0.12], [Math.PI + (fake ? 0.9 : 0.25), 0, 0]);
  add(new THREE.CylinderGeometry(0.22, 0.22, 0.07, 10), COLOR.fur, [0, 1.92, 0]);
  add(new THREE.ConeGeometry(0.2, 0.42, 8), COLOR.coat, [0, 2.12, 0], [0, 0, 0.15]);
  add(new THREE.SphereGeometry(0.06, 6, 5), COLOR.fur, [0.07, 2.34, 0]);
  if (fake) add(new THREE.SphereGeometry(0.06, 6, 5), COLOR.stripe, [0.12, 0.09, -0.2], [0, 0, 0], [1.6, 0.4, 1.8]);
  return mergeOrThrow(parts, "santa");
}
