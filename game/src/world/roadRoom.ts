import type { WorldQueries } from "./queries";
import type { DoorInfo } from "./townTypes";
import type { Pt } from "../types";
import { polylineLength } from "./util";

const GAP_M = 0.15;
const STEP_M = 0.2;
const LEAST_M = 0.1;
const TAPER = 0.35;
const ALONG_REACH_M = 1;
const ALONG_M = [-ALONG_REACH_M, -0.5, 0, 0.5, ALONG_REACH_M];
const STRIDE = 4;
const ROUND_RAD = [-0.2, -0.1, 0, 0.1, 0.2];
/** From a door to the farthest spot whose road can meet its porch. */
const PORCH_REACH_M = 7.5;
/** From a door to the farthest corner of its porch. */
const PORCH_SIZE_M = 2.5;
/** A road with less room than this beside a house stops there. */
const LEAST_ROOM_M = 1;
const LEAST_PART_M = 6;
const CUT_STEP_M = 0.5;
const NONE: readonly DoorInfo[] = [];
const DOOR_OUT_M = 0.4;
const CELL_M = 8;

export interface RoadSide {
  left: Float32Array;
  right: Float32Array;
}

const cellKey = (x: number, z: number) => (Math.floor(z / CELL_M) + 4096) * 8192 + Math.floor(x / CELL_M) + 4096;

export class RoadRoom {
  private porches = new Map<number, DoorInfo[]>();

