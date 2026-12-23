import { crashPose } from "../npc/anim";
import { boardUnderLeftArm } from "../npc/equipment";
import { HIP_H, type Pose } from "../npc/rig";
import { rideArmIK, rideLegIK } from "../player/ridePose";

export interface RiderOpts {
  kind: 0 | 1;
  speed: number;
  lean: number;
  brake: number;
  flat: boolean;
  back: boolean;
  time: number;
  seed: number;
  spin?: number;
}

export const SEAT_Y = [0.1, 0.2] as const;

/** metres above the snow: the toboggan's grips, the top of the ring, and heels that rest over it */
const GRIP_Y = 0.19;
const TUBE_TOP = 0.4;
const TUBE_HEEL_Y = 0.42;

/** From hands on the ring to both arms in the air. */
function raise(p: Pose, k: number, time: number, seed: number): void {
  const wave = 0.12 * Math.sin(time * 7 + seed);
  p.shL += (2.6 + wave - p.shL) * k;
  p.shR += (2.6 - wave - p.shR) * k;
  p.armOutL += (0.4 - p.armOutL) * k;
  p.armOutR += (0.4 - p.armOutR) * k;
  p.elbowL += (0.2 - p.elbowL) * k;
  p.elbowR += (0.2 - p.elbowR) * k;
  p.twistL -= p.twistL * k;
  p.twistR -= p.twistR * k;
}

export function riderPose(p: Pose, o: RiderOpts): Pose {
  crashPose(p, 2, o.time, 0);
  p.skis = 0;
  p.poles = false;
  const wheee = Math.min(1, Math.max(0, (o.speed - 6) / 6));
  p.expr = o.speed > 7 ? 1 : 2;
  p.rootY += SEAT_Y[o.kind];
  if (o.spin) p.rootYaw = o.spin;
  if (o.kind === 0) {
    p.kneeL = 0.4 + o.brake * 0.8 + Math.max(0, o.lean) * 0.25;
    p.kneeR = 0.4 + o.brake * 0.8 + Math.max(0, -o.lean) * 0.25;
    p.torsoRoll = -o.lean * 0.35;
    p.torsoPitch = -0.25 - wheee * 0.1;
    const grip = GRIP_Y - (SEAT_Y[0] + HIP_H - p.crouch);
    rideArmIK(p, -1, -0.29, grip, 0.2, 1);
    rideArmIK(p, 1, 0.29, grip, 0.2, 1);
    p.fistL = p.fistR = 0.8;
    if (o.lean > 0.3) {
      p.shR = -0.55;
      p.twistR = 0;
      p.fistR = 0.2;
      p.armOutR = 0.75;
      p.elbowR = 0.05;
    } else if (o.lean < -0.3) {
      p.shL = -0.55;
      p.twistL = 0;
      p.fistL = 0.2;
      p.armOutL = 0.75;
      p.elbowL = 0.05;
    }
    if (o.flat) {
      p.torsoPitch = -1.15;
      p.headPitch = 0.55;
      p.shL = p.shR = 0.2;
      p.twistL = p.twistR = 0;
      p.elbowL = p.elbowR = 0.55;
      p.armOutL = p.armOutR = 0.25;
    } else if (wheee > 0.5 && Math.abs(o.lean) < 0.3 && o.brake < 0.2 && !o.back) {
      p.shL = 2.6 + Math.sin(o.time * 8 + o.seed) * 0.2;
      p.elbowL = 0.25;
      p.armOutL = 0.3;
      p.twistL = 0;
      p.fistL = 0;
    }
  } else {
    const hip = SEAT_Y[1] + HIP_H - p.crouch;
    const kick = 0.03 * Math.sin(o.time * 3 + o.seed);
    p.torsoPitch = -0.3;
    p.headPitch = -0.05;
    rideLegIK(p, -1, -0.17, TUBE_HEEL_Y + kick - hip, -0.74);
    rideLegIK(p, 1, 0.17, TUBE_HEEL_Y - kick - hip, -0.74);
    p.footPitch = 0.15;
    const top = TUBE_TOP + 0.03 - hip;
    rideArmIK(p, -1, -0.45, top, -0.02, 1);
    rideArmIK(p, 1, 0.45, top, -0.02, 1);
    const up = wheee * wheee * (3 - 2 * wheee);
    raise(p, up, o.time, o.seed);
    p.fistL = p.fistR = 0.5 * (1 - up);
  }
  if (o.back) {
    p.torsoPitch = 0.12;
    p.shL = p.shR = 1.25;
    p.armOutL = p.armOutR = 0.32;
    p.elbowL = p.elbowR = 1.25;
    p.twistL = p.twistR = 0.4;
    p.fistL = p.fistR = 0.7;
  }
  return p;
}

export function towPose(p: Pose, kind: 0 | 1): void {
  p.fistR = 0.9;
  boardUnderLeftArm(p);
  if (kind === 0) {
    p.shR = -0.35;
    p.armOutR = 0.16;
    p.elbowR = 0.12;
  } else {
    p.shR = 0.1;
    p.armOutR = 0.85;
    p.elbowR = 1.4;
  }
}
