import { clamp, smooth } from "../math.ts";
import { idlePose } from "../npc/anim";
import type { Pose } from "../npc/rig";
import { DIP_S, GRAB_S, HOOK_S, POUR_S } from "./cast";

export const LADLE_EMOTE = 31;
export const TIN_OUT_EMOTE = 32;
const RATE = 11;
const EASE_S = 0.35;

const during = (at: number, from: number, to: number): number => smooth(clamp((at - from) / EASE_S, 0, 1)) * (1 - smooth(clamp((at - to) / EASE_S, 0, 1)));

/** Holds the long ladle out over the fire. */
export function ladlePose(p: Pose, at: number): number {
  p.shR = 0.95 + 0.02 * Math.sin(at * 1.7);
  p.elbowR = 0.6;
  p.armOutR = 0.08;
  p.twistR = 0;
  p.fistR = 1;
  p.torsoPitch = 0.1;
  p.headPitch = 0.3;
  p.headYaw = -0.25;
  p.cup = false;
  return RATE;
}

/** Tips the ladle, takes the lump out of the water and hangs it on the thread; `at` counts from the tipping. */
export function tinOutPose(p: Pose, at: number): number {
  const pour = 1 - smooth(clamp((at - POUR_S) / EASE_S, 0, 1));
  const dip = during(at, DIP_S - EASE_S, GRAB_S);
  const lift = during(at, GRAB_S + 0.1, HOOK_S);
  p.shR = 0.15 + 0.75 * pour + 0.75 * dip + 1.35 * lift;
  p.elbowR = 0.25 + 0.3 * pour - 0.1 * dip + 0.2 * lift;
  p.armOutR = 0.08 - 0.35 * lift;
  p.twistR = 0;
  p.fistR = 1;
  p.torsoPitch = 0.08 + 0.55 * dip;
  p.torsoYaw = 0.45 * lift;
  p.headPitch = 0.3 * pour + 0.25 * dip;
  p.headYaw = 0.3 * lift;
  p.cup = false;
  return RATE;
}

export function castingPose(p: Pose, time: number, melt: number, out: number): number {
  idlePose(p, time, 5, 0);
  return out < 0 ? ladlePose(p, melt) : tinOutPose(p, out);
}