  constructor(
    private q: WorldQueries,
    doors: readonly DoorInfo[],
  ) {
    for (const d of doors) {
      if (!d.porch) continue;
      const keys = new Set([-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => cellKey(d.x + i * PORCH_REACH_M, d.z + j * PORCH_REACH_M))));
      for (const k of keys) {
        const l = this.porches.get(k);
        if (l) l.push(d);
        else this.porches.set(k, [d]);
      }
    }
  }

  empty(x: number, z: number, reach: number): boolean {
    if (this.q.nearBuilding(x, z, reach + GAP_M)) return false;
    const far = reach + GAP_M + PORCH_SIZE_M;
    for (const d of this.porches.get(cellKey(x, z)) ?? NONE) if (Math.abs(x - d.x) < far && Math.abs(z - d.z) < far) return false;
    return true;
  }

  taken(x: number, z: number, gap: number): boolean {
    if (this.q.nearBuilding(x, z, gap)) return true;
    for (const d of this.porches.get(cellKey(x, z)) ?? NONE) {
      const dx = x - d.x,
        dz = z - d.z;
      const out = dx * d.nx + dz * d.nz;
      if (out > -DOOR_OUT_M && out < d.porch!.out - DOOR_OUT_M + gap && Math.abs(dz * d.nx - dx * d.nz) < d.porch!.half + gap) return true;
    }
    return false;
  }

  /**
   * How far a road reaches to each side of its middle line where a house or a porch stands in it. A side below zero
   * ends short of the middle line: the road passes beside what stands on it. Null where nothing is in the way.
   */
  sides(xs: readonly number[], zs: readonly number[], vs: readonly number[], tx: Float32Array, tz: Float32Array, hw: number): RoadSide | null {
    const n = xs.length;
    const left = new Float32Array(n).fill(hw),
      right = new Float32Array(n).fill(hw);
    let any = false;
    for (let i = 0; i < n; i++) {
      if (this.empty(xs[i], zs[i], hw + ALONG_REACH_M)) continue;
      const [from, to] = this.widest(xs[i], zs[i], tx[i], tz[i], hw);
      left[i] = -from;
      right[i] = to;
      if (to - from < 2 * hw) any = true;
    }
    if (!any) return null;
    for (const w of [left, right]) {
      for (let i = 1; i < n; i++) w[i] = Math.min(w[i], w[i - 1] + (vs[i] - vs[i - 1]) * TAPER);
      for (let i = n - 2; i >= 0; i--) w[i] = Math.min(w[i], w[i + 1] + (vs[i + 1] - vs[i]) * TAPER);
    }
    for (let i = 0; i < n; i++) {
      const lack = LEAST_M - left[i] - right[i];
      if (lack > 0) {
        left[i] += lack / 2;
        right[i] += lack / 2;
      }
    }
    return { left, right };
  }

  /**
   * The parts of a road that are wide enough to draw. It stops on both sides of a place with next to no room beside a
   * house, and at a bend round a house corner where the room is on one side before it and on the other after it.
   */
  parts(points: readonly Pt[], hw: number): Pt[][] {
    const parts: Pt[][] = [];
    let part: Pt[] = [],
      cut = false;
    const stop = () => {
      if (part.length > 1) parts.push(part);
      part = [];
    };
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1],
        [bx, bz] = points[i];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      if (i > 1 && this.changesSide(points[i - 2], points[i - 1], points[i], hw)) stop();
      const steps = Math.ceil(len / CUT_STEP_M);
      for (let k = 0; k <= steps; k++) {
        const at: Pt = [ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps];
        if (!this.empty(at[0], at[1], ALONG_REACH_M + 0.7 * LEAST_ROOM_M) && this.thin(this.roomAt(points[i - 1], points[i], at, hw))) {
          cut = true;
          if (part.length && k > 1) part.push([ax + ((bx - ax) * (k - 1)) / steps, az + ((bz - az) * (k - 1)) / steps]);
          stop();
        } else if (!part.length) part = [at];
      }
      if (part.length) part.push([bx, bz]);
    }
    stop();
    return cut ? parts.filter((p) => polylineLength(p) > LEAST_PART_M) : parts;
  }

  private thin([from, to]: readonly [number, number]): boolean {
    return to - from < LEAST_ROOM_M;
  }

  private changesSide(a: Pt, corner: Pt, b: Pt, hw: number): boolean {
    const before = this.roomAt(a, corner, corner, hw),
      after = this.roomAt(corner, b, corner, hw);
    return !this.thin(before) && !this.thin(after) && (before[0] >= after[1] || after[0] >= before[1]);
  }

  private roomAt([ax, az]: Pt, [bx, bz]: Pt, [x, z]: Pt, hw: number): readonly [number, number] {
    if (this.empty(x, z, hw + ALONG_REACH_M)) return [-hw, hw];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    return this.widest(x, z, (bx - ax) / len, (bz - az) / len, hw);
  }

  private widest(x: number, z: number, tx: number, tz: number, hw: number): [number, number] {
    const steps = Math.round((2 * hw) / STEP_M);
    let best: [number, number] = [0, 0],
      from = -1;
    let emptyTo = -1;
    for (let k = 0; k <= steps + 1; k++) {
      const o = -hw + (2 * hw * k) / steps;
      if (k > emptyTo && k <= steps && this.empty(x - tz * o, z + tx * o, ALONG_REACH_M + STRIDE * STEP_M)) emptyTo = k + STRIDE;
      const free = k <= steps && (k <= emptyTo || !ALONG_M.some((a) => this.taken(x + tx * a - tz * o, z + tz * a + tx * o, GAP_M)));
      if (free && from < 0) from = k;
      if (free || from < 0) continue;
      const run: [number, number] = [-hw + (2 * hw * from) / steps, -hw + (2 * hw * (k - 1)) / steps];
      if (run[1] - run[0] > best[1] - best[0]) best = run;
      from = -1;
    }
    return best;
  }

  /** How far the round end of a road, or the round of a sharp bend, can reach towards a direction. */
  round(x: number, z: number, dx: number, dz: number, hw: number): number {
    return ROUND_RAD.reduce((least, a) => Math.min(least, this.reach(x, z, dx * Math.cos(a) - dz * Math.sin(a), dx * Math.sin(a) + dz * Math.cos(a), hw)), hw);
  }

  private reach(x: number, z: number, nx: number, nz: number, hw: number): number {
    for (let d = 0; d < hw; d += STEP_M) if (this.taken(x + nx * d, z + nz * d, GAP_M)) return Math.max(LEAST_M / 2, d - STEP_M);
    return this.taken(x + nx * hw, z + nz * hw, GAP_M) ? Math.max(LEAST_M / 2, hw - STEP_M) : hw;
  }
}
