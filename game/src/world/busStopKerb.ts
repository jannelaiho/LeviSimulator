/**
 * Where a real bus stop (an OSM node) meets the road: the nearest point of the nearest main road, street or service
 * road, the side the node is on, and the spot of its sign pole by the kerb. Shared by the stop signs
 * (src/world/props.ts) and the ski bus line (src/bus/line.ts), so people wait for the bus where the sign stands.
 */
import type { RoadData } from "../types";

export interface StopKerb {
  /** nearest point on the road centreline */
  x: number;
  z: number;
  /** the road segment's direction there (unit) */
  dx: number;
  dz: number;
  /** road width (m) */
  w: number;
  /** unit normal from the road towards the stop's side */
  nx: number;
  nz: number;
  /** the sign pole by the kerb */
  signX: number;
  signZ: number;
}

/** a stop node further than this from any road (m) gets no sign */
const KERB_MAX = 30;
const KINDS = new Set(["main", "street", "service"]);

/** OSM marks these two as virtual stops, not marked on the ground. */
export const isVirtualStop = (name: string): boolean => /^Hissitie [IL]$/.test(name);

export function stopKerb(roads: RoadData[], x: number, z: number): StopKerb | null {
  let bd = KERB_MAX,
    best: StopKerb | null = null;
  for (const road of roads) {
    if (!KINDS.has(road.kind)) continue;
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [ax, az] = road.points[i],
        [bx, bz] = road.points[i + 1];
      const L = Math.hypot(bx - ax, bz - az) || 1,
        dx = (bx - ax) / L,
        dz = (bz - az) / L;
      const t = Math.max(0, Math.min(L, (x - ax) * dx + (z - az) * dz));
      const cx = ax + dx * t,
        cz = az + dz * t,
        d = Math.hypot(x - cx, z - cz);
      if (d >= bd) continue;
      bd = d;
      const side = (x - cx) * -dz + (z - cz) * dx >= 0 ? 1 : -1;
      const nx = -dz * side,
        nz = dx * side,
        w = road.width;
      best = { x: cx, z: cz, dx, dz, w, nx, nz, signX: cx + nx * (w / 2 + 1.0) + dx * 2.6, signZ: cz + nz * (w / 2 + 1.0) + dz * 2.6 };
    }
  }
  return best;
}
