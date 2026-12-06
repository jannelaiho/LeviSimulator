/**
 * (climb) Procedural poses for climbing on the shared rig (local avatar and remote players), plus the wire code.
 *
 * The body root is at the feet (the sim moves it along the climb path: src/sim/climb.ts), the pose bends the
 * joints so the hands sit on the edge (rel = edge height above the feet) and the feet on the face / the top.
 *
 * Wire (no worker change, no protocol bump): mode "walk", veh 0, outdoors: WireState.vcol = CLIMB_TAG (bits 20..23 =
 * 0111, never bit 23 so today's server passes it unchanged like MOUNT_TAG / SLED_TAG) | act kind + 1 (bits 0..2, 0 =
 * just standing up on something) | progress 0..63 (bits 3..8) | edge height above the feet in dm (bits 9..15) |
 * up on a top (bit 16) | going wrong (bit 17). Old clients ignore it (they draw a walker at the sent height).
 */
import { ROOFSTAIRS_ENABLED } from "../flags";
import type { Pose } from "../npc/rig";
import type { PlayerState } from "../sim";
import { CA, type ClimbAct } from "../sim/climb";
import { CK, type ClimbShape } from "../sim/climbShape";

export const CLIMB_TAG = 0x700000;
export const CLIMB_TAG_MASK = 0xf00000;

export function climbToWire(p: PlayerState): number {
  if (p.mode === "crashed") return p.perch && p.perch.air === undefined ? CLIMB_TAG | (1 << 16) : 0; // (climb3) lying up on a top: "on", no act (old clients: on the ground, as before)
  if (p.mode !== "walk") return 0;
  const a = p.clm;
  const on = !!p.perch && p.perch.air === undefined;
  if (!a && !on) return 0;
  let v = CLIMB_TAG | (on ? 1 << 16 : 0);
  if (a) {
    const u = a.k === CA.hang || a.k === CA.ladder ? 0 : Math.max(0, Math.min(63, Math.round(Math.min(1, a.t / a.dur) * 63)));
    const rel = Math.max(0, Math.min(127, Math.round((a.ey - p.y) * 10)));
    // the act kind has three bits on the wire and the ladder would need a fourth: others see a ladder as a hang
    const k = a.k === CA.ladder ? CA.hang : a.k;
    v |= (k + 1) | (u << 3) | (rel << 9) | (a.fail ? 1 << 17 : 0);
  }
  return v;
}

export interface ClimbWire {
  /** act kind (CA), -1 = just standing on a top */
  k: number;
  u: number;
  rel: number;
  on: boolean;
  fail: boolean;
}
export function climbFromWire(v: number): ClimbWire | null {
  if ((v & CLIMB_TAG_MASK) !== CLIMB_TAG) return null;
  return { k: (v & 7) - 1, u: ((v >> 3) & 63) / 63, rel: ((v >> 9) & 127) / 10, on: (v & (1 << 16)) !== 0, fail: (v & (1 << 17)) !== 0 };
}

/** ladder limb cycle per metre climbed: a hand and the opposite foot up a 0.3 m rung each half cycle */
const LADDER_CYCLE = Math.PI / 0.3;

const sm = (u: number): number => u * u * (3 - 2 * u);
const cl = (u: number): number => (u < 0 ? 0 : u > 1 ? 1 : u);

/**
 * Pose for act k at progress u (0..1), the edge rel m above the feet. Writes the joints it owns over whatever
 * the walk / jump pose set. On a ladder the limbs follow the feet's height y, so they stop when the climber does.
 * Returns the smoothing rate.
 */
