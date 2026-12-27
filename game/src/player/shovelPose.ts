import { smooth01 } from "../math.ts";
import * as THREE from "three";
import type { HandPose, Pose } from "../npc/rig";
import { FARM, HIP_H, newArmFrame, newBodyFrame, placeArm, placeBody } from "../npc/skeleton";
import { rideArmIK, rideLegIK } from "./ridePose";

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Second-page emote id. */
export const SHOVEL_EMOTE = 30;
export const STROKE_S = 0.55;

/** metres down the shaft from the upper hand to the lower one */
const APART = 0.33;
/** metres right of the spine for the upper hand, and how far the chest turns so that the other arm reaches the shaft */
const UPPER_X = 0.14;
const OPEN = 0.35;
const RATE = 24;
const BODY = newBodyFrame();
const ARM = newArmFrame();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3();
const SCRATCH = new THREE.Vector3();
const SHAFT = new THREE.Vector3();

/** Turns the shovel in the right hand as near as the wrist allows to `SHAFT`, and leaves there the spot for the lower hand, from the hips. */
function turnShaft(p: Pose, bulk: number, apart: number): void {
  BODY.root.identity();
  placeBody(BODY, p, 0);
  placeArm(ARM, BODY.torso, p, false, bulk);
  ARM.fore.extractBasis(SCRATCH, Y, Z);
  p.poleR = Math.atan2(-SHAFT.dot(Z), -SHAFT.dot(Y));
  SHAFT.copy(Y).multiplyScalar(-Math.cos(p.poleR)).addScaledVector(Z, -Math.sin(p.poleR)).multiplyScalar(apart);
  SHAFT.add(Y.set(0, -FARM - 0.02, 0).applyMatrix4(ARM.fore));
  SHAFT.y -= HIP_H - p.crouch;
}

/** One stroke for `at` from 0 to 1: the blade goes in ahead of the feet, comes up with both hands on the shaft and empties to the left. */
export function shovelPose(p: Pose, at: number, scale: number, bulk: number): number {
  const s = scale > 0.2 ? scale : 1;
  const back = smooth01((at - 0.72) / 0.28);
  const lift = smooth01((at - 0.18) / 0.3) * (1 - back);
  const turn = 0.8 * smooth01((at - 0.36) / 0.28) * (1 - back);
  const push = 0.12 * smooth01(at / 0.18) * (1 - smooth01((at - 0.18) / 0.2));
  const lean = mix(0.72, 1.32, lift);
  p.shovel = true;
  p.crouch = mix(0.16, 0.04, lift) + push * 0.3;
  p.torsoPitch = mix(0.5, 0.16, lift) + push;
  p.torsoYaw = turn - OPEN;
  p.headYaw = OPEN;
  p.torsoRoll = p.pelvisYaw = 0;
  p.headPitch = mix(0.12, 0, lift);
  const hip = HIP_H - p.crouch;
  rideLegIK(p, -1, -0.16, 0.085 - hip, -0.26);
  rideLegIK(p, 1, 0.16, 0.085 - hip, 0.2);
  const y = mix(0.92, 1, lift);
  const z = mix(-0.235, -0.165, lift) - push - 0.15 * Math.max(0, bulk - 1);
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  rideArmIK(p, 1, (UPPER_X * cos + z * sin) / s, y / s - hip, (z * cos - UPPER_X * sin) / s, bulk);
  SHAFT.set(-Math.sin(lean) * sin, -Math.cos(lean), -Math.sin(lean) * cos);
  turnShaft(p, bulk, APART * (2 - bulk));
  rideArmIK(p, -1, SHAFT.x, SHAFT.y, SHAFT.z, bulk);
  p.skis = 0;
  p.poles = p.boardCarry = false;
  (p as HandPose).steady = 1;
  return RATE;
}
