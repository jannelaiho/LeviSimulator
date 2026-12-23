import { idlePose, seatedPose, stridePhase, walkPose } from "../../../../game/src/npc/anim";
import { HIP_H, type Pose } from "../../../../game/src/npc/rig";
import { rideArmIK } from "../../../../game/src/player/ridePose";
import { SLED } from "./dims";

export const TOUR_MUSH_EMOTE = 13;
export const TOUR_SEAT_EMOTE = 14;

export interface MushOpts {
  lean: number;
  brake: number;
  kick: number;
  running: boolean;
  speed: number;
  dist: number;
  time: number;
}

const GRIP_X = 0.19;

/** Both hands on the handlebar, `ahead` of the feet and `up` from them, however the body leans. */
function holdBar(t: Pose, ahead: number, up: number): void {
  const cp = Math.cos(t.rootPitch);
  const sp = Math.sin(t.rootPitch);
  const cr = Math.cos(t.rootRoll);
  const sr = Math.sin(t.rootRoll);
  const y = up * cp - ahead * sp;
  const z = -ahead * cp - up * sp;
  const hip = HIP_H - t.crouch;
  rideArmIK(t, -1, -GRIP_X * cr + y * sr, y * cr + GRIP_X * sr - hip, z, 1);
  rideArmIK(t, 1, GRIP_X * cr + y * sr, y * cr - GRIP_X * sr - hip, z, 1);
  t.fistL = t.fistR = 0.9;
}

export function mushPose(t: Pose, o: MushOpts): number {
  if (o.running) {
    walkPose(t, stridePhase(o.dist, Math.max(2.6, o.speed)), Math.max(2.6, o.speed));
    t.torsoPitch = 0.42;
    t.headPitch = -0.25;
    holdBar(t, SLED.runZ - SLED.barZ, SLED.barY);
    t.skis = 0;
    t.poles = false;
    return 16;
  }
  idlePose(t, o.time, 5, 0);
  t.aloft = true;
  const sp = Math.min(1, o.speed / 8);
  t.crouch = 0.06 + 0.05 * sp + 0.07 * o.brake;
  t.hipL = t.hipR = 0.3 + 0.1 * sp;
  t.kneeL = t.kneeR = 0.42 + 0.14 * sp;
  t.legOutL = t.legOutR = 0.17;
  t.footPitch = 0;
  t.footL = t.footR = 0;
  t.torsoPitch = 0.24 + 0.1 * sp - 0.2 * o.brake;
  t.rootPitch = 0.14 * o.brake;
  t.rootRoll = -o.lean * 0.2;
  t.torsoRoll = -o.lean * 0.16;
  t.headPitch = -0.15;
  t.headYaw = -o.lean * 0.15;
  if (o.brake > 0.05) {
    t.legOutR = 0.17 - 0.2 * o.brake;
    t.hipR += 0.12 * o.brake;
    t.kneeR += 0.3 * o.brake;
  }
  if (o.kick >= 0) {
    const k = Math.sin(Math.PI * Math.min(1, o.kick));
    t.legOutR = 0.05;
    t.hipR = 0.3 - 1.0 * k;
    t.kneeR = 0.35 + 0.45 * Math.sin(Math.PI * Math.min(1, o.kick * 1.4));
    t.torsoPitch += 0.08 * k;
  }
  holdBar(t, SLED.footZ - SLED.barZ, SLED.barY - SLED.footY);
  t.skis = 0;
  t.poles = false;
  return 12;
}

export function benchPose(t: Pose, time: number, seed: number, hipY: number, lookAround = 0.5): number {
  seatedPose(t, time, seed, false);
  t.crouch = HIP_H - hipY;
  t.kneeL = 1.0 + Math.sin(time * 0.5 + seed) * 0.04;
  t.kneeR = 1.02 + Math.sin(time * 0.5 + seed + 1.3) * 0.04;
  t.footPitch = 0.25;
  t.torsoPitch = -0.1;
  rideArmIK(t, -1, -0.06, 0.13, -0.27, 1);
  rideArmIK(t, 1, 0.05, 0.16, -0.25, 1);
  t.fistL = t.fistR = 0.35;
  t.headYaw = Math.sin(time * 0.23 + seed * 4) * lookAround;
  t.headPitch = 0.02;
  t.skis = 0;
  t.poles = false;
  return 10;
}

export function reinsPose(t: Pose, time: number, seed: number, hipY: number): number {
  benchPose(t, time, seed, hipY, 0.25);
  t.torsoPitch = 0.12;
  t.shL = t.shR = 0.75;
  t.elbowL = t.elbowR = 0.75;
  t.twistL = t.twistR = 0;
  t.armOutL = t.armOutR = 0.12;
  return 10;
}

export function tourEmotePose(t: Pose, id: number, at: number): number {
  if (id === TOUR_MUSH_EMOTE) {
    const r = mushPose(t, { lean: 0, brake: 0, kick: -1, running: false, speed: 5, dist: 0, time: at });
    t.rootY = 0.22;
    return r;
  }
  const r = benchPose(t, at, 1.7, 0.7);
  t.rootY = 0.18;
  return r;
}
