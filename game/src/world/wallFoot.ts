import type { Pt } from "../types";

/** A house wall as snow lies against it: the outline with the outside on the left of each edge, and the door that is kept clear. */
export interface SnowFoot {
  pts: Pt[];
  doorEdge: number;
  doorS: number;
}

interface Ground {
  heightAt(x: number, z: number): number;
  trodden(x: number, z: number): boolean;
}

interface Station {
  x: number;
  z: number;
  nx: number;
  nz: number;
  deep: number;
}

/** How far out, how high, how deep under the ground. The ground beside a road is drawn up to 15 cm lower than it is. */
const PROFILE = [
  [0, 1, 0],
  [0.28, 0.86, 0],
  [0.62, 0.4, 0],
  [1, 0, 1],
] as const;
const PROFILE_COARSE = [
  [0, 1, 0],
  [0.45, 0.62, 0],
  [1, 0, 1],
] as const;
const STEP_M = 2.2,
  STEP_COARSE_M = 5;
const DOOR_CLEAR_M = 1,
  DOOR_EASE_M = 1.3;
const BURIED_M = 0.2;
const SHORT_EDGE_M = 0.05;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Slow swells that depend only on the place, so two walls agree about the snow in the corner they share. */
const swell = (x: number, z: number) => 0.5 + 0.28 * Math.sin(x * 0.61 + z * 0.37) + 0.22 * Math.sin(z * 1.13 - x * 0.83 + 1.7);

function stations({ pts, doorEdge, doorS }: SnowFoot, coarse: boolean): Station[][] {
  const step = coarse ? STEP_COARSE_M : STEP_M;
  const edges = pts.flatMap(([ax, az], i) => {
    const [bx, bz] = pts[(i + 1) % pts.length]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < SHORT_EDGE_M) return [];
    const ux = (bx - ax) / len,
      uz = (bz - az) / len;
    return [{ ax, az, len, ux, uz, nx: -uz, nz: ux, door: i === doorEdge }];
  });
  const runs: Station[][] = [[]];
  edges.forEach((e, i) => {
    const put = (s: number) => runs[runs.length - 1]!.push({ x: e.ax + e.ux * s, z: e.az + e.uz * s, nx: e.nx, nz: e.nz, deep: 1 });
    const along = (from: number, to: number, include: boolean) => {
      const n = Math.max(1, Math.ceil((to - from) / step));
      for (let k = include ? 0 : 1; k <= n; k++) put(from + ((to - from) * k) / n);
    };
    const a = doorS - DOOR_CLEAR_M,
      b = doorS + DOOR_CLEAR_M;
    if (e.door) {
      const easeA = Math.min(DOOR_EASE_M, Math.max(0, a)),
        easeB = Math.min(DOOR_EASE_M, Math.max(0, e.len - b));
      if (a > 0) {
        along(0, a - easeA, true);
        for (const t of [0.35, 0.7, 1]) put(a - easeA + easeA * t);
      }
      runs.push([]);
      if (b < e.len) {
        for (const t of [0, 0.3, 0.65]) put(b + easeB * t);
        along(b + easeB, e.len, true);
      }
    } else along(0, e.len, true);

    const next = edges[(i + 1) % edges.length]!;
    if (next.ux * e.nx + next.uz * e.nz > -0.02) return;
    const turns = coarse ? 1 : 3;
    for (let k = 1; k <= turns; k++) {
      const t = k / (turns + 1);
      const nx = mix(e.nx, next.nx, t),
        nz = mix(e.nz, next.nz, t),
        l = Math.hypot(nx, nz) || 1;
      runs[runs.length - 1]!.push({ x: next.ax, z: next.az, nx: nx / l, nz: nz / l, deep: 1 });
    }
  });
  const first = runs[0]!,
    last = runs[runs.length - 1]!;
  if (runs.length === 1) first.push({ ...first[0]! });
  else runs.splice(0, runs.length, [...last, ...first]);
  const pieces = runs.filter((r) => r.length > 1);
  if (doorEdge >= 0) pieces.forEach(easeEnds);
  return pieces;
}

function easeEnds(run: Station[]): void {
  for (const way of [run, run.slice().reverse()]) {
    let gone = 0;
    way.forEach((p, i) => {
      const before = way[i - 1];
      if (before) gone += Math.hypot(p.x - before.x, p.z - before.z);
      p.deep = Math.min(p.deep, smooth(Math.min(1, gone / DOOR_EASE_M)));
    });
  }
}

export interface FootMesh {
  positions: number[];
  index: number[];
}

export function snowFootMeshes(foot: SnowFoot, ground: Ground, coarse: boolean): FootMesh[] {
  const profile = coarse ? PROFILE_COARSE : PROFILE;
  return stations(foot, coarse).map((run) => {
    const positions: number[] = [],
      index: number[] = [];
    run.forEach(({ x, z, nx, nz, deep }, i) => {
      const s = swell(x, z);
      const passed = ground.trodden(x + nx * 0.6, z + nz * 0.6);
      const reach = (passed ? mix(0.3, 0.5, s) : mix(0.6, 1.15, s)) * mix(0.35, 1, deep);
      const height = (passed ? mix(0.12, 0.24, s) : mix(0.26, 0.52, s)) * deep;
      for (const [out, up, under] of profile) {
        const px = x + nx * reach * out,
          pz = z + nz * reach * out;
        positions.push(px, ground.heightAt(px, pz) + height * up - BURIED_M * Math.max(under, 1 - deep), pz);
      }
      const before = run[i - 1];
      const inwardCorner = before && before.x === x && before.z === z && before.nz * nx - before.nx * nz < 0;
      if (!before || inwardCorner) return;
      const at = i * profile.length;
      for (let j = 0; j < profile.length - 1; j++) {
        const a = at - profile.length + j,
          c = at + j;
        index.push(a, a + 1, c, a + 1, c + 1, c);
      }
    });
    return { positions, index };
  });
}
