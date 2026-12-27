import type { GeoBag } from "../interiors/geo";
import { shapeOf } from "./cast";
import { lumpBlobs } from "./shapes";

export const TIN = "#cdd3d8";

/** How far below its middle a lump of size 1 reaches, as a number below zero. */
export function lumpLow(seed: number): number {
  let low = 0;
  for (const q of lumpBlobs(shapeOf(seed), seed)) low = Math.min(low, q.y - q.r * q.tall);
  return low;
}

/** Around the origin, `size` from the middle to its furthest edge. */
export function drawLump(b: GeoBag, seed: number, size = 1, color = TIN): void {
  for (const q of lumpBlobs(shapeOf(seed), seed)) b.sphere(q.x * size, q.y * size, q.z * size, q.r * size, color, q.r < 0.08 ? 4 : 7, "solid", q.tall);
}
