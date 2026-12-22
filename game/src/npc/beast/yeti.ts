import { Color, Euler, Matrix4, Vector3 } from "three";
import type { Coat } from "./coats";
import { BONE, BONES, type BeastData } from "./data";
import { resetBeastPose, type BeastPose, type LegPose } from "./pose";

const coat = (...hex: string[]): Coat => hex.map((h) => new Color(h));
/** Loaded white from the open fell, and the thinner, darker coat of one that lives among the trees. */
export const YETI_COATS: readonly Coat[] = [
  coat("#f3f6f9", "#b4c1cd", "#665f59", "#5b5550", "#38332f", "#171412", "#857b6d", "#c8d2da"),
  coat("#e4e9ec", "#94a0a6", "#4f483f", "#4f4944", "#2b2621", "#14110f", "#756b5d", "#c8d2da"),
];

const TAU = Math.PI * 2;
const E = new Euler();
const R = new Matrix4();
const HIP = new Vector3();
const KNEE = new Vector3();
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const ORIGIN = new Vector3();
const IDENTITY = new Matrix4();
export const YETI_LIFT = 0.3;
const TOE = 0.24;
const TWIST = 1.35;
const REACH = 0.995;

function turn(out: Matrix4, parent: Matrix4, from: Vector3, to: Vector3, pitch: number, yaw: number, roll: number, dx = 0, dy = 0): void {
  R.makeRotationFromEuler(E.set(pitch, yaw, roll, "YZX"));
  R.setPosition(to.x - from.x + dx, to.y - from.y + dy, to.z - from.z);
  out.multiplyMatrices(parent, R);
}
const lean = (from: Vector3, to: Vector3): number => Math.atan2(from.z - to.z, from.y - to.y);
const corner = (near: number, d: number, far: number): number => Math.acos(clamp((near * near + d * d - far * far) / (2 * near * d), -1, 1));
const heel = (L: LegPose): number => Math.max(0, -L.a - 0.12) * 1.1 * (1 - 0.4 * clamp(L.l, 0, 1));
const footX = (at: Vector3, L: LegPose, side: number): number => at.x + L.out * side;
const footY = (at: Vector3, L: LegPose): number => at.y + L.l * YETI_LIFT + TOE * Math.sin(heel(L));
const footZ = (at: Vector3, L: LegPose): number => at.z - Math.sin(L.a) * 0.8;

/**
 * Bones of a body on two legs. It has no tail or ears, so those numbers mean something else here:
 * `tail` rolls the pelvis over a foot and `tailYaw` turns it, `earBack` bends the crown forward and sideways,
 * `earOut` bends each elbow sideways. In `legs`, 0 and 1 are the arms (`l` bends the elbow, `plant` 0 turns the palm forward).
 */
