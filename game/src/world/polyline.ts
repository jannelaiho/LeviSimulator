// Polyline maths shared by the jump builders; a leaf module so they need not import each other.

import type { Pt } from "../types";

export function at(pts: Pt[], s: number): Pt {
  if (s <= 0) return pts[0];
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (s <= l) {
      const t = s / (l || 1);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
    }
    s -= l;
  }
  return pts[pts.length - 1];
}

export function nearestDir(pts: Pt[], x: number, z: number): { d: number; dx: number; dz: number } {
  let best = Infinity,
    bdx = 1,
    bdz = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1],
      [bx, bz] = pts[i];
    const vx = bx - ax,
      vz = bz - az,
      l2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    const d = Math.hypot(ax + vx * t - x, az + vz * t - z);
    if (d < best) {
      best = d;
      const l = Math.sqrt(l2);
      bdx = vx / l;
      bdz = vz / l;
    }
  }
  return { d: best, dx: bdx, dz: bdz };
}

export function distToPolyline(pts: Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1],
      [bx, bz] = pts[i];
    const vx = bx - ax,
      vz = bz - az,
      l2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    best = Math.min(best, Math.hypot(ax + vx * t - x, az + vz * t - z));
  }
  return best;
}

export function boxOf(pts: Pt[], pad: number): [number, number, number, number] {
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  for (const [x, z] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  return [x0 - pad, x1 + pad, z0 - pad, z1 + pad];
}

export const inBox = (b: readonly number[], x: number, z: number) => x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3];
