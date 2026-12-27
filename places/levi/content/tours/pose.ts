import { idlePose, seatedPose, stridePhase, walkPose } from "../../../../game/src/npc/anim";
import { type HandPose, HIP_H, type Look, type Pose } from "../../../../game/src/npc/rig";
import { rideArmIK } from "../../../../game/src/player/ridePose";
import { benchLegs, HIP_ON_SEAT } from "../../../../game/src/player/sit";
import { type RideSeat, SLED, SLEIGH_GUEST } from "./dims";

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

/** Whose body it is: the bar and the bench keep their height, whatever theirs. */
type Build = Readonly<Pick<Look, "scale" | "bulk">>;

const GRIP_X = 0.19;

/** Both hands on the handlebar, `ahead` metres of the feet and `up` from them, however the body leans. */
function holdBar(t: Pose, ahead: number, up: number, { scale, bulk }: Build): void {
  const x = GRIP_X / scale;
  const cp = Math.cos(t.rootPitch);
  const sp = Math.sin(t.rootPitch);
  const cr = Math.cos(t.rootRoll);
  const sr = Math.sin(t.rootRoll);
  const y = (up * cp - ahead * sp) / scale;
  const z = -(ahead * cp + up * sp) / scale;
  const hip = HIP_H - t.crouch;
  rideArmIK(t, -1, -x * cr + y * sr, y * cr + x * sr - hip, z, bulk);
  rideArmIK(t, 1, x * cr + y * sr, y * cr - x * sr - hip, z, bulk);
  t.fistL = t.fistR = 0.9;
  (t as HandPose).steady = 1;
}

export function mushPose(t: Pose, o: MushOpts, build: Build): number {
  if (o.running) {
    walkPose(t, stridePhase(o.dist, Math.max(2.6, o.speed)), Math.max(2.6, o.speed));
    t.torsoPitch = 0.42;
    t.headPitch = -0.25;
    holdBar(t, SLED.runZ - SLED.barZ, SLED.barY, build);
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
  t.torsoPitch = 0.24 + 0.1 * sp - 0.12 * o.brake;
  t.rootPitch = 0.1 * o.brake;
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
  holdBar(t, SLED.footZ - SLED.barZ, SLED.barY - SLED.footY, build);
  t.skis = 0;
  t.poles = false;
  return 12;
}

/** The hips on the seat and the boots on the floor in front of it. */
export function sitInRide(t: Pose, { hipY, floorY, room }: RideSeat, { scale }: Build, time: number, seed: number): void {
  benchLegs(t, hipY - HIP_ON_SEAT - floorY, scale, 0.5 + 0.5 * Math.sin(time * 0.5 + seed), 0.5 + 0.5 * Math.sin(time * 0.5 + seed + 1.3), room);
  t.crouch = HIP_H - hipY / scale;
}

export function benchPose(t: Pose, time: number, seed: number, seat: RideSeat, build: Build, lookAround = 0.5): number {
  seatedPose(t, time, seed, false);
  sitInRide(t, seat, build, time, seed);
  t.torsoPitch = -0.1;
  rideArmIK(t, -1, -0.06, 0.13, -0.27, build.bulk);
  rideArmIK(t, 1, 0.05, 0.16, -0.25, build.bulk);
  t.fistL = t.fistR = 0.35;
  t.headYaw = Math.sin(time * 0.23 + seed * 4) * lookAround;
  t.headPitch = 0.02;
  t.skis = 0;
  t.poles = false;
  return 10;
}

export function reinsPose(t: Pose, time: number, seed: number, seat: RideSeat, build: Build): number {
  benchPose(t, time, seed, seat, build, 0.25);
  t.torsoPitch = 0.12;
  t.shL = t.shR = 0.75;
  t.elbowL = t.elbowR = 0.75;
  t.twistL = t.twistR = 0;
  t.armOutL = t.armOutR = 0.12;
  return 10;
}

export function tourEmotePose(t: Pose, id: number, at: number, build: Build): number {
  if (id === TOUR_MUSH_EMOTE) {
    const r = mushPose(t, { lean: 0, brake: 0, kick: -1, running: false, speed: 5, dist: 0, time: at }, build);
    t.rootY = SLED.footY;
    return r;
  }
  return benchPose(t, at, 1.7, SLEIGH_GUEST, build);
}
