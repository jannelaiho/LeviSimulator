export interface ShadeJob {
  id: number;
  dx: number;
  dy: number;
  dz: number;
  pen: number;
}

/** For every texel, how high the land stands (radians) towards one azimuth. It holds for any height of the sun. */
interface Skyline {
  az: number;
  angle: Float32Array;
}

export const AZIMUTH_STEP = 0.0175;
const FIRST_STEP = 6;
const GROWTH = 1.06;
const MAX_STEP_CELLS = 4;
const LIFT = 2;
/** Lower than any penumbra reaches; steeper drops would spoil the blend beside the map's edge, where one azimuth sees a hill and the next only the slope down to the edge. */
const NO_LAND = -0.1;

const turnBetween = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class HillShade {
  /** How many times the land was searched, which is nearly all the cost. */
  searches = 0;
  private readonly top: number;
  private a: Skyline | null = null;
  private b: Skyline | null = null;

  constructor(
    private readonly h: Float32Array,
    private readonly n: number,
    private readonly size: number,
    private readonly res: number,
  ) {
    let top = -Infinity;
    for (let i = 0; i < h.length; i++) if (h[i] > top) top = h[i];
    this.top = top;
  }

  map(job: ShadeJob): Uint8Array {
    const { pen } = job;
    const out = new Uint8Array(this.res * this.res);
    const flat = Math.hypot(job.dx, job.dz);
    if (job.dy <= 0 || flat < 1e-4) return out.fill(job.dy > 0 ? 255 : 0);
    const share = this.bracket(Math.atan2(job.dz, job.dx));
    const a = this.a!.angle,
      b = this.b!.angle;
    const elevation = Math.atan2(job.dy, flat);
    for (let i = 0; i < out.length; i++) {
      const above = elevation - a[i] - (b[i] - a[i]) * share;
      const s = above >= pen ? 1 : above <= -pen ? 0 : (above + pen) / (2 * pen);
      out[i] = Math.round(255 * s * s * (3 - 2 * s));
    }
    return out;
  }

  /** Makes `a` and `b` the skylines on either side of `az` and returns how far it lies from `a` to `b`. After a jump both are the one at `az` itself. */
  private bracket(az: number): number {
    if (this.a && this.b) {
      const width = turnBetween(this.a.az, this.b.az);
      const past = turnBetween(this.a.az, az);
      const share = width === 0 ? past : past / width;
      if (width === 0 ? past === 0 : share >= 0 && share <= 1) return share;
      const near = Math.abs(past) < Math.abs(turnBetween(this.b.az, az)) ? this.a : this.b;
      const beyond = turnBetween(near.az, az);
      if (Math.abs(beyond) <= AZIMUTH_STEP) {
        this.a = near;
        this.b = this.skyline(near.az + Math.sign(beyond) * AZIMUTH_STEP);
        return Math.abs(beyond) / AZIMUTH_STEP;
      }
    }
    this.a = this.b = this.skyline(az);
    return 0;
  }

  private skyline(az: number): Skyline {
    this.searches++;
    const { h, n, size, res, top } = this;
    const cell = size / (n - 1),
      texel = size / res / cell;
    const stepX: number[] = [],
      stepZ: number[] = [],
      perMetre: number[] = [];
    for (let t = FIRST_STEP; t < size * Math.SQRT2; t += Math.min(t * (GROWTH - 1), MAX_STEP_CELLS * cell)) {
      stepX.push((Math.cos(az) * t) / cell);
      stepZ.push((Math.sin(az) * t) / cell);
      perMetre.push(1 / t);
    }
    const steps = perMetre.length;
    const angle = new Float32Array(res * res);
    for (let r = 0; r < res; r++) {
      const z0 = (r + 0.5) * texel;
      for (let c = 0; c < res; c++) {
        const x0 = (c + 0.5) * texel;
        const y0 = gridHeight(h, n, x0, z0) + LIFT;
        const room = top - y0;
        let steepest = NO_LAND;
        for (let k = 0; k < steps; k++) {
          if (room * perMetre[k] <= steepest) break;
          const x = x0 + stepX[k],
            z = z0 + stepZ[k];
          if (x < 0 || x >= n - 1 || z < 0 || z >= n - 1) break;
          const slope = (gridHeight(h, n, x, z) - y0) * perMetre[k];
          if (slope > steepest) steepest = slope;
        }
        angle[r * res + c] = Math.atan(steepest);
      }
    }
    return { az, angle };
  }
}

/** The land's height at a place counted in grid cells, which must lie inside the grid. */
function gridHeight(h: Float32Array, n: number, x: number, z: number): number {
  const ix = x | 0,
    iz = z | 0;
  const fx = x - ix,
    fz = z - iz;
  const i = iz * n + ix;
  const a = h[i] + (h[i + 1] - h[i]) * fx;
  const b = h[i + n] + (h[i + n + 1] - h[i + n]) * fx;
  return a + (b - a) * fz;
}
