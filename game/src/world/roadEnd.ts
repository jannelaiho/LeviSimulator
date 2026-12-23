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
