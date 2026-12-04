/** Shared per-frame context for NPC subsystems. */
import * as THREE from "three";
import type { World } from "../types";
import type { CharacterBatch } from "./rig";
import type { Rng } from "./rng";
import type { Role } from "./talk";

/** Something the player can bump into / talk to. */
export interface Body {
  x: number;
  y: number;
  z: number;
  /** collision radius (m) */
  r: number;
  /** height of the head (for speech bubbles), metres above y */
  h: number;
  role: Role | null;
  /** called when the player talks to it (e.g. to stop and face the player) */
  onTalk?: (px: number, pz: number) => void;
  /** pushable bodies yield to the player (pedestrians), static ones don't move */
}

export interface Ctx {
  world: World;
  rng: Rng;
  batch: CharacterBatch;
  /** seconds since start (render clock) */
  time: number;
  dt: number;
  /** game hour 0-24 */
  hour: number;
  /** player */
  px: number;
  py: number;
  pz: number;
  pyaw: number;
  pmode: string;
  /** camera */
  cam: THREE.Vector3;
  frustum: THREE.Frustum;
  /** collected each frame: things the player can bump into / talk to */
  bodies: Body[];
  /** dynamic obstacles vehicles should stop for (x, z pairs) */
  obstacles: number[];
}

const sph = new THREE.Sphere();
/** -1 = don't draw, 0 = full detail, 1 = simplified. */
export function lodFor(c: Ctx, x: number, y: number, z: number, far = 360): number {
  const d2 = (x - c.cam.x) ** 2 + (y - c.cam.y) ** 2 + (z - c.cam.z) ** 2;
  if (d2 > far * far) return -1;
  sph.center.set(x, y + 0.9, z);
  sph.radius = 2.5;
  if (!c.frustum.intersectsSphere(sph)) return -1;
  return d2 < 75 * 75 ? 0 : 1;
}

/** Daylight-independent crowd level by game hour (0..1). */
export function streetLife(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h < 3) return 0.55;
  if (h < 4) return 0.3;
  if (h < 7) return 0.1;
  if (h < 9) return 0.35;
  if (h < 15) return 0.7;
  if (h < 18) return 1; // après-ski
  if (h < 22) return 0.75;
  return 0.65;
}
/** Lifts run 10:00-19:00 (floodlit evening skiing in December). */
export function slopeLife(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h < 9.5 || h >= 19.25) return 0;
  if (h < 10) return (h - 9.5) * 2 * 0.5;
  if (h < 11) return 0.75;
  if (h < 15) return 1;
  if (h < 17) return 0.8;
  if (h < 19) return 0.5;
  return 0.25;
}
export function isNightlife(hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return h >= 22 || h < 3.5;
}
export function isApres(hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return h >= 15 && h < 18.5;
}
