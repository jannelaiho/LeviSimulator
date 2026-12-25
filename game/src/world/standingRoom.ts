import * as THREE from "three";
import type { World } from "../types";
import { collideThin } from "./thinSolids";

const at = new THREE.Vector3();

export function touchesSolid(w: World, x: number, z: number, r: number): boolean {
  return w.collide(at.set(x, 0, z), r) || collideThin(at.set(x, 0, z), r, r);
}
