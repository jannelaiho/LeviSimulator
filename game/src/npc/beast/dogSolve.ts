import { Matrix4, type Vector3 } from "three";
import { BONE, type BeastData } from "./data";
import { newBeastPose, resetBeastPose, solveBeast, type BeastPose } from "./pose";

export interface DogPose extends BeastPose {
  /** How far each foot is laid back flat on the ground, in radians, as when a dog sits. */
  paws: [number, number, number, number];
  tip: number;
  tipYaw: number;
  /** Lying over on one side. */
  roll: number;
}

export const newDogPose = (): DogPose => ({ ...newBeastPose(), paws: [0, 0, 0, 0], tip: 0, tipYaw: 0, roll: 0 });
export function resetDogPose(p: DogPose): void {
  resetBeastPose(p);
  p.paws.fill(0);
  p.tip = p.tipYaw = p.roll = 0;
}

const R = new Matrix4();
const ROLL = new Matrix4();
const LIFT = 0.36;
const SLIDE = 0.07;
const PAD = 0.03;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const lean = (from: Vector3, to: Vector3): number => Math.atan2(from.z - to.z, from.y - to.y);
const span = (a: Vector3, b: Vector3): number => Math.hypot(a.y - b.y, a.z - b.z);
const corner = (near: number, d: number, far: number): number => Math.acos(clamp((near * near + d * d - far * far) / (2 * near * d), -1, 1));

/** out = parent, then yaw, roll and pitch about a point of the sculpted body. */
function turn(out: Matrix4, parent: Matrix4, at: Vector3, pitch: number, yaw: number, roll: number, dy = 0, dz = 0): void {
  const cx = Math.cos(pitch),
    sx = Math.sin(pitch),
    cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    cz = Math.cos(roll),
    sz = Math.sin(roll);
  const e = R.elements;
  e[0] = cy * cz;
  e[1] = sz;
  e[2] = -sy * cz;
  e[4] = -cy * sz * cx + sy * sx;
  e[5] = cz * cx;
  e[6] = sy * sz * cx + cy * sx;
  e[8] = cy * sz * sx + sy * cx;
  e[9] = -cz * sx;
  e[10] = -sy * sz * sx + cy * cx;
  for (let r = 0; r < 3; r++) e[12 + r] = -(e[r] * at.x + e[4 + r] * at.y + e[8 + r] * at.z);
  e[12] += at.x;
  e[13] += at.y + dy;
  e[14] += at.z + dz;
  out.multiplyMatrices(parent, R);
}

/** `solveBeast` with the legs of an animal that walks on its toes: elbow back, knee forward, long hind foot. */
export const solveDog: typeof solveBeast = (body, pose, bones) => {
  const p = pose as DogPose;
  solveBeast(body, p, bones);
  turn(bones[BONE.tailTip], bones[BONE.tail], body.pivots[BONE.tailTip], p.tip, p.tipYaw, 0);
  for (let k = 0; k < 4; k++) limb(body, p, k, bones);
  if (!p.roll) return;
  ROLL.makeRotationZ(p.roll);
  for (const b of bones) b.premultiply(ROLL);
};

/** Leans the long bones of a foot back while its toes stay flat: one bone cannot bend, so it is sheared. */
function layBack(foot: Vector3, lay: number): Matrix4 {
  const c = Math.cos(lay),
    s = Math.sin(lay);
  return R.set(1, 0, 0, 0, 0, c, 0, foot.y * (1 - c), 0, s, 1, -foot.y * s, 0, 0, 0, 1);
}

function limb(body: BeastData, p: DogPose, k: number, bones: Matrix4[]): void {
  const at = body.pivots;
  const front = k < 2;
  const u = BONE.upper[k],
    w = BONE.lower[k],
    f = BONE.foot[k];
  const parent = bones[front ? BONE.chest : BONE.hips];
  const pitch = front ? p.hips + p.chest : p.hips;
  const L = p.legs[k];
  const top = at[u],
    knee = at[w],
    foot = at[f];
  const e = parent.elements;
  const y = e[1] * top.x + e[5] * top.y + e[9] * top.z + e[13];
  const pad = foot.z - PAD;
  const rest = Math.hypot(top.y, top.z - pad);
  const angle = Math.atan2(top.z - pad, top.y) + L.a + pitch * (1 - L.plant);
  const loose = rest * (1 - 0.55 * L.l);
  const drop = (y - L.l * LIFT * rest) / Math.max(0.3, Math.cos(angle));
  const want = Math.max(rest * 0.2, loose + (drop - loose) * L.plant);
  const lay = p.paws[k];
  const toes = Math.min(0, L.a + 0.12) * 1.1 * L.plant - L.l * (front ? 1.25 : 0.6) + pitch * (1 - L.plant);
  const cy = Math.cos(toes),
    sy = Math.sin(toes);
  const heel = foot.y * Math.cos(lay),
    set = PAD + foot.y * Math.sin(lay);
  const down = Math.cos(angle) * want - (heel * cy - set * sy);
  const ahead = Math.sin(angle) * want - (heel * sy + set * cy);
  const upper = span(top, knee),
    lower = span(knee, foot);
  const d = Math.hypot(down, ahead);
  const reach = clamp(d, Math.abs(upper - lower) + 0.015, (upper + lower) * 0.998);
  const slide = clamp(d - reach, -SLIDE, SLIDE);
  const aim = Math.atan2(ahead, down);
  const bend = front ? -1 : 1;
  const turnUpper = aim + bend * corner(upper, reach, lower) - lean(top, knee);
  const turnLower = aim - bend * corner(lower, reach, upper) - lean(knee, foot);
  turn(bones[u], parent, top, turnUpper - pitch, 0, L.out * (k % 2 ? 1 : -1), -Math.cos(aim - pitch) * slide, -Math.sin(aim - pitch) * slide);
  turn(bones[w], bones[u], knee, turnLower - turnUpper, 0, 0);
  turn(bones[f], bones[w], foot, toes - turnLower, 0, 0);
  if (lay) bones[f].multiply(layBack(foot, lay));
}
