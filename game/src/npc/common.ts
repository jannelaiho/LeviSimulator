/** Shared per-frame context for NPC subsystems. */
import * as THREE from "three";
import type { World } from "../types";
import type { CharacterBatch } from "./rig";
import type { Rng } from "./rng";
import type { FallAnim } from "./ragdoll";
import type { Role } from "./talk";

/** "air": launched (hit by a car / a skier): airborne, then tumbling / sliding along the snow until it stops (then "down"). */
export type FightMode = "stagger" | "down" | "angry" | "flee" | "charge" | "air";
/** Brawl state of an NPC (set by fight.ts; owners skip their normal behaviour while it is set). */
export interface FightState {
  mode: FightMode;
  /** time left in this mode */
  t: number;
  hp: number;
  /** swing timer: >0 winding up a punch, <0 cooling down */
  swing: number;
  vx: number;
  vz: number;
  /** total time spent in the brawl (gives up eventually) */
  age: number;
  /** what to do after a stagger / getting up */
  after: FightMode | null;
  /** "air" only: height above the ground, vertical speed, tumble angle and spin rate */
  hy?: number;
  vy?: number;
  ang?: number;
  spin?: number;
  /** falls (src/npc/ragdoll.ts): the tumble / lie / get-up animation, its clock, and how the body lands */
  fa?: FallAnim | null;
  faT?: number;
  back?: boolean;
  feet?: boolean;
  /** touched the ground since the launch */
  landed?: boolean;
  /** on foot (flee / angry): walk-cycle phase advanced by the distance actually covered, and the smoothed ground speed (src/npc/anim.ts stridePhase) */
  wph?: number;
  wsp?: number;
  /** (fight2) last hit: zone, side it came from (-1..1), seconds since (reaction pose); guard up (s left); the
   *  move being thrown at the player and seconds into it; the player swing this body last reacted to */
  zone?: "head" | "body" | "leg";
  side?: number;
  hitT?: number;
  guard?: number;
  nmove?: import("../combat/moves").MoveId | null;
  mt?: number;
  seenSwing?: number;
}
export type BodyKind = "person" | "kid" | "bouncer" | "patrol" | "deer" | "bear" | "moose" | "wild"; // (bear) src/npc/bear.ts (moose) src/npc/moose.ts (hunt) "wild": small forest animals, src/npc/forestLife.ts

/** Something the player can bump into / talk to / punch. */
export interface Body {
  yaw: number;
  fight?: FightState | null;
  /** group members who join in */
  friends?: Body[] | null;
  kind?: BodyKind;
  /** 0..1 */
  drunk?: number;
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
  /** after onTalk: keep standing there, facing the player, for at least this many more seconds */
  holdTalk?: (seconds: number) => void;
  /** pushable bodies yield to the player (pedestrians), static ones don't move */
  /**
   * (bear) Bodies with their own hit reactions (src/npc/bear.ts). When set, the brawl system never gives
   * the body a `fight` state: strikes (punches, weapons, projectiles via npcs.hitBody) call strike(),
   * car / skier launches call launch(), shoves / scares / chain bumps are ignored.
   */
  react?: BodyReact | null;
}

/** (bear) See Body.react. dmg = the blow's damage (bare fist 1, weapons / projectiles their AttackMod.dmg). */
export interface BodyReact {
  strike(dmg: number, fx: number, fz: number, weapon: boolean): void;
  /** returns true when it took the hit (false = ignore, e.g. already down) */
  launch(vx: number, vy: number, vz: number): boolean;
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
  /** NPC budget 0.35..1 from the quality scaler */
  budget: number;
  /**
   * (popin) true for a moment after the first frame / a camera cut (teleport, respawn): the crowd may then be
   * filled anywhere at once. Otherwise systems only spawn out of sight (spawnHidden), so a crowd that ran down to
   * zero (left the village, night on the slopes, low budget) refills from the edges instead of in plain view.
   */
  fill?: boolean;
  /** (popin) camera velocity (m/s, smoothed; NpcSystem.update) for spawnHidden's look-ahead */
  camVX?: number;
  camVZ?: number;
  /** speech-bubble hook */
  say: (text: string, x: number, y: number, z: number, small?: boolean, who?: string) => void; // (subtitles) who: speaker label
}

const sph = new THREE.Sphere();
/** LOD distances (m); scaled down by the automatic quality scaler. */
export const LOD = { near: 55, mid: 180, budget: 1 };
/** -1 = don't draw, 0 = full detail, 1 = low-poly blocks, 2 = far single figure. */
export function lodFor(c: Ctx, x: number, y: number, z: number, far = 380): number {
  const d2 = (x - c.cam.x) ** 2 + (y - c.cam.y) ** 2 + (z - c.cam.z) ** 2;
  if (d2 > far * far) return -1;
  sph.center.set(x, y + 0.9, z);
  sph.radius = 2.5;
  if (!c.frustum.intersectsSphere(sph)) return -1;
  return d2 < LOD.near * LOD.near ? 0 : d2 < LOD.mid * LOD.mid ? 1 : 2;
}

const sph2 = new THREE.Sphere();
/**
 * True when the camera can't see this spot: beyond draw distance or off-screen. NPCs are only
 * spawned / culled where this is true, so nobody pops in or out in plain view.
 */
export function unseen(c: Ctx, x: number, y: number, z: number, far = 380): boolean {
  const d2 = (x - c.cam.x) ** 2 + (y - c.cam.y) ** 2 + (z - c.cam.z) ** 2;
  if (d2 > far * far) return true;
  sph2.center.set(x, y + 1, z);
  sph2.radius = 4;
  return !c.frustum.intersectsSphere(sph2);
}

/** (popin) seconds of camera travel spawnHidden looks ahead (a car at 80 km/h covers ~90 m) */
export const SPAWN_LOOKAHEAD = 4;
/**
 * (popin) Spawn test: unseen() now AND from where the camera will be over the next SPAWN_LOOKAHEAD seconds
 * at its current velocity (checked at 1/3, 2/3 and 3/3 of the way; moving the camera by d = moving the point by -d),
 * and never within minCam m of the camera. A walker barely moves, so this is the old test plus the minimum
 * distance; in a fast car it stops spawns just off the screen edge ahead that would slide into view a second later.
 * r = radius of the spot (a group, a herd) on top of the usual 4 m.
 */
export function spawnHidden(c: Ctx, x: number, y: number, z: number, far = 380, minCam = 45, r = 0): boolean {
  const dx = x - c.cam.x,
    dz = z - c.cam.z;
  if (dx * dx + dz * dz < minCam * minCam) return false;
  if (!unseenR(c, x, y, z, far, r)) return false;
  const vx = c.camVX ?? 0,
    vz = c.camVZ ?? 0;
  if (vx * vx + vz * vz < 4) return true; // walking pace: the camera won't catch up with it
  for (let k = 1; k <= 3; k++) {
    const t = (SPAWN_LOOKAHEAD * k) / 3;
    if (!unseenR(c, x - vx * t, y, z - vz * t, far, r)) return false;
  }
  return true;
}
/** (popin) unseen() for a spot of radius 4 + r */
export function unseenR(c: Ctx, x: number, y: number, z: number, far = 380, r = 0): boolean {
  const d2 = (x - c.cam.x) ** 2 + (y - c.cam.y) ** 2 + (z - c.cam.z) ** 2;
  if (d2 > (far + r) * (far + r)) return true;
  sph2.center.set(x, y + 1, z);
  sph2.radius = 4 + r;
  return !c.frustum.intersectsSphere(sph2);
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
