import { resetPose, type Pose } from "../npc/rig";

export const ANGEL_EMOTE = 33;
export const DOWN_S = 0.9;
export const SWEEP_S = 1.5;
export const SWEEPS = 3;
export const UP_S = 1.2;
export const SWEPT_S = DOWN_S + SWEEP_S * SWEEPS;
export const ANGEL_S = SWEPT_S + UP_S;

export const ARM_LOW = 0.42;
export const ARM_HIGH = 2.5;
export const LEG_WIDE = 0.48;
const LEG_CLOSED = 0.04;
const BACK_M = 0.13;
const RATE = 16;

const smooth = (k: number): number => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

/** How far the arms and legs are spread, 0 to 1, so many seconds after lying down. */
export const spreadAt = (lying: number): number => (lying <= 0 || lying >= SWEEP_S * SWEEPS ? 0 : 0.5 - 0.5 * Math.cos((lying / SWEEP_S) * Math.PI * 2));

/** How much of the shape is pressed into the snow, 0 to 1: the body at once, the wings as the arms first go up. */
export const pressedAt = (at: number): number => (at < DOWN_S ? 0 : Math.min(1, 0.12 + (0.88 * (at - DOWN_S)) / (SWEEP_S / 2)));

export function angelPose(p: Pose, at: number): number {
  resetPose(p);
  const down = smooth(at / DOWN_S);
  const up = smooth((at - SWEPT_S) / UP_S);
  const flat = down * (1 - up);
  const fold = Math.sin(Math.PI * (at < SWEPT_S ? down : 1 - up));
  const spread = spreadAt(at - DOWN_S);
  p.rootPitch = (Math.PI / 2) * flat;
  p.rootY = BACK_M * flat;
  p.hipL = p.hipR = 0.9 * fold;
  p.kneeL = p.kneeR = 1.1 * fold;
  p.torsoPitch = 0.35 * fold;
  p.legOutL = p.legOutR = LEG_CLOSED + (LEG_WIDE - LEG_CLOSED) * spread * flat;
  p.armOutL = p.armOutR = ARM_LOW * flat + (ARM_HIGH - ARM_LOW) * spread + 0.5 * fold;
  p.elbowL = p.elbowR = 0.08 + 0.5 * fold;
  p.headPitch = -0.12 * flat;
  p.aloft = flat > 0.05;
  p.skis = 0;
  p.poles = p.boardCarry = false;
  p.expr = flat > 0.9 ? 2 : fold > 0.3 ? 1 : 0;
  return RATE;
}
