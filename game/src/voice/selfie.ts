/**
 * Geometry of a video call's picture: the other player as their own phone's front camera sees them. Pure, so the
 * unit test can check where the camera sits and where the backdrop trees stand.
 */

export const VIDEO_W = 144;
export const VIDEO_H = 192;

export const SELFIE_REACH_M = 0.62;
export const SELFIE_RISE_M = 0.1;
export const SELFIE_SIDE_M = 0.1;

export const TREE_CELL_M = 6;
export const TREE_REACH = 5;
export const TREE_CLEAR_M = 3.5;
export const TREE_MAX = 48;

export interface SelfieView {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
}

/**
 * Where the camera of a phone held at arm's length sits, for a head at (hx, hy, hz) facing yaw, and the point it
 * looks at. Forward for a yaw is (−sin yaw, −cos yaw) and right is (cos yaw, −sin yaw).
 */
export function selfieView(hx: number, hy: number, hz: number, yaw: number, out: SelfieView): SelfieView {
  const s = Math.sin(yaw),
    c = Math.cos(yaw);
  out.x = hx - s * SELFIE_REACH_M + c * SELFIE_SIDE_M;
  out.y = hy + SELFIE_RISE_M;
  out.z = hz - c * SELFIE_REACH_M - s * SELFIE_SIDE_M;
  out.tx = hx;
  out.ty = hy - 0.06;
  out.tz = hz;
  return out;
}

export function cellHash(ix: number, iz: number, salt: number): number {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(salt | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * The trees around a caller at world (x, z), for the backdrop: a fixed, sparse scatter thinned by the forest
 * density there, so a caller on an open piste or in the village has few or none and one in the forest has many,
 * and they pass by as the caller moves. Writes x, z offsets from the caller and a size 0..1 into `out` (three
 * numbers per tree) and returns the count.
 */
export function scatterTrees(x: number, z: number, densityAt: (x: number, z: number) => number, out: Float32Array): number {
  const cx = Math.floor(x / TREE_CELL_M),
    cz = Math.floor(z / TREE_CELL_M);
  const max = Math.min(TREE_MAX, Math.floor(out.length / 3));
  let n = 0;
  for (let ring = 0; ring <= TREE_REACH && n < max; ring++)
    for (let iz = cz - ring; iz <= cz + ring && n < max; iz++)
      for (let ix = cx - ring; ix <= cx + ring && n < max; ix += iz === cz - ring || iz === cz + ring ? 1 : 2 * ring || 1) {
        const tx = (ix + 0.15 + 0.7 * cellHash(ix, iz, 1)) * TREE_CELL_M,
          tz = (iz + 0.15 + 0.7 * cellHash(ix, iz, 2)) * TREE_CELL_M;
        const dx = tx - x,
          dz = tz - z;
        if (dx * dx + dz * dz < TREE_CLEAR_M * TREE_CLEAR_M) continue;
        if (cellHash(ix, iz, 3) > densityAt(tx, tz) * 0.8) continue;
        out[n * 3] = dx;
        out[n * 3 + 1] = dz;
        out[n * 3 + 2] = cellHash(ix, iz, 4);
        n++;
      }
  return n;
}
