/**
 * (tours) Rider poses shared by the local avatar, the NPC guides and remote players (wire emotes, see
 * src/player/emotes.ts): standing on the runners of a dog sled, sitting in a sleigh / cargo sled.
 * Every function overwrites the whole pose and returns the smoothing rate.
 */
import { idlePose, seatedPose, stridePhase, walkPose } from "../npc/anim";
import { HIP_H, type Pose } from "../npc/rig";

/** wire-only emote ids (src/net/protocol.ts EMOTE_MAX): driving a dog sled / riding as a passenger on a tour */
export const TOUR_MUSH_EMOTE = 13;
export const TOUR_SEAT_EMOTE = 14;

export interface MushOpts {
  /** -1..1, + = leaning right */
  lean: number;
  /** 0..1 standing on the brake */
  brake: number;
  /** kick stroke phase 0..1, -1 = both feet on the runners */
  kick: number;
  /** running behind the sled, holding the handlebar */
  running: boolean;
  speed: number;
  /** metres travelled (drives the running stride) */
  dist: number;
  time: number;
}

/** Musher: feet apart on the runner tails, hands on the drive bow, weight thrown into the bends. */
export function mushPose(t: Pose, o: MushOpts): number {
  if (o.running) {
    walkPose(t, stridePhase(o.dist, Math.max(2.6, o.speed)), Math.max(2.6, o.speed));
    t.torsoPitch = 0.38;
    t.shL = t.shR = 1.05;
    t.elbowL = t.elbowR = 0.3;
    t.armOutL = t.armOutR = 0.08;
    t.headPitch = -0.25;
    t.skis = 0;
    t.poles = false;
    return 16;
  }
  idlePose(t, o.time, 5, 0);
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
  t.shL = t.shR = 0.92 + 0.25 * o.brake;
  t.elbowL = t.elbowR = 0.62 - 0.3 * o.brake;
  t.armOutL = t.armOutR = 0.1;
  if (o.brake > 0.05) {
    // one boot on the brake bar between the runners
    t.legOutR = 0.17 - 0.2 * o.brake;
    t.hipR += 0.12 * o.brake;
    t.kneeR += 0.3 * o.brake;
  }
  if (o.kick >= 0) {
    // one leg swings back along the snow and comes forward again
    const k = Math.sin(Math.PI * Math.min(1, o.kick));
    t.legOutR = 0.05;
    t.hipR = 0.3 - 1.0 * k;
    t.kneeR = 0.35 + 0.45 * Math.sin(Math.PI * Math.min(1, o.kick * 1.4));
    t.torsoPitch += 0.08 * k;
  }
  t.skis = 0;
  t.poles = false;
  return 12;
}

/**
 * Passenger on a bench. hipY = height of the hip joint above the character root (the vehicle's ground point).
 * cold = huddled under the hide (hands in the lap) vs. upright.
 */
export function benchPose(t: Pose, time: number, seed: number, hipY: number, lookAround = 0.5): number {
  seatedPose(t, time, seed, false);
  t.crouch = HIP_H - hipY;
  t.kneeL = 1.0 + Math.sin(time * 0.5 + seed) * 0.04;
  t.kneeR = 1.02 + Math.sin(time * 0.5 + seed + 1.3) * 0.04;
  t.footPitch = 0.25;
  t.torsoPitch = -0.1;
  t.shL = t.shR = 0.45;
  t.elbowL = t.elbowR = 1.15;
  t.twistL = t.twistR = 0.5;
  t.headYaw = Math.sin(time * 0.23 + seed * 4) * lookAround;
  t.headPitch = 0.02;
  t.skis = 0;
  t.poles = false;
  return 10;
}

/** Sleigh driver: on the front board, reins in both hands. */
export function reinsPose(t: Pose, time: number, seed: number, hipY: number): number {
  benchPose(t, time, seed, hipY, 0.25);
  t.torsoPitch = 0.12;
  t.shL = t.shR = 0.75;
  t.elbowL = t.elbowR = 0.75;
  t.twistL = t.twistR = 0;
  t.armOutL = t.armOutR = 0.12;
  return 10;
}

/** Remote players (applyEmote): the same poses with neutral inputs; lifted a little, because remote walkers are drawn sunk into deep snow. */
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
