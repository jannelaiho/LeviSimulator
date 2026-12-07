/**
 * (fight2) Where fists and boots actually are, and what they touch. Forward kinematics of the jointed figure
 * (same chain as src/npc/rig.ts CharacterBatch.add) run on the move poses (src/combat/poses.ts) at a few instants
 * of a move's live window; the limb tip's path is a swept capsule tested against the targets' body capsules.
 * The contact height on the target gives the zone (head / body / leg).
 */
import * as THREE from "three";
import type { Pose } from "../npc/rig";
import { MOVES, type Limb, type MoveId, type Zone } from "./moves";
import { movePose } from "./poses";

// same body dimensions and neutral pose as src/npc/rig.ts (copied: rig.ts drags in the whole renderer)
const HIP_H = 0.92;
const NEUTRAL: Pose = {
  rootPitch: 0,
  rootRoll: 0,
  rootY: 0,
  rootYaw: 0,
  rootX: 0,
  rootZ: 0,
  crouch: 0,
  pelvisYaw: 0,
  torsoPitch: 0,
  torsoRoll: 0,
  torsoYaw: 0,
  headPitch: 0,
  headYaw: 0,
  hipL: 0,
  hipR: 0,
  legOutL: 0.03,
  legOutR: 0.03,
  kneeL: 0.05,
  kneeR: 0.05,
  footPitch: 0,
  footL: 0,
  footR: 0,
  shL: 0,
  shR: 0,
  armOutL: 0.12,
  armOutR: 0.12,
  elbowL: 0.15,
  elbowR: 0.15,
  twistL: 0,
  twistR: 0,
  poleL: -1.2,
  poleR: -1.2,
  skiYawL: 0,
  skiYawR: 0,
  skis: 0,
  poles: false,
  board: false,
  boardCarry: false,
  sled: false,
  cup: false,
  badge: false,
  akja: false,
  shovel: false,
  phone: false,
  flag: false,
  counter: false,
  expr: 0,
  xc: false,
  xcSkiL: 0,
  xcSkiR: 0,
};
const resetPose = (p: Pose): Pose => Object.assign(p, NEUTRAL);
const THIGH = 0.42,
  SHIN = 0.42,
  UARM = 0.29,
  FARM = 0.27,
  SHOULDER_X = 0.2,
  HIP_X = 0.1;
const _e = new THREE.Euler(),
  _t = new THREE.Matrix4(),
  _s = new THREE.Vector3();
const R = new THREE.Matrix4(),
  R0 = new THREE.Matrix4(),
  Pm = new THREE.Matrix4(),
  Tm = new THREE.Matrix4(),
  Sm = new THREE.Matrix4(),
  Em = new THREE.Matrix4(),
  Lm = new THREE.Matrix4(),
  Km = new THREE.Matrix4();
function loc(
  out: THREE.Matrix4,
  parent: THREE.Matrix4,
  tx: number,
  ty: number,
  tz: number,
  rx: number,
  ry: number,
  rz: number,
  order: THREE.EulerOrder,
): THREE.Matrix4 {
  _e.set(rx, ry, rz, order);
  _t.makeRotationFromEuler(_e);
  _t.elements[12] = tx;
  _t.elements[13] = ty;
  _t.elements[14] = tz;
  return out.multiplyMatrices(parent, _t);
}

/** World position of a limb tip for a figure at (x, y, z) facing yaw in pose p (scale sc, bulk). */
export function limbTip(
  out: THREE.Vector3,
  p: Pose,
  x: number,
  y: number,
  z: number,
  yaw: number,
  which: "handR" | "handL" | "footR" | "footL",
  sc = 1,
  bulk = 1,
): THREE.Vector3 {
  _e.set(0, yaw, 0, "YXZ");
  R0.makeRotationFromEuler(_e);
  R0.scale(_s.set(sc, sc, sc));
  R0.elements[12] = x;
  R0.elements[13] = y + p.rootY;
  R0.elements[14] = z;
  loc(R, R0, 0, 0, 0, p.rootPitch, 0, p.rootRoll, "XYZ");
  loc(Pm, R, 0, HIP_H - p.crouch, 0, 0, p.pelvisYaw, 0, "XYZ");
  if (which === "handR" || which === "handL") {
    const s = which === "handL" ? -1 : 1,
      L = s < 0;
    loc(Tm, Pm, 0, 0.05, 0, -p.torsoPitch, p.torsoYaw, p.torsoRoll, "XZY");
    loc(Sm, Tm, s * SHOULDER_X * bulk, 0.48, 0, L ? p.shL : p.shR, s * ((L ? p.twistL : p.twistR) ?? 0), s * (L ? p.armOutL : p.armOutR), "ZXY");
    loc(Em, Sm, 0, -UARM, 0, L ? p.elbowL : p.elbowR, 0, 0, "XYZ");
    return out.set(0, -FARM - 0.04, 0).applyMatrix4(Em);
  }
  const s = which === "footL" ? -1 : 1,
    L = s < 0;
  const hip = L ? p.hipL : p.hipR,
    knee = L ? p.kneeL : p.kneeR,
    o = L ? p.legOutL : p.legOutR;
  loc(Lm, Pm, s * HIP_X, 0, 0, hip, 0, s * o, "ZXY");
  loc(Km, Lm, 0, -THIGH, 0, -knee, 0, 0, "XYZ");
  return out.set(0, -SHIN - 0.04, -0.06).applyMatrix4(Km);
}

