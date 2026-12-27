import { idlePose, seatedPose } from "../npc/anim";
import { BRACE } from "../npc/loads";
import { HIP_H, type Pose } from "../npc/rig";
import { rideArmIK, rideLegIK } from "../player/ridePose";
import { clamp, smooth } from "../math.ts";

/** Second-page emote ids: turning an ice drill; aiming at mölkky pins with the stick in hand. */
export const DRILL_EMOTE = 27;
export const MOLKKY_EMOTE = 28;

export const DRILL_S = 2.6;
export const DRILL_DEEP = 0.38;
/** radians a second: a little over one turn, about what an arm can keep up */
export const DRILL_TURN = 8;
/** metres from the feet to the hole while drilling */
export const DRILL_STAND = 0.61;
/** metres above the ice: the pad the left hand leans on */
export const DRILL_PAD = 1.2;

/** `deep` is how far the drill has gone into the ice in metres, `turn` the crank's angle seen from the body: 0 towards it. */
export function drillPose(p: Pose, time: number, deep: number, turn: number, scale: number, bulk: number): number {
  const s = scale > 0.2 ? scale : 1;
  const k = clamp(deep / DRILL_DEEP, 0, 1);
  idlePose(p, time, 5, 0);
  // the pad stands at eye height for a small body, which straightens up and turns a little to look over the arm
  const small = clamp((1 - s) * 10, 0, 1);
  const large = clamp((s - 1) * 10, 0, 1);
  p.crouch = 0.2 - 0.15 * small + 0.2 * k;
  p.torsoPitch = 0.5 - 0.13 * small - 0.18 * large + 0.23 * k;
  p.torsoYaw = 0.18 * small + 0.07 * Math.sin(turn);
  p.torsoRoll = 0.03 * Math.cos(turn);
  p.headPitch = 0.25 - 0.1 * k;
  p.headYaw = 0;
  const hip = HIP_H - p.crouch;
  rideLegIK(p, -1, -0.24, 0.085 - hip, -0.08);
  rideLegIK(p, 1, 0.25, 0.085 - hip, 0.2);
  rideArmIK(p, -1, 0, (DRILL_PAD - deep) / s - hip, -DRILL_STAND / s, bulk, 0.55 - 0.72 * small);
  rideArmIK(
    p,
    1,
    (BRACE.r * Math.sin(turn)) / s,
    (DRILL_PAD - BRACE.grip - deep) / s - hip,
    (BRACE.r * Math.cos(turn) - DRILL_STAND) / s,
    bulk,
    0.75 * (small + large * (1 - k)) - 0.45,
  );
  p.fistL = 0.6;
  p.fistR = 0.9;
  p.skis = 0;
  p.poles = p.boardCarry = false;
  return 40;
}

/** metres in front of, beside and above the feet: where the rod's handle is on somebody sitting on a bucket */
export const ROD_AT = { ahead: 0.38, right: 0.1, up: 0.66 } as const;
export type FishingArm = "rest" | "reel" | "cheer";

export function fishPose(p: Pose, time: number, seed: number, lift: number, left: FishingArm, scale: number, bulk: number): number {
  const s = scale > 0.2 ? scale : 1;
  seatedPose(p, time, seed, false);
  p.crouch = 0.4;
  p.torsoPitch = 0.28 - 0.1 * lift;
  p.headPitch = left === "cheer" ? 0 : 0.42;
  p.headYaw = 0;
  const hip = HIP_H - p.crouch;
  const up = (ROD_AT.up + 0.06 * lift) / s - hip;
  rideArmIK(p, 1, ROD_AT.right / s, up, (0.04 - ROD_AT.ahead) / s, bulk);
  p.fistR = 0.9;
  if (left === "reel") {
    const a = time * 14;
    rideArmIK(p, -1, (ROD_AT.right - 0.05) / s, up - 0.03 + 0.035 * Math.sin(a), (0.02 - ROD_AT.ahead + 0.035 * Math.cos(a)) / s, bulk);
    p.fistL = 0.8;
  } else if (left === "cheer") {
    p.shL = 2.5 + 0.12 * Math.sin(time * 9);
    p.elbowL = 0.35;
    p.armOutL = 0.25;
    p.fistL = 1;
    p.expr = 2;
  } else {
    rideArmIK(p, -1, -0.12, 0.1, -0.33, bulk);
    p.fistL = 0.2;
  }
  p.skis = 0;
  p.poles = p.boardCarry = false;
  return 16;
}

function stance(p: Pose, time: number, seed: number): void {
  idlePose(p, time, seed, 0.5);
  p.crouch = 0.16;
  p.torsoPitch = 0.34;
  const hip = HIP_H - p.crouch;
  rideLegIK(p, -1, -0.12, 0.085 - hip, -0.26);
  rideLegIK(p, 1, 0.14, 0.1 - hip, 0.3);
  p.footR = -0.3;
  p.shL = 0.52;
  p.elbowL = 0.58;
  p.armOutL = 0.2;
}

/** The arm goes further back the harder the throw will be. */
export function molkkyAimPose(p: Pose, time: number, seed: number, power: number): number {
  stance(p, time, seed);
  p.headPitch = -0.15;
  p.headYaw = 0;
  p.shR = -0.3 - 0.7 * power + 0.05 * Math.sin(time * 2);
  p.elbowR = 0.12;
  p.armOutR = 0.1;
  p.fistR = 0.9;
  return 14;
}

export const MOLKKY_SWING_S = 0.75;
const SWING_UP_S = 0.16;

/** `at` seconds after the stick left the hand. */
export function molkkyThrowPose(p: Pose, time: number, seed: number, at: number): number {
  stance(p, time, seed);
  const up = smooth(clamp(at / SWING_UP_S, 0, 1));
  const down = smooth(clamp((at - 0.3) / (MOLKKY_SWING_S - 0.3), 0, 1));
  p.shR = -0.6 + 2.2 * up - 1.4 * down;
  p.elbowR = 0.12 + 0.2 * up;
  p.armOutR = 0.08;
  p.fistR = 0.9 * (1 - up);
  p.torsoPitch = 0.34 - 0.18 * up;
  p.torsoYaw = 0.18 * up * (1 - down);
  p.headPitch = -0.12;
  p.headYaw = 0;
  return 32;
}
