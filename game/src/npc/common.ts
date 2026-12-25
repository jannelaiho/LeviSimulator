import * as THREE from "three";
import type { Tier } from "../render/quality";
import type { World } from "../types";
import type { Gait } from "./anim";
import type { CharacterBatch, Look } from "./rig";
import type { Rng } from "./rng";
import type { FallAnim } from "./ragdoll";
import type { Role } from "./talk";

export type FightMode = "stagger" | "down" | "angry" | "flee" | "charge" | "air";
export interface FightState {
  mode: FightMode;
  t: number;
  hp: number;
  swing: number;
  vx: number;
  vz: number;
  age: number;
  after: FightMode | null;
  hy?: number;
  vy?: number;
  ang?: number;
  spin?: number;
  fa?: FallAnim | null;
  faT?: number;
  back?: boolean;
  feet?: boolean;
  landed?: boolean;
  wph?: number;
  wsp?: number;
  zone?: "head" | "body" | "leg";
  side?: number;
  hitT?: number;
  guard?: number;
  nmove?: import("../combat/moves").MoveId | null;
  mt?: number;
  /** how many times slower this swing is, for a player with relaxed timing */
  ease?: number;
  seenSwing?: number;
  engaged?: boolean;
  flurry?: number;
  rest?: number;
  idle?: number;
  circle?: number;
}
export type BodyKind = "person" | "kid" | "bouncer" | "patrol" | "deer" | "bear" | "moose" | "wild";

export interface Body {
  yaw: number;
  fight?: FightState | null;
  friends?: Body[] | null;
  kind?: BodyKind;
  drunk?: number;
  x: number;
  y: number;
  z: number;
  r: number;
  h: number;
  gait?: Gait;
  look?: Look | null;
  /** How many metres one unit of `gait` is: the size of the body, unless said otherwise. */
  gaitUnit?: number;
  role: Role | null;
  noTalk?: boolean;
  onTalk?: (px: number, pz: number) => void;
  holdTalk?: (seconds: number) => void;
  /** pushable bodies yield to the player (pedestrians), static ones don't move */
  react?: BodyReact | null;
  /** src/npcshare: a copy of another player's villager; this makes it one of mine and returns it */
  adopt?: () => Body | null;
}

/**
 * For the first object of a crowd: every field is named, also those not in use yet. A field that some get later than others
 * makes them different kinds of object to the browser, and past four kinds each number read from them is a new object.
 */
export type AllFields<T> = T & Record<keyof T, unknown>;

/**
 * Gives every number of a new object the kind that holds decimals, but for those in `whole`. A field that begins at 0 is taken
 * for a whole number, and the first decimal in it makes a new kind of object of the whole crowd: code that has read more than
 * four of them makes a new object of each number it reads from then on.
 */
export function withDecimals<T extends object>(o: T, whole: readonly (keyof T)[]): T {
  for (const key of Object.keys(o) as (keyof T)[]) {
    const v: unknown = o[key];
    if (typeof v !== "number" || whole.includes(key)) continue;
    Object.assign(o, { [key]: 0.5 });
    Object.assign(o, { [key]: v });
  }
  return o;
}

export interface BodyReact {
  strike(dmg: number, fx: number, fz: number, weapon: boolean): void;
  launch(vx: number, vy: number, vz: number): boolean;
}

export interface Ctx {
  world: World;
  rng: Rng;
  batch: CharacterBatch;
  time: number;
  dt: number;
  hour: number;
  px: number;
  py: number;
  pz: number;
  pyaw: number;
  pmode: string;
  cam: THREE.Vector3;
  frustum: THREE.Frustum;
  bodies: Body[];
  obstacles: number[];
  budget: number;
  fill?: boolean;
  /** True while the player is in a room: nothing out here is drawn, so nobody needs a pose. */
  outOfView?: boolean;
  camVX?: number;
  camVZ?: number;
  say: (text: string, x: number, y: number, z: number, small?: boolean, who?: string, speaker?: Body) => void;
}

const sph = new THREE.Sphere();
export const LOD = { near: 55, mid: 180, budget: 1, full: 28 };
/** Metres within which people outdoors get the body with all its detail. */
export const fullBodyOutdoors = (tier: Tier, budget: number): number => (tier === "low" ? 12 : 28) * (0.55 + 0.45 * budget);
/** -1 = don't draw, 0 = full detail, 1 = low-poly blocks, 2 = far single figure. */
export function lodFor(c: Ctx, x: number, y: number, z: number, far = 380): number {
  return c.outOfView ? -1 : lodAhead(c, x, y, z, far);
}
/** The same for whoever is ahead of the player, also while a room hides them: the map marks those animals. */
export function lodAhead(c: Ctx, x: number, y: number, z: number, far: number): number {
  const d2 = (x - c.cam.x) ** 2 + (y - c.cam.y) ** 2 + (z - c.cam.z) ** 2;
  if (d2 > far * far) return -1;
  sph.center.set(x, y + 0.9, z);
  sph.radius = 2.5;
  if (!c.frustum.intersectsSphere(sph)) return -1;
  return d2 < LOD.near * LOD.near ? 0 : d2 < LOD.mid * LOD.mid ? 1 : 2;
}

const sph2 = new THREE.Sphere();
export { unseen } from "./sight";

export const SPAWN_LOOKAHEAD = 4;
export function spawnHidden(c: Ctx, x: number, y: number, z: number, far = 380, minCam = 45, r = 0): boolean {
  const dx = x - c.cam.x,
    dz = z - c.cam.z;
  if (dx * dx + dz * dz < minCam * minCam) return false;
  if (!unseenR(c, x, y, z, far, r)) return false;
  const vx = c.camVX ?? 0,
    vz = c.camVZ ?? 0;
  if (vx * vx + vz * vz < 4) return true;
  for (let k = 1; k <= 3; k++) {
    const t = (SPAWN_LOOKAHEAD * k) / 3;
    if (!unseenR(c, x - vx * t, y, z - vz * t, far, r)) return false;
  }
  return true;
}
export function unseenR(c: Ctx, x: number, y: number, z: number, far = 380, r = 0): boolean {
  const d2 = (x - c.cam.x) ** 2 + (y - c.cam.y) ** 2 + (z - c.cam.z) ** 2;
  if (d2 > (far + r) * (far + r)) return true;
  sph2.center.set(x, y + 1, z);
  sph2.radius = 4 + r;
  return !c.frustum.intersectsSphere(sph2);
}

export function streetLife(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h < 3) return 0.55;
  if (h < 4) return 0.3;
  if (h < 7) return 0.1;
  if (h < 9) return 0.35;
  if (h < 15) return 0.7;
  if (h < 18) return 1;
  if (h < 22) return 0.75;
  return 0.65;
}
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

export const STEP_NEAR = 60;
export const STEP_FAR_AT = 130;
const STEP_MID_DT = 1 / 20;

/** Real seconds the body's own update should advance this frame: dt up close, the time banked since its last turn at 20 Hz in the middle distance and at farDt beyond, 0 to skip it. */
export function tierDt(b: { stepAcc: number }, dist: number, dt: number, farDt: number): number {
  if (dist < STEP_NEAR) {
    b.stepAcc = 0;
    return dt;
  }
  b.stepAcc += dt;
  if (b.stepAcc < (dist < STEP_FAR_AT ? STEP_MID_DT : farDt)) return 0;
  const out = b.stepAcc;
  b.stepAcc = 0;
  return out;
}