/** A target body as the sweep sees it: a vertical capsule (feet at y, height h, radius r). */
export interface SweepTarget {
  x: number;
  y: number;
  z: number;
  r: number;
  h: number;
  /** lying down (only stomps reach them; a flat capsule along the ground) */
  down?: boolean;
  /** extra radius for a target drawn late (remote players) */
  slack?: number;
  ref: unknown;
}
export interface SweepHit {
  ref: unknown;
  zone: Zone;
  x: number;
  y: number;
  z: number;
  /** horizontal direction of the blow (unit) */
  fx: number;
  fz: number;
  /** which side of the victim it came from, as the victim sees it (-1 left .. 1 right) */
  side: number;
  /** seconds into the move when it touched */
  t: number;
}

const POSE: Pose = { ...NEUTRAL };
const A = new THREE.Vector3(),
  B = new THREE.Vector3(),
  A2 = new THREE.Vector3(),
  B2 = new THREE.Vector3();
const tips = (limb: Limb): ("handR" | "handL" | "footR" | "footL")[] => (limb === "hands" ? ["handR", "handL"] : limb === "feet" ? ["footR", "footL"] : [limb]);

/**
 * Sweep move m for an attacker at (x, y, z, yaw): the limb path from hitAt - pre to hitAt + post (attacker's
 * forward drift `advance` m spread over it). Returns the first target touched (earliest instant, then closest).
 * slow = the attacker's time stretch; aimErr rad turns the whole strike off line (drink).
 */
export function sweep(
  m: MoveId,
  x: number,
  y: number,
  z: number,
  yaw: number,
  targets: readonly SweepTarget[],
  opt: { slow?: number; aimErr?: number; advance?: number; sc?: number; skip?: unknown } = {},
): SweepHit | null {
  const d = MOVES[m];
  const slow = opt.slow ?? 1,
    sc = opt.sc ?? 1;
  const yw = yaw + (opt.aimErr ?? 0);
  const fx = -Math.sin(yw),
    fz = -Math.cos(yw);
  const t0 = Math.max(0, (d.hitAt - d.pre) * slow),
    t1 = (d.hitAt + d.post) * slow;
  const N = 7;
  // quick reject: nothing within 2.6 m
  let any = false;
  for (const g of targets) if (g.ref !== opt.skip && Math.hypot(g.x - x, g.z - z) < 2.6 + g.r) any = true;
  if (!any) return null;
  const limbs = tips(d.limb);
  let best: SweepHit | null = null,
    bestScore = Infinity;
  for (const which of limbs) {
    for (let i = 0; i <= N; i++) {
      const t = t0 + ((t1 - t0) * i) / N;
      const adv = (opt.advance ?? 0) * (i / N);
      resetPose(POSE);
      movePose(POSE, m, t, slow, false);
      limbTip(B, POSE, x + fx * adv, y, z + fz * adv, yw, which, sc);
      if (i === 0) {
        A.copy(B);
        continue;
      }
      // the segment A -> B, sampled
      for (let k = 1; k <= 3; k++) {
        A2.lerpVectors(A, B, k / 3);
        for (const g of targets) {
          if (g.ref === opt.skip) continue;
          const rr = g.r + d.tipR + (g.slack ?? 0);
          let hit = false,
            zone: Zone = "body";
          if (g.down) {
            if (!d.downOnly) continue;
            // lying: a low capsule ~1.6 m long; the boot only has to come down near it
            if (Math.hypot(A2.x - g.x, A2.z - g.z) < 0.85 + (g.slack ?? 0) && A2.y < g.y + 0.55) hit = true;
          } else {
            if (d.downOnly) continue;
            const dh = Math.hypot(A2.x - g.x, A2.z - g.z);
            const rel = (A2.y - g.y) / Math.max(0.5, g.h);
            if (dh < rr && rel > -0.05 && rel < 1.08) {
              hit = true;
              zone = rel > 0.74 ? "head" : rel > 0.42 ? "body" : "leg";
            }
          }
          if (!hit) continue;
          const score = i * 10 + Math.hypot(g.x - x, g.z - z);
          if (score < bestScore) {
            bestScore = score;
            // side as the victim sees it: the blow's sideways component relative to the victim facing the attacker
            const bx = A2.x - A.x,
              bz = A2.z - A.z;
            const tx = g.x - x,
              tz = g.z - z,
              tl = Math.hypot(tx, tz) || 1;
            const lat = (bx * -tz + bz * tx) / tl; // + = moving to the attacker's left
            best = { ref: g.ref, zone: d.zone ?? zone, x: A2.x, y: A2.y, z: A2.z, fx: tx / tl, fz: tz / tl, side: Math.max(-1, Math.min(1, lat * 6)), t };
          }
        }
      }
      if (best) break;
      A.copy(B);
    }
  }
  return best;
}

/** Furthest forward reach (m from the attacker's centre) of move m's limb over its live window (tests / tuning). */
export function reachOf(m: MoveId): number {
  const d = MOVES[m];
  let r = 0;
  for (let i = 0; i <= 10; i++) {
    const t = d.hitAt - d.pre + ((d.pre + d.post) * i) / 10;
    resetPose(POSE);
    movePose(POSE, m, t, 1, false);
    for (const w of tips(d.limb)) r = Math.max(r, -limbTip(A, POSE, 0, 0, 0, 0, w).z);
  }
  void B2;
  return r;
}
