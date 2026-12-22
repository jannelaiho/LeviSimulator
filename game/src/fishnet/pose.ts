import type { Pose } from "../npc/rig";

export const NET_EMOTE = 17;
export const PULL_RATE = 4.8;

export function netPose(p: Pose, at: number, rate = PULL_RATE): number {
  const swing = Math.sin(at * rate);
  p.torsoPitch = 0.62;
  p.headPitch = 0.35;
  p.crouch = 0.16;
  p.kneeL = p.kneeR = 0.45;
  p.shL = 0.95 + swing * 0.38;
  p.shR = 0.95 - swing * 0.38;
  p.elbowL = 0.75 - swing * 0.45;
  p.elbowR = 0.75 + swing * 0.45;
  p.armOutL = p.armOutR = 0.06;
  return 14;
}
