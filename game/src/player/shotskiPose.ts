import { idlePose } from "../npc/anim";
import { HIP_H, type Pose } from "../npc/rig";
import { rideArmIK } from "./ridePose";
import { GO_T, SKI_AFTER, SKI_BEAT, SKI_READY, SKI_TIP_END } from "../sim/shotski";
import { smoothstep } from "../math.ts";

export interface SkiPoseState {
  phase: "gather" | "count" | "after";
  t: number;
  out: number;
  off: number;
  seed: number;
  /** seconds after the call that the head goes back; without it the drinker's own mark */
  nod?: number;
}

function skiTip(phase: SkiPoseState["phase"], t: number): number {
  if (phase !== "count") return 0;
  return smoothstep(GO_T - 0.25, GO_T + 0.12, t) * (1 - smoothstep(SKI_TIP_END - 0.55, SKI_TIP_END, t));
}

/** When a drinker's head goes back, in seconds after the call. */
export const headBack = (out: number, off: number): number => (out === 1 ? 0 : off);

const SKI_LIFT = 0.38;
const SKI_TILT = 1.05;

export interface SkiPlace {
  up: number;
  ahead: number;
  /** radians the glasses are tipped towards the drinkers */
  tilt: number;
}
export const newSkiPlace = (): SkiPlace => ({ up: 0, ahead: 0, tilt: 0 });

/** Where the ski is for everybody who holds it, in metres from the feet of the row. */
export function skiAt(phase: SkiPoseState["phase"], t: number, out: SkiPlace): SkiPlace {
  const tip = skiTip(phase, t);
  const lower = phase === "after" ? smoothstep(0.9, 1.8, t) : 0;
  out.up = 1.2 + SKI_LIFT * tip - 0.18 * lower;
  out.ahead = 0.32 - 0.14 * tip;
  out.tilt = SKI_TILT * tip;
  return out;
}

const PLACE = newSkiPlace();
/** metres from the middle of the ski to a hand under it */
const GRIP_OUT = 0.15;
const GRIP_UNDER = 0.045;
const GRIP_FIST = 0.75;
/** elbows down: the row stands shoulder to shoulder */
const ELBOWS = -1;
/** the size whose mouth the lifted ski comes to, and how far the taller bend their knees, for each part of extra size */
const FITS = 0.97;
const KNEES = 1.6;
/** a shorter adult cannot reach the glass */
export const SKI_SHORTEST = 0.95;

/** Both hands under the ski, let go by `grip` below 1. */
function holdSki(p: Pose, s: SkiPoseState, grip: number, scale: number, bulk: number): void {
  const { up, ahead, tilt } = skiAt(s.phase, s.t, PLACE);
  const { shL, shR, elbowL, elbowR, armOutL, armOutR, twistL, twistR } = p;
  p.crouch += (Math.max(0, scale - FITS) * KNEES * tilt) / SKI_TILT;
  const y = (up - GRIP_UNDER * Math.cos(tilt)) / scale - (HIP_H - p.crouch);
  const z = -(ahead + GRIP_UNDER * Math.sin(tilt)) / scale;
  for (const side of [-1, 1]) rideArmIK(p, side, (side * GRIP_OUT) / scale, y, z, bulk, (ELBOWS * tilt) / SKI_TILT);
  p.shL = shL + (p.shL - shL) * grip;
  p.shR = shR + (p.shR - shR) * grip;
  p.elbowL = elbowL + (p.elbowL - elbowL) * grip;
  p.elbowR = elbowR + (p.elbowR - elbowR) * grip;
  p.armOutL = armOutL + (p.armOutL - armOutL) * grip;
  p.armOutR = armOutR + (p.armOutR - armOutR) * grip;
  p.twistL = twistL + (p.twistL - twistL) * grip;
  p.twistR = twistR + (p.twistR - twistR) * grip;
  p.fistL = p.fistR = GRIP_FIST * grip;
}

export function shotSkiPose(p: Pose, s: SkiPoseState, time: number, scale: number, bulk: number): Pose {
  idlePose(p, time, 5, s.seed);
  const grip = s.phase === "after" ? 1 - smoothstep(1.35, SKI_AFTER, s.t) : 1;
  p.cup = false;
  p.headPitch = 0.18 * grip;
  p.headYaw *= 0.3;
  if (s.phase === "count") {
    const at = GO_T + (s.nod ?? headBack(s.out, s.off));
    const head = smoothstep(at - 0.15, at + 0.15, s.t) * (1 - smoothstep(at + 0.75, at + 1.1, s.t));
    p.headPitch = p.headPitch * (1 - head) - 0.5 * head;
    p.crouch = Math.max(p.crouch, 0.02);
    if (s.t > SKI_READY && s.t < GO_T - 0.2) p.crouch += 0.015 * Math.max(0, Math.sin(((s.t - SKI_READY) * Math.PI * 2) / SKI_BEAT));
  } else if (s.phase === "after") {
    const k = 1 - smoothstep(SKI_AFTER - 0.8, SKI_AFTER, s.t);
    if (s.out === 1) {
      p.expr = 2;
      p.headPitch = -0.1 * k;
    } else if (s.out === 2) {
      p.expr = 1;
      p.torsoYaw = 0.25 * Math.sin(s.seed * 7) * k;
    } else if (s.out === 3) {
      p.expr = 1;
      p.headPitch = 0.35 * k;
      p.torsoPitch = 0.12 * k;
    }
  }
  holdSki(p, s, grip, scale, bulk);
  return p;
}

/** How fast a drawn body follows the pose, per second: the hands may not trail the ski as it swings. */
export const skiRate = (s: SkiPoseState): number => (s.phase === "count" ? 40 : 14);

export const remoteSki = new Map<number, SkiPoseState>();

export function remoteSkiPose(id: number, p: Pose, time: number, scale: number, bulk: number): number | null {
  const s = remoteSki.get(id);
  if (!s) return null;
  const skis = p.skis;
  shotSkiPose(p, s, time, scale, bulk);
  p.skis = skis === 1 ? 1 : 0;
  return skiRate(s);
}
