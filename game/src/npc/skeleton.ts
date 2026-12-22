import * as THREE from "three";
import { loc } from "./localMatrix";
import type { Pose } from "./rig";
import type { Look } from "./rigTypes";

export const HIP_H = 0.92;
export const HIP_X = 0.1;
export const THIGH = 0.42;
export const SHIN = 0.42;
export const LEG = THIGH + SHIN;
export const TORSO_Y = 0.05;
export const SHOULDER_X = 0.2;
export const SHOULDER_Y = 0.48;
export const UARM = 0.29;
export const FARM = 0.27;
export const NECK_Y = 0.6;
export const HEAD_TOP = 0.34;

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

export function placeBody(f: BodyFrame, pose: Pose, stoop: number): void {
  loc(f.pelvis, f.root, 0, HIP_H - pose.crouch, 0, 0, pose.pelvisYaw, 0, "XYZ");
  loc(f.torso, f.pelvis, 0, TORSO_Y, 0, -(pose.torsoPitch + stoop), pose.torsoYaw, pose.torsoRoll, "XZY");
  loc(f.head, f.torso, 0, NECK_Y, 0, -(pose.headPitch - stoop * 0.8), pose.headYaw, 0, "YXZ");
}

export function placeArm(a: ArmFrame, torso: THREE.Matrix4, pose: Pose, left: boolean, bulk: number): void {
  const side = left ? -1 : 1;
  loc(
    a.upper,
    torso,
    side * SHOULDER_X * bulk,
    SHOULDER_Y,
    0,
    left ? pose.shL : pose.shR,
    side * (left ? pose.twistL : pose.twistR),
    side * (left ? pose.armOutL : pose.armOutR),
    "ZXY",
  );
  loc(a.fore, a.upper, 0, -UARM, 0, left ? pose.elbowL : pose.elbowR, 0, 0, "XYZ");
}

export function placeFigure(f: BodyFrame, x: number, y: number, z: number, yaw: number, pose: Pose, look: Partial<Look> | null): void {
  placeRoot(f.root, x, y, z, yaw, pose, look?.scale ?? 1);
  placeBody(f, pose, look?.stoop ?? 0);
}
