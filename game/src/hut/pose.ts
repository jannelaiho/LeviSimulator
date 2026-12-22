import type { Pose } from "../npc/rig";

export const CHOP_EMOTE = 18;
export const CHOP_S = 1.05;
export const HIT_AT = 0.56;

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** 0 with the axe down on the block, 1 with it over the head, `at` seconds into a swing. */
export function lifted(at: number): number {
  const k = (((at % CHOP_S) + CHOP_S) % CHOP_S) / CHOP_S;
  if (k < 0.4) return smooth(k / 0.4);
  if (k < HIT_AT) return 1 - ((k - 0.4) / (HIT_AT - 0.4)) ** 2;
  return 0;
}

export const armAngle = (lift: number): number => 0.75 + lift * 1.95;

export function chopPose(p: Pose, at: number): number {
  const up = lifted(at);
  p.torsoPitch = 0.42 - up * 0.5;
  p.headPitch = 0.3 - up * 0.15;
  p.crouch = 0.12 * (1 - up);
  p.kneeL = p.kneeR = 0.4 * (1 - up);
  p.shL = p.shR = armAngle(up);
  p.elbowL = p.elbowR = 0.25 + up * 0.55;
  p.armOutL = p.armOutR = -0.12;
  return 24;
}