export function climbPose(t: Pose, k: number, u: number, rel: number, time: number, drunk: number, fail: boolean, y = 0): number {
  t.rootX = t.rootZ = 0;
  t.rootYaw = 0;
  t.skis = t.skis === 1 ? 2 : t.skis; // skis never on the feet up a wall: slung over the shoulder
  t.cup = false;
  switch (k) {
    case CA.vault: {
      // one hand planted on the top, the other out for balance, legs tucked and swung over sideways
      const a = Math.sin(Math.PI * cl(u * 1.1));
      t.torsoPitch = 0.35 * a;
      t.rootRoll = 0.4 * a;
      t.headPitch = 0.15;
      t.shR = 0.9 + 0.4 * (1 - a);
      t.elbowR = 0.1;
      t.armOutR = 0.25;
      t.shL = 1.3;
      t.armOutL = 0.6 + 0.6 * a;
      t.elbowL = 0.3;
      t.hipL = t.hipR = 0.2 + 1.3 * a;
      t.kneeL = t.kneeR = 0.2 + 1.7 * a;
      t.legOutL = 0.03;
      t.legOutR = 0.35 * a;
      t.crouch = 0;
      t.footPitch = 0;
      t.expr = fail && u > 0.7 ? 2 : 1;
      return 28;
    }
    case CA.leap: {
      // spring up, arms reaching for the edge
      const a = sm(cl(u));
      t.crouch = 0.18 * (1 - a) * (1 - a);
      t.shL = t.shR = 1.0 + 1.9 * a;
      t.elbowL = t.elbowR = 0.6 * (1 - a) + 0.2;
      t.armOutL = t.armOutR = 0.15;
      t.hipL = 0.6 * a;
      t.hipR = 0.2 * a;
      t.kneeL = 0.9 * a;
      t.kneeR = 0.4 * a;
      t.torsoPitch = -0.05;
      t.headPitch = -0.35;
      return 26;
    }
    case CA.hang: {
      // hanging off the edge: arms straight up, toes against the face, a little swing; drunk = more kicking
      const sw = Math.sin(time * 2.1) * (0.04 + 0.08 * drunk);
      const kick = drunk > 0.3 ? Math.sin(time * 6) * 0.35 * drunk : 0;
      t.crouch = 0;
      t.rootPitch = sw;
      t.shL = t.shR = Math.min(3.05, 2.55 + Math.max(0, rel - 1.7) * 0.6);
      t.elbowL = t.elbowR = 0.25;
      t.armOutL = t.armOutR = 0.18;
      t.torsoPitch = -0.08;
      t.headPitch = -0.45;
      t.hipL = 0.35 + kick;
      t.hipR = 0.3 - kick;
      t.kneeL = 0.5 + Math.abs(kick);
      t.kneeR = 0.45;
      t.footPitch = -0.2;
      t.expr = 2;
      return 14;
    }
    case CA.pull:
    case CA.onto: {
      // hands on the edge: haul up until the arms push down at the hips, a knee onto the top, stand up
      const split = k === CA.pull ? 0.55 : 0.45;
      if (u < split) {
        const a = sm(u / split);
        const high = k === CA.pull ? 2.7 : 1.2 + Math.min(1.2, rel) * 0.6;
        t.shL = t.shR = high + (0.4 - high) * a;
        t.elbowL = t.elbowR = 0.25 + 1.7 * Math.sin(Math.PI * a);
        t.armOutL = t.armOutR = 0.25 + 0.2 * a;
        t.torsoPitch = 0.55 * a;
        t.headPitch = -0.3 + 0.3 * a;
        t.hipL = 0.4 + 0.5 * a;
        t.hipR = 0.3;
        t.kneeL = 0.6 + 0.5 * a;
        t.kneeR = 0.4;
        t.crouch = 0;
      } else {
        const b = sm((u - split) / (1 - split));
        const knee = Math.sin(Math.PI * b);
        t.shL = t.shR = 0.4 - 0.3 * b;
        t.elbowL = t.elbowR = 0.15 + 0.3 * (1 - b);
        t.armOutL = t.armOutR = 0.35;
        t.torsoPitch = 0.55 * (1 - b) + 0.05;
        t.headPitch = 0;
        t.hipL = 0.4 + 1.3 * knee;
        t.kneeL = 0.6 + 1.6 * knee;
        t.hipR = 0.2 * (1 - b);
        t.kneeR = 0.3 * (1 - b);
        t.crouch = 0.25 * knee;
      }
      t.expr = 2;
      return 22;
    }
    case CA.slap: {
      // palms flat on a wall that is way too high, sliding down it
      t.shL = t.shR = 2.5;
      t.armOutL = t.armOutR = 0.45;
      t.elbowL = t.elbowR = 0.35;
      t.torsoPitch = -0.12;
      t.headPitch = -0.2;
      t.hipL = t.hipR = 0.25;
      t.kneeL = t.kneeR = 0.35;
      t.expr = 2;
      return 30;
    }
    case CA.ladder: {
      // hand over hand, the opposite foot stepping up a rung with each hand
      const c = Math.sin(y * LADDER_CYCLE);
      t.crouch = 0;
      t.torsoPitch = 0.06;
      t.headPitch = -0.3;
      t.shL = 2.35 + 0.35 * c;
      t.shR = 2.35 - 0.35 * c;
      t.elbowL = 0.55 - 0.3 * c;
      t.elbowR = 0.55 + 0.3 * c;
      t.armOutL = t.armOutR = 0.15;
      t.hipL = 0.6 - 0.45 * c;
      t.hipR = 0.6 + 0.45 * c;
      t.kneeL = 0.8 - 0.6 * c;
      t.kneeR = 0.8 + 0.6 * c;
      t.footPitch = 0;
      t.expr = drunk > 0.4 ? 2 : 1;
      return 20;
    }
    case CA.slip: {
      // boots go: arms windmill, falling backwards off the edge
      t.shL = 2.2 + Math.sin(time * 13) * 0.6;
      t.shR = 2.2 + Math.sin(time * 13 + Math.PI) * 0.6;
      t.armOutL = t.armOutR = 1.1;
      t.elbowL = t.elbowR = 0.3;
      t.rootPitch = 0.35 * u;
      t.torsoPitch = -0.35;
      t.hipL = 0.9;
      t.kneeL = 0.6;
      t.hipR = 0.1;
      t.expr = 2;
      return 24;
    }
  }
  return 14;
}

