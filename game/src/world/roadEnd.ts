import type { Pt } from "../types";

/** A road that ends in the open narrows its marks away over the first stretch and turns to snow over the last. */
export const END_MARKS_M = 9;
export const END_SNOW_M = 3.5;
/** Read back as `roadGone` in the shaders; stays under a half, which is where the kind of road would round up. */
const END_FROM = 0.4;
const END_FULL = 0.48;

export function endShare(d: number, hw: number): number {
  if (d >= END_MARKS_M) return 0;
  if (d >= END_SNOW_M) return (END_FROM * (END_MARKS_M - d)) / (END_MARKS_M - END_SNOW_M);
  return END_FROM + ((END_FULL - END_FROM) * (END_SNOW_M - d)) / (END_SNOW_M + hw);
}

/** Ruts would meet in a zigzag at a sharp bend, so they fade out before it. */
export const BEND_M = 5;
export const bendShare = (d: number): number => END_FROM * Math.max(0, 1 - d / BEND_M);

/** How far a carriageway has turned to snow where it ends in the open: 0 on the road, 1 at the very end. */
export const ROAD_GONE = `float roadGone = vR.z < 2.5 ? clamp((vR.z - float(int(vR.z + 0.5)) - ${END_FROM}) / ${(END_FULL - END_FROM).toFixed(2)}, 0.0, 1.0) : 0.0;`;

const OWN_CLEAR_M = 10;

/** Whether a road's first point lies on a later part of the same road: a loop, or a road that runs back into itself. */
export function startsInItself(points: readonly Pt[], hw: number): boolean {
  const [x, z] = points[0];
  let along = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1],
      dx = points[i][0] - ax,
      dz = points[i][1] - az;
    const len = Math.hypot(dx, dz);
    if (len > 0 && along + len > OWN_CLEAR_M) {
      const from = Math.max(0, OWN_CLEAR_M - along) / len;
      const t = Math.min(1, Math.max(from, ((x - ax) * dx + (z - az) * dz) / (len * len)));
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < hw) return true;
    }
    along += len;
  }
  return false;
}
