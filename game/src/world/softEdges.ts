import { blurGrey } from "../canvasFilter";

const SOFT_CELL = 4;

/** The mask's soft edges, 0 to 1. Computed here and not with a canvas filter: browsers blur differently or not at all, and players must see the same trees. */
export function softEdges(mask: Uint8ClampedArray, res: number): (px: number, pz: number) => number {
  const n = res / SOFT_CELL;
  const soft = new Float32Array(n * n);
  for (let z = 0; z < res; z++) for (let x = 0; x < res; x++) soft[Math.floor(z / SOFT_CELL) * n + Math.floor(x / SOFT_CELL)] += mask[(z * res + x) * 4];
  for (let i = 0; i < soft.length; i++) soft[i] /= 255 * SOFT_CELL * SOFT_CELL;
  blurGrey(soft, n, n, 5 / SOFT_CELL);
  const at = (x: number, z: number) => soft[Math.max(0, Math.min(n - 1, z)) * n + Math.max(0, Math.min(n - 1, x))];
  return (px, pz) => {
    const x = px / SOFT_CELL - 0.5,
      z = pz / SOFT_CELL - 0.5;
    const ix = Math.floor(x),
      iz = Math.floor(z);
    const fx = x - ix,
      fz = z - iz;
    return (at(ix, iz) * (1 - fx) + at(ix + 1, iz) * fx) * (1 - fz) + (at(ix, iz + 1) * (1 - fx) + at(ix + 1, iz + 1) * fx) * fz;
  };
}
