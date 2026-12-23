import { angleDiff, clamp } from "../../math.ts";
import type { BeastPose } from "./pose";

const FULL_TURN = 1.4;
const SNAP = 12;
const EASE = 5;

export interface Bend {
  yaw: number;
  /** -1..1, left positive. */
  bend?: number;
  faced?: number;
}

export function followBend(b: Bend, dt: number): number {
  const turned = angleDiff(b.faced ?? b.yaw, b.yaw);
  b.faced = b.yaw;
  if (dt <= 0) return b.bend ?? 0;
  const rate = turned / dt;
  const want = Math.abs(rate) > SNAP ? 0 : clamp(rate / FULL_TURN, -1, 1);
  b.bend = (b.bend ?? 0) + (want - (b.bend ?? 0)) * Math.min(1, dt * EASE);
  return b.bend;
}

export function bendInto(p: BeastPose, bend: number): BeastPose {
  p.neckYaw += bend * 0.42;
  p.headYaw += bend * 0.16;
  p.chestYaw += bend * 0.14;
  p.tailYaw -= bend * 0.2;
  return p;
}