/** Local avatar: pose from the sim act. */
export function climbPoseLocal(t: Pose, a: ClimbAct, feetY: number, time: number, drunk: number): number {
  return climbPose(t, a.k, a.k === CA.hang ? 0 : Math.min(1, a.t / a.dur), a.ey - feetY, time, drunk, !!a.fail, feetY);
}

/** What a remote player's hang is looked up in: World.climbShapes. */
export interface LadderLookup {
  climbShapes?(x: number, z: number, r: number, out: ClimbShape[]): number;
}
const near: ClimbShape[] = [];

/**
 * Is a hang at feet (x, y, z) on a wall ladder? The wire sends a ladder climb as a hang (no room for its own act
 * kind), and every client places the ladders the same way, so the shapes here say which hangs are ladders.
 */
export function hangOnLadder(w: LadderLookup, x: number, y: number, z: number): boolean {
  const n = w.climbShapes ? w.climbShapes(x, z, 1, near) : 0;
  for (let i = 0; i < n; i++) {
    const sh = near[i];
    if (sh.ck !== CK.ladder) continue;
    // local z is the wall's outward normal (s, c); the climber's feet are a little out from the rails
    const dx = x - sh.x,
      dz = z - sh.z;
    const across = dx * sh.c - dz * sh.s,
      out = dx * sh.s + dz * sh.c;
    if (Math.abs(across) < sh.hw + 0.3 && out > -0.3 && out < 1 && y > sh.base - 0.5 && y < sh.base + sh.h + 0.5) return true;
  }
  return false;
}

/** typical act lengths (s) for remote players: progress runs on our clock between the 10 Hz samples */
const DUR = [0.5, 0.75, 1, 0.95, 0.6, 0.3, 0.5];
const rem = new Map<number, { k: number; u: number; ladder: boolean }>();

/**
 * Remote player: pose from the wire code (vcol), the feet at (x, y, z). A hang on a wall ladder is drawn climbing
 * it. Returns the smoothing rate, or null when not climbing.
 */
export function remoteClimbPose(
  id: number,
  vcol: number,
  t: Pose,
  time: number,
  dt: number,
  drunk: number,
  world: LadderLookup,
  x: number,
  y: number,
  z: number,
): number | null {
  const w = climbFromWire(vcol);
  if (!w || w.k < 0) {
    rem.delete(id);
    return null;
  }
  let r = rem.get(id);
  if (!r || r.k !== w.k) rem.set(id, (r = { k: w.k, u: w.u, ladder: false }));
  // until it is found to be one (the first samples may come before they are on the ladder's line)
  if (ROOFSTAIRS_ENABLED && w.k === CA.hang && !r.ladder) r.ladder = hangOnLadder(world, x, y, z);
  if (r.ladder) return climbPose(t, CA.ladder, 0, w.rel, time, drunk, w.fail, y);
  r.u = Math.min(1, Math.max(r.u + dt / (DUR[w.k] ?? 0.6), w.u));
  return climbPose(t, w.k, r.u, w.rel, time, drunk, w.fail);
}

/** A remote player's climb as last drawn (for tests): the act kind, CA.ladder for a hang on a ladder; -1 if none. */
export function remoteClimbKind(id: number): number {
  const r = rem.get(id);
  return !r ? -1 : r.ladder ? CA.ladder : r.k;
}
