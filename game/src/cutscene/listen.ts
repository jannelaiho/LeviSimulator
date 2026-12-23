import type { Pose } from "../npc/rig";
import { EMOTE_EXT_BIT, EMOTE_MASK, EMOTE_SHIFT, F } from "../net/protocol";

const LISTEN_EMOTE = 15;

export const LISTEN_BITS = (LISTEN_EMOTE << EMOTE_SHIFT) | F.dance;

export const isListening = (flags: number, mode: string): boolean => mode === "walk" && (flags & (EMOTE_EXT_BIT | EMOTE_MASK | F.dance)) === LISTEN_BITS;

export function listenPose(p: Pose, at: number): number {
  p.shL = p.shR = 0.55;
  p.elbowL = p.elbowR = 1.9;
  p.armOutL = p.armOutR = -0.25;
  p.headYaw = 0.12;
  p.headPitch = 0.05 + Math.max(0, Math.sin(at * 1.3 - 1)) ** 4 * 0.2;
  p.torsoRoll = 0.04;
  p.expr = 0;
  return 10;
}
