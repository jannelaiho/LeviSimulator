// The terrain sun-shade map (see terrainShade.worker.ts), kept free of three.js and the DOM so a unit test runs it.

export interface ShadeJob {
  id: number;
  /** texels per side of the square map, which covers the whole heightfield */
  res: number;
  /** unit direction from the ground towards the light */
  dx: number;
  dy: number;
  dz: number;
  /** half width of the soft edge, in radians of elevation */
  pen: number;
}

const FIRST_STEP = 6;
const GROWTH = 1.06;
const MAX_STEP_CELLS = 4;
// a point stands this far above the ground, so a slope does not shade itself
const LIFT = 2;

/** Bilinear height on an n x n grid that spans size metres, centred on the origin. */
export function gridHeight(h: Float32Array, n: number, cell: number, half: number, x: number, z: number): number {
  let gx = (x + half) / cell;
  let gz = (z + half) / cell;
  gx = gx < 0 ? 0 : gx > n - 1 ? n - 1 : gx;
  gz = gz < 0 ? 0 : gz > n - 1 ? n - 1 : gz;
  let ix = Math.floor(gx),
    iz = Math.floor(gz);
  if (ix > n - 2) ix = n - 2;
  if (iz > n - 2) iz = n - 2;
  const fx = gx - ix,
    fz = gz - iz;
  const i = iz * n + ix;
  const a = h[i] + (h[i + 1] - h[i]) * fx;
  const b = h[i + n] + (h[i + n + 1] - h[i + n]) * fx;
  return a + (b - a) * fz;
}

/**
 * 255 where the light is fully seen, 0 where the terrain hides it. Row r is z = -half + (r + 0.5) * texel, column c
 * is x likewise, so the map is sampled with u = (x + half) / size, v = (z + half) / size.
 */
export function shadeMap(h: Float32Array, n: number, size: number, job: ShadeJob): Uint8Array {
  const { res, pen } = job;
  const out = new Uint8Array(res * res);
  const flat = Math.hypot(job.dx, job.dz);
  if (job.dy <= 0 || flat < 1e-4) return out.fill(job.dy > 0 ? 255 : 0);
  const ux = job.dx / flat,
    uz = job.dz / flat;
  const slope = job.dy / flat; // rise of the ray per metre along the ground
  const half = size / 2,
    cell = size / (n - 1),
    texel = size / res;
  let top = -Infinity;
  for (let i = 0; i < h.length; i++) if (h[i] > top) top = h[i];
  for (let r = 0; r < res; r++) {
    const z0 = -half + (r + 0.5) * texel;
    for (let c = 0; c < res; c++) {
      const x0 = -half + (c + 0.5) * texel;
      const y0 = gridHeight(h, n, cell, half, x0, z0) + LIFT;
      // the smallest clearance angle seen along the ray, as a slope (tan) above the ground it passes
      let clear = Infinity;
      // steps grow with distance, but no longer than a few grid cells, so a narrow ridge is not stepped over
      const maxStep = MAX_STEP_CELLS * cell;
      for (let t = FIRST_STEP; ; t += Math.min(t * (GROWTH - 1), maxStep)) {
        const x = x0 + ux * t,
          z = z0 + uz * t;
        if (x < -half || x > half || z < -half || z > half) break;
        const y = y0 + slope * t;
        if (y > top) break;
        const k = (y - gridHeight(h, n, cell, half, x, z)) / t;
        if (k < clear) clear = k;
        if (clear < -2 * pen) break;
      }
      // how far the light stands above the highest horizon on the ray, as an angle, through a soft step
      const a = clear === Infinity ? pen : Math.atan(slope) - Math.atan(slope - clear);
      const s = a >= pen ? 1 : a <= -pen ? 0 : (a + pen) / (2 * pen);
      out[r * res + c] = Math.round(255 * s * s * (3 - 2 * s));
    }
  }
  return out;
}
