import type { Act } from "../events/actors";
import type { Outfit } from "../npc/look";
import type { Role } from "../npc/talk";
import type { GiverId } from "../quests/defs";

export type Anchor = "giver" | "player";

export type Off = readonly [right: number, up: number, front: number];

export interface CamKey {
  at: Anchor;
  eye: Off;
  look: Off;
  fov?: number;
}

export interface Shot {
  s: number;
  from: CamKey;
  to?: CamKey;
  /** `as` names the giver who speaks when it is one in the cast. */
  say?: { who: string; text: string; as?: GiverId };
  act?: Act;
  castAct?: Act;
}

export interface CastSpot {
  key: string;
  /** a giver who has come along, in their own clothes */
  as?: GiverId;
  outfit: Outfit;
  role: Role;
  at: Anchor;
  off: readonly [right: number, front: number];
  face: Anchor;
}

export interface Scene {
  id: string;
  giver: GiverId;
  kind: "meet" | "finale" | "promotion";
  cast?: readonly CastSpot[];
  shots: readonly Shot[];
}

export interface Frame {
  gx: number;
  gz: number;
  px: number;
  pz: number;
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
    fx = -Math.sin(giverYaw);
    fz = -Math.cos(giverYaw);
  }
  return { gx, gz, px, pz, fx, fz };
}

export function place(f: Frame, at: Anchor, right: number, front: number, out: { x: number; z: number }): void {
  const ax = at === "giver" ? f.gx : f.px;
  const az = at === "giver" ? f.gz : f.pz;
  out.x = ax - f.fz * right + f.fx * front;
  out.z = az + f.fx * right + f.fz * front;
}

const READ_CPS = 17;
const FIND_S = 0.4;

export const readS = (text: string): number => FIND_S + text.length / READ_CPS;

/** Gives every line the time it takes to read. */
export const paced = (sc: Scene): Scene => ({
  ...sc,
  shots: sc.shots.map((sh) => (sh.say ? { ...sh, s: Math.max(sh.s, Math.round(readS(sh.say.text) * 10) / 10) } : sh)),
});

const TALK_M = 2;
const SEEN_DEG = 40;

/** Whether somebody `right` and `front` of the giver is in the picture and turned to the camera, with the player 2 m away. */
export function shows(k: CamKey, right: number, front: number): boolean {
  const shift = k.at === "player" ? TALK_M : 0;
  const ez = k.eye[2] + shift;
  const lx = k.look[0] - k.eye[0];
  const lz = k.look[2] + shift - ez;
  const x = right - k.eye[0];
  const z = front - ez;
  const cos = (lx * x + lz * z) / (Math.hypot(lx, lz) * Math.hypot(x, z) || 1);
  return cos > Math.cos((SEEN_DEG * Math.PI) / 180) && ez > front;
}

export const duration = (sc: Scene): number => {
  let t = 0;
  for (const sh of sc.shots) t += sh.s;
  return t;
};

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

export const ease = (u: number): number => {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
};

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
    if (sh.say && sh.say.text.length > 0 && sh.s < readS(sh.say.text) - 0.06) out.push(`${sc.id} shot ${i}: ${sh.s} s is too short to read`);
    if (sh.say && sh.from) {
      const who = sh.say.who;
      const spots = who === "giver" ? [[0, 0]] : (sc.cast ?? []).filter((c) => !c.as || c.as === sh.say!.as).map((c) => c.off);
      const seen = spots.some(([r, f]) => shows(sh.from, r, f) && shows(sh.to ?? sh.from, r, f));
      if (!seen) out.push(`${sc.id} shot ${i}: the speaker is not in the picture`);
    }
    if (sh.say && !sh.say.text.trim()) out.push(`${sc.id} shot ${i}: an empty line`);
  }
  return out;
}