export function solveYeti(body: BeastData, p: BeastPose, bones: Matrix4[]): void {
  const at = body.pivots;
  const hips = bones[BONE.hips],
    chest = bones[BONE.chest],
    head = bones[BONE.head];
  const sway = -Math.sin(p.tail) * at[BONE.hips].y * 0.9;
  turn(hips, IDENTITY, ORIGIN, at[BONE.hips], p.hips, p.tailYaw, p.tail, sway, -p.lower);
  let sink = 0;
  for (let k = 2; k < 4; k++) {
    const L = p.legs[k];
    const down = Math.min(1, 1 - L.l / 0.4);
    if (down <= 0) continue;
    const foot = at[BONE.foot[k]];
    HIP.subVectors(at[BONE.upper[k]], at[BONE.hips]).applyMatrix4(hips);
    const far = Math.hypot(footX(foot, L, k % 2 ? 1 : -1) - HIP.x, footZ(foot, L) - HIP.z);
    const leg = (at[BONE.upper[k]].distanceTo(at[BONE.lower[k]]) + at[BONE.lower[k]].distanceTo(foot)) * REACH;
    sink = Math.max(sink, down * (HIP.y - footY(foot, L) - Math.sqrt(Math.max(0.04, leg * leg - far * far))));
  }
  hips.elements[13] -= sink;
  turn(chest, hips, at[BONE.hips], at[BONE.chest], p.chest, p.chestYaw, -p.tail * 0.45);
  turn(bones[BONE.neck], chest, at[BONE.chest], at[BONE.neck], p.neck * 0.5, p.neckYaw * 0.4, 0);
  turn(bones[BONE.nape], bones[BONE.neck], at[BONE.neck], at[BONE.nape], p.neck * 0.5, p.neckYaw * 0.6, 0);
  turn(head, bones[BONE.nape], at[BONE.nape], at[BONE.head], p.head, p.headYaw, p.headRoll);
  turn(bones[BONE.jaw], head, at[BONE.head], at[BONE.jaw], -p.jaw - (p.hips + p.chest + p.neck + p.head) * 0.9, 0, 0);
  turn(bones[BONE.tail], bones[BONE.nape], at[BONE.nape], at[BONE.tail], p.earBack[0] * 0.5, 0, p.earBack[1] * 0.5);
  turn(bones[BONE.tailTip], bones[BONE.tail], at[BONE.tail], at[BONE.tailTip], p.earBack[0], 0, p.earBack[1]);
  const upright = p.hips + p.chest;
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    const swing = p.legs[i + 2];
    turn(bones[BONE.ear[i]], hips, at[BONE.hips], at[BONE.ear[i]], swing.a * 0.3 - p.hips * 0.7, 0, 0.15 * Math.abs(swing.a) * side - p.tail * 0.7);
    const L = p.legs[i];
    const u = BONE.upper[i],
      w = BONE.lower[i],
      f = BONE.foot[i];
    turn(bones[u], chest, at[BONE.chest], at[u], L.a - upright * 0.85, 0, L.out * side - p.tail * 0.5);
    turn(bones[w], bones[u], at[u], at[w], L.l * 1.8, 0, p.earOut[i] * side);
    turn(bones[f], bones[w], at[w], at[f], -L.l * 0.35, -TWIST * (1 - L.plant) * side, p.earOut[i] * 0.35 * side);
    leg(at, p.legs[i + 2], i + 2, side, hips, bones);
  }
  for (let b = 0; b < BONES; b++) {
    const e = bones[b].elements;
    const v = at[b];
    for (let r = 0; r < 3; r++) e[12 + r] -= e[r] * v.x + e[4 + r] * v.y + e[8 + r] * v.z;
  }
}

/** The foot stays where the pose puts it on the snow; hip and knee follow. */
function leg(at: Vector3[], L: LegPose, k: number, side: number, hips: Matrix4, bones: Matrix4[]): void {
  const top = at[BONE.upper[k]],
    knee = at[BONE.lower[k]],
    foot = at[BONE.foot[k]];
  HIP.subVectors(top, at[BONE.hips]).applyMatrix4(hips);
  const upper = top.distanceTo(knee),
    lower = knee.distanceTo(foot);
  const dx = footX(foot, L, side) - HIP.x,
    dy = footY(foot, L) - HIP.y,
    dz = footZ(foot, L) - HIP.z;
  const far = Math.hypot(dx, dy, dz);
  const d = clamp(far, 0.3, (upper + lower) * 0.999);
  const roll = Math.atan2(dx, -dy);
  const pitch = Math.asin(clamp(-dz / far, -1, 1));
  const thigh = pitch + corner(upper, d, lower);
  const shin = pitch - corner(lower, d, upper);
  place(bones[BONE.upper[k]], HIP, thigh - lean(top, knee), roll);
  KNEE.subVectors(knee, top).applyMatrix4(bones[BONE.upper[k]]);
  place(bones[BONE.lower[k]], KNEE, shin - lean(knee, foot), roll);
  HIP.subVectors(foot, knee).applyMatrix4(bones[BONE.lower[k]]);
  place(bones[BONE.foot[k]], HIP, -heel(L) + 0.25 * clamp(L.l, 0, 1) * (L.a > 0 ? 1 : 0), 0);
}
function place(out: Matrix4, p: Vector3, pitch: number, roll: number): void {
  out.makeRotationFromEuler(E.set(pitch, 0, roll, "YZX")).setPosition(p.x, p.y, p.z);
}

export interface YetiMood {
  /** Stride position, 0..1. */
  phase: number;
  v: number;
  /** 0..1 how far the arm is up. */
  wave: number;
  time: number;
  /** How much the ground rises per metre ahead of it and to its right. */
  ahead: number;
  right: number;
}

