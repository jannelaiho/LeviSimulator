import { hash01 } from "../npc/rng";

export const GRID = 129;
const NEAR_CELLS = 4;
const FAR_CELLS = 12;
const HEAT_CELLS = 2;
const NEAR_M = 6;
const FAR_M = 14;
const STEEP_FROM = 0.03;
const STEEP_TO = 0.14;
const EDGE_FROM_M = 150;
const EDGE_TO_M = 450;

const POOL_C = 17;
const HEAT_C = 1.5;
const HEAT_FULL = 0.5;
const HEAT_STIRS = 0.9;
const DIP_C_PER_M = 0.45;
const DIP_MAX_M = 4;
const RISE_C_PER_M = 0.075;
const RISE_MAX_C = 17;
const DAY_C_PER_M = -0.0065;
const PATCH_M = 650;
const PATCH_LEAST = 0.2;
const SALT = 0x0c01d;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

export interface GroundIn {
  size: number;
  heightAt(x: number, z: number): number;
  buildings: readonly { x: number; z: number }[];
}

/** Mean over a square window that is cut at the map's edge, from a summed-area table. */
function mean(src: Float32Array, r: number): Float32Array {
  const w = GRID + 1;
  const sum = new Float64Array(w * w);
  for (let j = 0; j < GRID; j++) {
    let row = 0;
    for (let i = 0; i < GRID; i++) {
      row += src[j * GRID + i];
      sum[(j + 1) * w + i + 1] = sum[j * w + i + 1] + row;
    }
  }
  const out = new Float32Array(GRID * GRID);
  for (let j = 0; j < GRID; j++)
    for (let i = 0; i < GRID; i++) {
      const i0 = Math.max(0, i - r),
        i1 = Math.min(GRID, i + r + 1),
        j0 = Math.max(0, j - r),
        j1 = Math.min(GRID, j + r + 1);
      out[j * GRID + i] = (sum[j1 * w + i1] - sum[j0 * w + i1] - sum[j1 * w + i0] + sum[j0 * w + i0]) / ((i1 - i0) * (j1 - j0));
    }
  return out;
}

export class ColdField {
  readonly cell: number;
  readonly floor: number;
  /** 0 where cold air drains away, 1 where it lies deepest */
  readonly pool = new Float32Array(GRID * GRID);
  private readonly heat: Float32Array;
  private readonly ground = new Float32Array(GRID * GRID);

  constructor(private readonly g: GroundIn) {
    this.cell = g.size / (GRID - 1);
    const h = this.ground;
    for (let k = 0; k < h.length; k++) h[k] = g.heightAt((k % GRID) * this.cell - g.size / 2, Math.floor(k / GRID) * this.cell - g.size / 2);
    const count = new Float32Array(GRID * GRID);
    for (const b of g.buildings) {
      const i = Math.round((b.x + g.size / 2) / this.cell),
        j = Math.round((b.z + g.size / 2) / this.cell);
      if (i >= 0 && j >= 0 && i < GRID && j < GRID) count[j * GRID + i]++;
    }
    this.heat = mean(count, HEAT_CELLS);
    const near = mean(h, NEAR_CELLS),
      far = mean(h, FAR_CELLS);
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const k = j * GRID + i;
        const i0 = Math.max(0, i - 1),
          i1 = Math.min(GRID - 1, i + 1),
          j0 = Math.max(0, j - 1),
          j1 = Math.min(GRID - 1, j + 1);
        const slope = Math.hypot((h[j * GRID + i1] - h[j * GRID + i0]) / (i1 - i0), (h[j1 * GRID + i] - h[j0 * GRID + i]) / (j1 - j0)) / this.cell;
        const edge = Math.min(i, j, GRID - 1 - i, GRID - 1 - j) * this.cell;
        const hollow = 0.6 * clamp01((near[k] - h[k]) / NEAR_M) + 0.4 * clamp01((far[k] - h[k]) / FAR_M);
        this.pool[k] = hollow * (1 - smooth((slope - STEEP_FROM) / (STEEP_TO - STEEP_FROM))) * smooth((edge - EDGE_FROM_M) / (EDGE_TO_M - EDGE_FROM_M));
      }
    this.floor = [...h].sort((a, b) => a - b)[Math.floor(h.length / 4)];
  }

  private at(a: Float32Array, x: number, z: number): number {
    const fx = Math.min(GRID - 1.001, Math.max(0, (x + this.g.size / 2) / this.cell)),
      fz = Math.min(GRID - 1.001, Math.max(0, (z + this.g.size / 2) / this.cell));
    const i = Math.floor(fx),
      j = Math.floor(fz),
      u = fx - i,
      v = fz - j,
      k = j * GRID + i;
    return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + GRID] * (1 - u) + a[k + GRID + 1] * u) * v;
  }

  /** Which hollows the night fills: a slow pattern over the map, the same for every player that night. */
  private patch(x: number, z: number, night: number): number {
    const fx = x / PATCH_M + 64,
      fz = z / PATCH_M + 64;
    const i = Math.floor(fx),
      j = Math.floor(fz),
      u = smooth(fx - i),
      v = smooth(fz - j);
    const seed = SALT + night;
    const a = hash01(i, j, seed) * (1 - u) + hash01(i + 1, j, seed) * u,
      b = hash01(i, j + 1, seed) * (1 - u) + hash01(i + 1, j + 1, seed) * u;
    return PATCH_LEAST + (1 - PATCH_LEAST) * (a * (1 - v) + b * v);
  }

  /** Degrees to add to the village's temperature. `still` is 1 on a still, clear night and 0 in wind, cloud or day. */
  offset(x: number, y: number, z: number, night: number, still: number): number {
    const up = y - this.floor;
    const day = Math.max(0, up) * DAY_C_PER_M;
    if (still <= 0) return day;
    const dip = Math.max(-DIP_MAX_M, Math.min(DIP_MAX_M, this.at(this.ground, x, z) - y));
    const houses = clamp01(this.at(this.heat, x, z) / HEAT_FULL);
    const cold = this.at(this.pool, x, z) * POOL_C * this.patch(x, z, night) * (1 - HEAT_STIRS * houses) + dip * DIP_C_PER_M;
    const warm = Math.min(RISE_MAX_C, Math.max(0, up) * RISE_C_PER_M) + houses * HEAT_C;
    return day * (1 - still) + (warm - cold) * still;
  }
}
