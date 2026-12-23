import * as THREE from "three";
import type { World } from "../types";
import { collideThin } from "./thinSolids";

const at = new THREE.Vector3();

/** Whether a person of radius `r` would touch a wall, a thing or a post here. */
export function touchesSolid(w: World, x: number, z: number, r: number): boolean {
  return w.collide(at.set(x, 0, z), r) || collideThin(at.set(x, 0, z), r);
}
