import { RoundSolids } from "../world/thinSolids";
import type { Pose } from "./flight";

/** Rounds that fill the drawn cabin and tail: metres behind the mast, and radius. */
const BODY: readonly (readonly [number, number])[] = [
  [-1.25, 1],
  [-0.2, 1.15],
  [0.8, 1.1],
  [1.9, 0.6],
  [2.8, 0.4],
  [3.6, 0.35],
  [4.4, 0.3],
  [5.2, 0.3],
  [6, 0.5],
];
const CABIN_M = 1.9;
const TOP_M = 3.6;

const solids = new RoundSolids("helicopters");
/** x, y, z and yaw of the helicopters that stand on the ground. */
const at: number[] = [];
const STRIDE = 4;

export function clearStanding(): void {
  at.length = 0;
}

export function addStanding(p: Pose): void {
  at.push(p.x, p.y, p.z, p.yaw);
}

/** `solid` is false for somebody who sits in one, whom it would push out of the seat. */
export function publishStanding(solid: boolean): void {
  for (let i = 0; solid && i < at.length; i += STRIDE) {
    const s = Math.sin(at[i + 3]),
      c = Math.cos(at[i + 3]);
    for (const [back, r] of BODY) solids.add(at[i] + s * back, at[i + 2] + c * back, r, at[i + 1] + TOP_M);
  }
  solids.publish();
}

/** Whether a helicopter at height y would be in the cabin of one that stands there. */
export function onStanding(x: number, y: number, z: number, radius: number): boolean {
  for (let i = 0; i < at.length; i += STRIDE) if (y < at[i + 1] + TOP_M && Math.hypot(x - at[i], z - at[i + 2]) < radius + CABIN_M) return true;
  return false;
}
