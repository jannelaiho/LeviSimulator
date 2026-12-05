/** (sled) Rider poses: sitting in a toboggan (lean, a hand dragging, heels dug in, lying flat), in a snow tube, the
 *  passenger behind hugging the driver, and the arm towing a sled on foot. Shared by the local avatar, other players
 *  and the NPC sledders. */
import { crashPose } from "../npc/anim";
import type { Pose } from "../npc/rig";

export interface RiderOpts {
  kind: 0 | 1;
  speed: number;
  lean: number;
  brake: number;
  flat: boolean;
  /** sitting behind someone on the same toboggan */
  back: boolean;
  time: number;
  seed: number;
  /** tube spin relative to the body heading (rad; the body frame turns with the tube) */
  spin?: number;
}

/** Seat height above the ground (m) per sled kind. */
export const SEAT_Y = [0.1, 0.2] as const;

export function riderPose(p: Pose, o: RiderOpts): Pose {
  crashPose(p, 2, o.time, 0); // sitting on the snow, legs forward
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
    // hands on the side grips
    p.shL = p.shR = -0.3;
    p.armOutL = p.armOutR = 0.38;
    p.elbowL = p.elbowR = 0.55;
    // the hand dragging in the snow on the side you lean to
    if (o.lean > 0.3) {
      p.shR = -0.55;
      p.armOutR = 0.75;
      p.elbowR = 0.05;
    } else if (o.lean < -0.3) {
      p.shL = -0.55;
      p.armOutL = 0.75;
      p.elbowL = 0.05;
    }
    if (o.flat) {
      p.torsoPitch = -1.15;
      p.headPitch = 0.55;
      p.shL = p.shR = 0.2;
      p.armOutL = p.armOutR = 0.25;
    } else if (wheee > 0.5 && Math.abs(o.lean) < 0.3 && o.brake < 0.2 && !o.back) {
      // one arm up: wheee
      p.shL = 2.6 + Math.sin(o.time * 8 + o.seed) * 0.2;
      p.elbowL = 0.25;
      p.armOutL = 0.3;
    }
  } else {
    // tube: sunk in the ring, legs over the front, leaning back on the rim
    p.hipL = p.hipR = 1.15;
    p.kneeL = p.kneeR = 1.05 + Math.sin(o.time * 3 + o.seed) * 0.08;
    p.torsoPitch = -0.45;
    p.headPitch = -0.1;
    p.shL = p.shR = -0.15 + 2.7 * wheee;
    p.armOutL = p.armOutR = 0.7 - 0.3 * wheee;
    p.elbowL = p.elbowR = 0.4 - 0.25 * wheee;
    p.footPitch = 0.3;
  }
  if (o.back) {
    // the passenger hangs on to the driver
    p.torsoPitch = 0.12;
    p.shL = p.shR = 1.25;
    p.armOutL = p.armOutR = 0.32;
    p.elbowL = p.elbowR = 1.25;
    p.twistL = p.twistR = 0.4;
  }
  return p;
}

/** On foot, towing a sled by its rope (right hand back), or a tube under the arm. Overlay on the walk pose. */
export function towPose(p: Pose, kind: 0 | 1): void {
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
