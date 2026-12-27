import * as THREE from "three";
import type { ArmAt } from "../hands/timing";
import { raised } from "../npc/body/motion";
import { newPose } from "../npc/rig";
import { FARM, newArmFrame, newBodyFrame, placeArm, placeBody, placeRoot } from "../npc/skeleton";
import { clamp } from "../math.ts";

/** Half the width of a glass: two centres this far from the middle touch. */
export const GLASS_R = 0.034;
const ARM_OUT = 0.1;
const LEAN_STEP = 0.08;
const LEAN_MAX = 0.4;
const SEAT_LEAN_MAX = 0.88;
const ARM_DOWN = [ARM_OUT];
const SEAT_OUTS = [ARM_OUT, 0.5, 0.9];
const UPRIGHT = [0];
const SEAT_ROLLS = [0, 0.15, -0.15, 0.3, -0.3];
const NEAR_M = 0.012;
const SEAT_NEAR_M = 0.004;
const LO = [-0.6, 0.05, -0.5];
const HI = [2.0, 2.3, 1.3];

const pose = newPose();
const body = newBodyFrame();
const arm = newArmFrame();
const drawn = { raiseL: 0, raiseR: 0, shrug: 0, armOut: 0 };
const at = new THREE.Vector3();
const x = [0, 0, 0];
const r = [0, 0, 0];
const J = [0, 0, 0, 0, 0, 0, 0, 0, 0];
let turned = 0;

export interface Build {
  scale: number;
  bulk: number;
  crouch?: number;
  pitch?: number;
  sits?: boolean;
}

/** Where the glass in the right hand is, in metres from the feet of a figure that looks along -z. */
export function glassAt(out: THREE.Vector3, a: ArmAt, b: Build, twist = 0): THREE.Vector3 {
  pose.crouch = b.crouch ?? 0;
  pose.torsoYaw = twist;
  pose.torsoRoll = a.roll ?? 0;
  pose.shR = a.sh;
  pose.elbowR = a.el;
  pose.twistR = a.tw;
  pose.armOutR = a.out;
  pose.torsoPitch = (b.pitch ?? 0) + a.lean;
  placeRoot(body.root, 0, 0, 0, 0, pose, b.scale);
  placeBody(body, pose, 0);
  drawn.raiseR = raised(a.sh);
  placeArm(arm, body.torso, pose, false, b.bulk, drawn);
  return out.set(0, -FARM - 0.06, -0.04).applyMatrix4(arm.fore);
}

const REST: ArmAt = { sh: 0, el: 0, out: 0, tw: 0, lean: 0, roll: 0 };
/** How high the shoulders are over the feet. */
export function shoulderHeight(b: Build): number {
  glassAt(at, REST, b);
  return at.set(0, 0, 0).applyMatrix4(arm.upper).y;
}

function miss(a: ArmAt, b: Build, tx: number, ty: number, tz: number): number {
  a.sh = x[0];
  a.el = x[1];
  a.tw = x[2];
  glassAt(at, a, b, turned);
  r[0] = at.x - tx;
  r[1] = at.y - ty;
  r[2] = at.z - tz;
  return Math.hypot(r[0], r[1], r[2]);
}

function settle(a: ArmAt, b: Build, tx: number, ty: number, tz: number): number {
  x[0] = 1.0;
  x[1] = 1.1;
  x[2] = 0.3;
  let err = miss(a, b, tx, ty, tz);
  let damp = 0.02;
  for (let it = 0; it < 24 && err > 0.002; it++) {
    const r0 = r[0],
      r1 = r[1],
      r2 = r[2];
    for (let j = 0; j < 3; j++) {
      const keep = x[j];
      x[j] = keep + 1e-3;
      miss(a, b, tx, ty, tz);
      J[j] = (r[0] - r0) / 1e-3;
      J[3 + j] = (r[1] - r1) / 1e-3;
      J[6 + j] = (r[2] - r2) / 1e-3;
      x[j] = keep;
    }
    // (JtJ + damp) d = -Jt r
    const a00 = J[0] * J[0] + J[3] * J[3] + J[6] * J[6] + damp,
      a01 = J[0] * J[1] + J[3] * J[4] + J[6] * J[7],
      a02 = J[0] * J[2] + J[3] * J[5] + J[6] * J[8],
      a11 = J[1] * J[1] + J[4] * J[4] + J[7] * J[7] + damp,
      a12 = J[1] * J[2] + J[4] * J[5] + J[7] * J[8],
      a22 = J[2] * J[2] + J[5] * J[5] + J[8] * J[8] + damp;
    const g0 = -(J[0] * r0 + J[3] * r1 + J[6] * r2),
      g1 = -(J[1] * r0 + J[4] * r1 + J[7] * r2),
      g2 = -(J[2] * r0 + J[5] * r1 + J[8] * r2);
    const c00 = a11 * a22 - a12 * a12,
      c01 = a02 * a12 - a01 * a22,
      c02 = a01 * a12 - a02 * a11;
    const det = a00 * c00 + a01 * c01 + a02 * c02;
    if (Math.abs(det) < 1e-12) break;
    const d0 = (c00 * g0 + c01 * g1 + c02 * g2) / det,
      d1 = (c01 * g0 + (a00 * a22 - a02 * a02) * g1 + (a01 * a02 - a00 * a12) * g2) / det,
      d2 = (c02 * g0 + (a01 * a02 - a00 * a12) * g1 + (a00 * a11 - a01 * a01) * g2) / det;
    const p0 = x[0],
      p1 = x[1],
      p2 = x[2];
    x[0] = clamp(p0 + d0, LO[0], HI[0]);
    x[1] = clamp(p1 + d1, LO[1], HI[1]);
    x[2] = clamp(p2 + d2, LO[2], HI[2]);
    const next = miss(a, b, tx, ty, tz);
    if (next < err) {
      err = next;
      damp = Math.max(1e-4, damp * 0.5);
    } else {
      x[0] = p0;
      x[1] = p1;
      x[2] = p2;
      miss(a, b, tx, ty, tz);
      damp *= 6;
    }
  }
  return err;
}

/**
 * The arm, and the lean when the arm alone is too short, that hold the glass `forward` metres ahead of the feet,
 * `right` of the middle and `up` over the ground. Returns how far off it still is. Somebody seated cannot turn the feet:
 * `twist` is how far the upper body is turned to the left, and the arm may go out sideways and the body lean over.
 */
export function reachFor(out: ArmAt, b: Build, forward: number, right: number, up: number, twist = 0): number {
  turned = twist;
  let best = Infinity;
  let sh = 0,
    el = 0,
    tw = 0,
    lean = 0;
  let side = ARM_OUT;
  let roll = 0;
  const sits = b.sits === true;
  const leanMax = sits ? SEAT_LEAN_MAX : LEAN_MAX;
  const near = sits ? SEAT_NEAR_M : NEAR_M;
  search: for (const ro of sits ? SEAT_ROLLS : UPRIGHT)
    for (const o of sits ? SEAT_OUTS : ARM_DOWN)
      for (let l = 0; l <= leanMax + 1e-6; l += LEAN_STEP) {
        out.lean = l;
        out.out = o;
        out.roll = ro;
        const err = settle(out, b, right, up, -forward);
        if (err < best) {
          best = err;
          sh = x[0];
          el = x[1];
          tw = x[2];
          lean = l;
          side = o;
          roll = ro;
        }
        if (best <= near) break search;
      }
  out.out = side;
  out.roll = roll;
  out.sh = sh;
  out.el = el;
  out.tw = tw;
  out.lean = lean;
  return best;
}
