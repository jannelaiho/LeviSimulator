import type { PisteData, Pt, WorldFeatures } from "../types";
import type { SnowCannon } from "../world/props";
import type { Heightfield } from "../world/terrain";
import { flyMega } from "../world/megaJumps";
import { distToPolyline, nearestDir } from "../world/polyline";
import { HEAP, HEAP_HALF_W, type HeapPlace } from "../world/snowHeaps";

export interface Ground {
  features: WorldFeatures;
  hf: Heightfield;
  heightAt(x: number, z: number): number;
  obstacleNear(x: number, z: number, r: number): boolean;
}

export interface RowCannon extends SnowCannon {
  heap: HeapPlace | null;
}

export interface CannonRow {
  piste: PisteData;
  bottom: Pt;
  uphill: Pt;
  cannons: RowCannon[];
}

const ROW_REACH_M = 560;
const ROW_MOST = 14;
const THROWS_M = [9, 11, 7];
const SHIFTS_M = [0, 4, -4, 8, -8];
const RUN_IN_M = 15;
const RUN_OUT_M = 25;
const LIFT_CLEAR_M = 12;
const CROSSING_M = 10;
const LANDING_M = 17;
const NEARBY_M = 80;
const HARD_VN = -14;
const SPEEDS = [8, 12, 16, 20, 24];

const isRun = (p: PisteData): boolean => (p.type === "downhill" || p.type === "snow_park") && !p.area && p.points.length >= 2;

export function heapPlace(c: SnowCannon, g: Ground): HeapPlace | null {
  const runs = g.features.pistes.filter(isRun);
  let own = runs[0];
  let best = Infinity;
  for (const p of runs) {
    const d = distToPolyline(p.points, c.x, c.z);
    if (d < best) {
      best = d;
      own = p;
    }
  }
  if (!own) return null;
  let { dx, dz } = nearestDir(own.points, c.x, c.z);
  if (g.hf.heightAt(c.x + dx * 10, c.z + dz * 10) > g.hf.heightAt(c.x - dx * 10, c.z - dz * 10)) {
    dx = -dx;
    dz = -dz;
  }
  const near = {
    ...g,
    features: { ...g.features, lifts: g.features.lifts.filter((l) => distToPolyline(l.points, c.x, c.z) < NEARBY_M) },
  };
  const others = runs.filter((p) => p !== own && distToPolyline(p.points, c.x, c.z) < NEARBY_M);
  const lead = (HEAP.K + HEAP.LD - HEAP.L) / 2;
  for (const shift of SHIFTS_M)
    for (const reach of THROWS_M) {
      const x = c.x + Math.sin(c.yaw) * reach + dx * (shift - lead),
        z = c.z + Math.cos(c.yaw) * reach + dz * (shift - lead);
      if (isClear(x, z, dx, dz, others, near) && landsWell(x, z, dx, dz, own, g)) return { x, z, dx, dz };
    }
  return null;
}

function isClear(x: number, z: number, dx: number, dz: number, others: readonly PisteData[], g: Ground): boolean {
  for (let d = -HEAP.L - RUN_IN_M; d <= HEAP.K + HEAP.LD + RUN_OUT_M; d += 3)
    for (let lat = -HEAP_HALF_W; lat <= HEAP_HALF_W; lat += HEAP_HALF_W / 2) {
      const px = x + dx * d - dz * lat,
        pz = z + dz * d + dx * lat;
      if (Math.abs(g.heightAt(px, pz) - g.hf.heightAt(px, pz)) > 0.03 || g.obstacleNear(px, pz, 0.8)) return false;
      if (g.features.lifts.some((l) => distToPolyline(l.points, px, pz) < LIFT_CLEAR_M)) return false;
      for (const p of others) {
        const q = nearestDir(p.points, px, pz);
        if (q.d < CROSSING_M && Math.abs(q.dx * dx + q.dz * dz) < 0.85) return false;
      }
    }
  return true;
}

const landsWell = (x: number, z: number, dx: number, dz: number, own: PisteData, g: Ground): boolean =>
  SPEEDS.every((v) => {
    const f = flyMega(g.hf, HEAP, x, z, dx, dz, v);
    return f.vn >= HARD_VN && distToPolyline(own.points, f.x, f.z) <= LANDING_M;
  });

export function cannonRow(piste: PisteData, cannons: readonly SnowCannon[], g: Ground): CannonRow {
  const a = piste.points[0],
    b = piste.points[piste.points.length - 1];
  const down = g.hf.heightAt(a[0], a[1]) > g.hf.heightAt(b[0], b[1]);
  const bottom = down ? b : a;
  const next = down ? piste.points[piste.points.length - 2] : piste.points[1];
  const l = Math.hypot(next[0] - bottom[0], next[1] - bottom[1]) || 1;
  const away = (c: SnowCannon) => Math.hypot(c.x - bottom[0], c.z - bottom[1]);
  return {
    piste,
    bottom,
    uphill: [(next[0] - bottom[0]) / l, (next[1] - bottom[1]) / l],
    cannons: cannons
      .filter((c) => away(c) < ROW_REACH_M)
      .sort((c, d) => away(c) - away(d))
      .slice(0, ROW_MOST)
      .map((c) => ({ ...c, heap: c.sprays ? null : heapPlace(c, g) })),
  };
}

export function pickSick(row: CannonRow, rand: number, last = -1, taken: (c: RowCannon) => boolean = () => false): number {
  const able: number[] = [];
  row.cannons.forEach((c, i) => {
    if (c.heap && !taken(c)) able.push(i);
  });
  const fresh = able.filter((i) => i !== last);
  return fresh.length ? fresh[Math.min(fresh.length - 1, Math.floor(rand * fresh.length))] : (able[0] ?? -1);
}
