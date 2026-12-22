import type * as THREE from "three";
import { bareGableTop, CK, type ClimbShape, surfaceAt } from "../sim/climbShape";

export interface LandingWorld {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  isOnRoad(x: number, z: number): boolean;
  collide(pos: THREE.Vector3, radius: number, feetY?: number, minPost?: number, thrown?: boolean): boolean;
  climbShapes?(x: number, z: number, r: number, out: ClimbShape[]): number;
}

const LOWEST_TOP_M = 0.3;
const SINK_M = 0.12;
const SINK_IN_SLOPE_M = 0.2;
const SLOPE_STEP_M = 0.1;
const EDGE_M = 0.2;

const near: ClimbShape[] = [];
let under: ClimbShape | null = null;

/** What a flying thing comes down on: a roof or another top it was above a moment ago (at height `was`), else the ground. */
export function landingY(w: LandingWorld, x: number, z: number, was: number): number {
  under = null;
  let best = w.heightAt(x, z);
  if (!w.climbShapes || was < best + LOWEST_TOP_M - SINK_M) return best;
  const n = w.climbShapes(x, z, 0, near);
  for (let i = 0; i < n; i++) {
    const sh = near[i];
    if (sh.ck === CK.wall || sh.ck === CK.ladder) continue;
    const top = surfaceAt(sh, x, z, 0);
    const reached = sh.gable ? bareGableTop(sh.gable, x, z) : top;
    if (top <= best || reached > was + (sh.poly ? SINK_IN_SLOPE_M : SINK_M)) continue;
    best = top;
    under = sh;
  }
  return best;
}

export function landingNormal(w: LandingWorld, x: number, z: number, was: number, out: THREE.Vector3): THREE.Vector3 {
  landingY(w, x, z, was);
  if (!under) return w.normalAt(x, z, out);
  if (!under.poly) return out.set(0, 1, 0);
  const dx = surfaceAt(under, x - SLOPE_STEP_M, z, EDGE_M) - surfaceAt(under, x + SLOPE_STEP_M, z, EDGE_M);
  const dz = surfaceAt(under, x, z - SLOPE_STEP_M, EDGE_M) - surfaceAt(under, x, z + SLOPE_STEP_M, EDGE_M);
  return out.set(dx, 2 * SLOPE_STEP_M, dz).normalize();
}

export function landsInSnow(w: LandingWorld, x: number, z: number, was: number): boolean {
  landingY(w, x, z, was);
  return under ? under.ck === CK.building || under.ck === CK.snow : !w.isOnRoad(x, z);
}

/** Whether the side of something stops a thing thrown at this height. `pos` becomes the nearest free spot. */
export function thrownIntoSide(w: LandingWorld, pos: THREE.Vector3, r: number, height: number): boolean {
  return w.collide(pos, r, height, 0, true);
}