/** Metres covered by one full stride. */
export const yetiStride = (v: number): number => 0.95 + 0.34 * v;

function step(L: LegPose, at: number, duty: number, a: number, lift: number): void {
  const u = at - Math.floor(at);
  if (u < duty) {
    L.a = a * (1 - (2 * u) / duty);
    L.l = 0;
    return;
  }
  const s = (u - duty) / (1 - duty);
  L.a = a * (2 * smooth(0, 1, s) - 1);
  L.l = Math.sin(Math.PI * s) * lift;
}

/** Standing like a tree, rolling along with its knuckles near the snow, striding off, bolting, and waving. */
export function yetiPose(p: BeastPose, m: YetiMood): BeastPose {
  resetBeastPose(p);
  const [armL, armR, legL, legR] = p.legs;
  const go = smooth(0, 1, m.v);
  const run = smooth(2.4, 6, m.v);
  const still = (1 - go) * (1 - m.wave);
  const duty = 0.63 - 0.25 * run;
  const a = Math.asin(Math.min(0.5, (yetiStride(m.v) * duty) / 2) / 0.8) * go;
  const lift = (0.42 + 0.55 * run) * go;
  step(legR, m.phase, duty, a, lift);
  step(legL, m.phase + 0.5, duty, a, lift);
  const beat = (m.phase - duty / 2) * TAU;
  const over = Math.cos(beat);

  p.tail = -over * (0.115 - 0.055 * run) * go;
  p.tailYaw = Math.sin(m.phase * TAU + 1.2) * 0.16 * go;
  p.chestYaw = -p.tailYaw * 1.9;
  p.lower = (0.06 + 0.05 * run - 0.03 * Math.cos(beat * 2)) * go;
  p.hips = -0.1 * go - 0.16 * run;
  p.chest = -0.1 * go - 0.2 * run - 0.05 * still + 0.06 * m.wave;
  p.neck = 0.1 * go + 0.22 * run - 0.1 * still + 0.03 * m.wave;
  p.head = 0.06 * go + 0.1 * run - 0.06 * still;
  p.neckYaw = -(p.tailYaw + p.chestYaw) * 0.8;
  p.headRoll = -p.tail * 0.4;

  const swing = Math.cos(m.phase * TAU - 0.35);
  const reach = 0.24 * go + 0.4 * run;
  armR.a = -swing * reach - (0.04 + 0.2 * run) * go;
  armL.a = swing * reach - (0.04 + 0.2 * run) * go;
  armR.l = (0.08 + 0.08 * Math.max(0, -swing)) * go + 0.3 * run;
  armL.l = (0.08 + 0.08 * Math.max(0, swing)) * go + 0.3 * run;
  armR.out = 0.05 * go + 0.3 * run;
  armL.out = 0.05 * go + 0.3 * run;

  // the crown is as heavy as a spruce's and always arrives a little late
  p.earBack[0] = 0.1 * Math.cos(beat * 2 - 1.1) * go * (1 + run) - 0.14 * run;
  p.earBack[1] = Math.cos(beat - 0.9) * 0.16 * go + Math.sin(m.time * 0.9) * 0.02;

  if (m.wave > 0.001) {
    const w = m.wave;
    const sweep = Math.sin(m.time * 5);
    armR.a += (0.25 - armR.a) * w;
    armR.l += (0.12 - armR.l) * w;
    armR.out += (2.35 + sweep * 0.08 - armR.out) * w;
    armR.plant = 1 - w;
    p.earOut[1] = (0.3 + sweep * 0.42) * w;
    armL.out += 0.06 * w;
    p.tail += 0.06 * w;
    p.headRoll += (0.1 + sweep * 0.03) * w;
    p.earBack[1] += Math.sin(m.time * 5 - 1.2) * 0.13 * w;
  }

  for (let i = 2; i < 4; i++) {
    const L = p.legs[i];
    L.l += clamp(Math.sin(L.a) * 0.8 * m.ahead + (i % 2 ? 0.21 : -0.21) * m.right, -0.25, 0.25) / YETI_LIFT;
  }
  return p;
}
