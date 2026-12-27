import * as THREE from "three";
import { drawnMotion, type Motion } from "./body/motion";
import { HIP_H } from "./legs";
import { loc } from "./localMatrix";
import type { Pose } from "./rig";
import type { Look } from "./rigTypes";
import { clamp01, smooth } from "../math.ts";

export { HIP_H, HIP_X, LEG, SHIN, THIGH } from "./legs";
export const TORSO_Y = 0.05;
export const SHOULDER_X = 0.165;
export const SHOULDER_Y = 0.43;
/** How far a lifted collarbone moves the shoulder out and up. */
export const RAISE_WIDE = 0.035;
export const RAISE_UP = 0.05;
const RAISE_OUT = 0.24;
const OVERHEAD_OUT = 0.26;
/** How far an arm swings out to clear the head, for a shoulder angle and how far its collarbone is lifted; a hand that grips something overhead adds it to `armOut` to stay on it. */
export const raiseOut = (shoulder: number, raise = 1): number => raise * (RAISE_OUT + OVERHEAD_OUT * smooth(clamp01((shoulder - 2) / 0.4)));
export const UARM = 0.29;
export const FARM = 0.27;
export const NECK_Y = 0.56;
export const HEAD_TOP = 0.44;
export const EYES = new THREE.Vector3(0, 0.17, -0.09);
export const MOUTH = new THREE.Vector3(0, 0.08, -0.15);

export interface BodyFrame {
  root: THREE.Matrix4;
  pelvis: THREE.Matrix4;
  torso: THREE.Matrix4;
  head: THREE.Matrix4;
}
export interface ArmFrame {
  upper: THREE.Matrix4;
  fore: THREE.Matrix4;
}
export const newBodyFrame = (): BodyFrame => ({
  root: new THREE.Matrix4(),
  pelvis: new THREE.Matrix4(),
  torso: new THREE.Matrix4(),
  head: new THREE.Matrix4(),
});
export const newArmFrame = (): ArmFrame => ({ upper: new THREE.Matrix4(), fore: new THREE.Matrix4() });

const e = new THREE.Euler();
const s = new THREE.Vector3();
const base = new THREE.Matrix4();

export function placeRoot(out: THREE.Matrix4, x: number, y: number, z: number, yaw: number, pose: Pose, scale: number): void {
  e.set(0, yaw + pose.rootYaw, 0, "YXZ");
  base.makeRotationFromEuler(e);
  base.scale(s.set(scale, scale, scale));
  base.elements[12] = x + pose.rootX;
  base.elements[13] = y + pose.rootY;
  base.elements[14] = z + pose.rootZ;
  loc(out, base, 0, 0, 0, pose.rootPitch, 0, pose.rootRoll, "XYZ");
}

export function placeBody(f: BodyFrame, pose: Pose, stoop: number, m?: Motion): void {
  const roll = m?.hipRoll ?? 0;
  loc(f.pelvis, f.root, m?.hipX ?? 0, HIP_H - pose.crouch, 0, 0, pose.pelvisYaw, roll, "XYZ");
  loc(f.torso, f.pelvis, 0, TORSO_Y, 0, -(pose.torsoPitch + stoop), pose.torsoYaw, pose.torsoRoll - roll, "XZY");
  loc(f.head, f.torso, 0, NECK_Y, 0, -(pose.headPitch - stoop * 0.8), pose.headYaw, m?.headRoll ?? 0, "YXZ");
}

export function placeArm(
  a: ArmFrame,
  torso: THREE.Matrix4,
  pose: Pose,
  left: boolean,
  bulk: number,
  m?: Pick<Motion, "raiseL" | "raiseR" | "shrug" | "armOut">,
): void {
  const side = left ? -1 : 1;
  const raise = (left ? m?.raiseL : m?.raiseR) ?? 0;
  loc(
    a.upper,
    torso,
    side * (SHOULDER_X * bulk + raise * RAISE_WIDE),
    SHOULDER_Y + (m?.shrug ?? 0) + raise * RAISE_UP,
    0,
    left ? pose.shL : pose.shR,
    side * (left ? pose.twistL : pose.twistR),
    side * ((left ? pose.armOutL : pose.armOutR) + (m?.armOut ?? 0) * (1 - raise) - raiseOut(left ? pose.shL : pose.shR, raise)),
    "ZXY",
  );
  loc(a.fore, a.upper, 0, -UARM, 0, left ? pose.elbowL : pose.elbowR, 0, 0, "XYZ");
}

export function placeFigure(f: BodyFrame, x: number, y: number, z: number, yaw: number, pose: Pose, look: Partial<Look> | null): Motion {
  const m = drawnMotion(pose);
  placeRoot(f.root, x, y, z, yaw, m.pose, look?.scale ?? 1);
  placeBody(f, m.pose, look?.stoop ?? 0, m);
  return m;
}
