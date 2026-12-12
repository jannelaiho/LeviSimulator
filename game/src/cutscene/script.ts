/**
 * What a cutscene is, as data, and the pure maths that turns a script and a time into a camera pose. Scripts are
 * written in the scene's own frame, so one script works wherever its giver stands: the origin is the anchor on the
 * ground, "front" points from the giver towards the player, "right" is to the giver's right as they face the
 * player, and "up" is metres above the ground at the anchor. Nothing here touches the scene or the DOM.
 */
import type { Act } from "../events/actors";
import type { Outfit } from "../npc/look";
import type { Role } from "../npc/talk";
import type { GiverId } from "../quests/defs";

export type Anchor = "giver" | "player";

/** metres to the right of, above and in front of an anchor */
export type Off = readonly [right: number, up: number, front: number];

export interface CamKey {
  at: Anchor;
  eye: Off;
  look: Off;
  /** vertical field of view in degrees; the player's own when left out */
  fov?: number;
}

export interface Shot {
  /** seconds the shot lasts */
  s: number;
  from: CamKey;
  /** where the camera has moved to by the end of the shot; it holds still when left out */
  to?: CamKey;
  /** the line spoken over the shot: "giver" is the giver's own name */
  say?: { who: string; text: string };
  /** what the giver does during the shot */
  act?: Act;
  /** what the cast does during the shot */
  castAct?: Act;
}

export interface CastSpot {
  key: string;
  outfit: Outfit;
  role: Role;
  at: Anchor;
  /** metres to the right of and in front of the anchor */
  off: readonly [right: number, front: number];
  /** who they turn to */
  face: Anchor;
}

export interface Scene {
  /** saved in the character's seen list: never rename one */
  id: string;
  giver: GiverId;
  /**
   * a first meeting plays the first time you talk to the giver, a finale the first time after the arc is done, and
   * the promotion once when every arc is done, at whichever giver the player talks to next
   */
  kind: "meet" | "finale" | "promotion";
  cast?: readonly CastSpot[];
  shots: readonly Shot[];
}

/** Where the scene's frame sits in the world, fixed when it starts. */
export interface Frame {
  gx: number;
  gz: number;
  px: number;
  pz: number;
  /** unit vector from the giver towards the player */
  fx: number;
  fz: number;
}

export function frameOf(gx: number, gz: number, px: number, pz: number, giverYaw: number): Frame {
  let fx = px - gx;
  let fz = pz - gz;
  const d = Math.hypot(fx, fz);
  if (d > 0.05) {
    fx /= d;
    fz /= d;
  } else {
    // standing on the giver: use the way the giver faces (forward is -sin, -cos of the yaw)
    fx = -Math.sin(giverYaw);
    fz = -Math.cos(giverYaw);
  }
  return { gx, gz, px, pz, fx, fz };
}

/** The world x and z of an offset; y is left to the caller, who knows the ground. Writes into `out`. */
export function place(f: Frame, at: Anchor, right: number, front: number, out: { x: number; z: number }): void {
  const ax = at === "giver" ? f.gx : f.px;
  const az = at === "giver" ? f.gz : f.pz;
  // right is the front turned a quarter to the right: facing -z, right is +x
  out.x = ax - f.fz * right + f.fx * front;
  out.z = az + f.fx * right + f.fz * front;
}

export const duration = (sc: Scene): number => {
  let t = 0;
  for (const sh of sc.shots) t += sh.s;
  return t;
};

/** Which shot plays at time t, and how far through it (0..1); past the end it is the last shot at 1. */
export function shotAt(sc: Scene, t: number, out: { i: number; u: number }): void {
  let start = 0;
  for (let i = 0; i < sc.shots.length; i++) {
    const s = sc.shots[i].s;
    if (t < start + s) {
      out.i = i;
      out.u = Math.max(0, (t - start) / s);
      return;
    }
    start += s;
  }
  out.i = sc.shots.length - 1;
  out.u = 1;
}

/** Eased in and out, so a camera move starts and stops softly. */
export const ease = (u: number): number => {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
};

/** A check of the script data that unit tests run on every scene. Returns the problems found. */
export function problems(sc: Scene): string[] {
  const out: string[] = [];
  if (!sc.shots.length) out.push(`${sc.id}: no shots`);
  for (const [i, sh] of sc.shots.entries()) {
    if (!(sh.s > 0 && sh.s <= 8)) out.push(`${sc.id} shot ${i}: length ${sh.s} s`);
    for (const k of sh.to ? [sh.from, sh.to] : [sh.from]) {
      const d = Math.hypot(k.eye[0] - k.look[0], k.eye[1] - k.look[1], k.eye[2] - k.look[2]);
      if (d < 0.5) out.push(`${sc.id} shot ${i}: the eye is on what it looks at`);
      if (Math.hypot(k.eye[0], k.eye[2]) > 14) out.push(`${sc.id} shot ${i}: the eye is more than 14 m from its anchor`);
      if (k.eye[1] < 0.3) out.push(`${sc.id} shot ${i}: the eye is in the ground`);
    }
    if (sh.say && !sh.say.text.trim()) out.push(`${sc.id} shot ${i}: an empty line`);
  }
  return out;
}
