import { lakeAt, shoreDist, thicknessAt } from "../sim/iceField";
import type { WorldFeatures } from "../types";

export interface Spot {
  x: number;
  z: number;
}

export interface NetPlace {
  /** the hole the net is set and lifted from, on the side of the hut */
  near: Spot;
  far: Spot;
  y: number;
  /** the way the line runs, from the near hole to the far one */
  yaw: number;
}

export const NET_LENGTH_M = 7;
const MIN_ICE_CM = 25;
const SHORE_M = 6;
const HUT_CLEAR_M = 4;
const SEAT_CLEAR_M = 3.2;
const STEP_M = 1;
const TURNS = 16;

export function netPlace(f: WorldFeatures, hut: Spot, taken: readonly Spot[]): NetPlace | null {
  const L = lakeAt(f, hut.x, hut.z);
  if (!L) return null;
  const free = (x: number, z: number) =>
    lakeAt(f, x, z) === L &&
    thicknessAt(L, x, z).t >= MIN_ICE_CM &&
    shoreDist(x, z, L.lake.outline).d >= SHORE_M &&
    Math.hypot(x - hut.x, z - hut.z) >= HUT_CLEAR_M &&
    !taken.some((q) => Math.hypot(q.x - x, q.z - z) < SEAT_CLEAR_M);
  for (let r = HUT_CLEAR_M + 1; r < 20; r += 1.5)
    for (let i = 0; i < TURNS; i++) {
      const out = (i / TURNS) * Math.PI * 2;
      const x = hut.x + Math.sin(out) * r;
      const z = hut.z + Math.cos(out) * r;
      for (let k = 0; k < TURNS; k++) {
        const a = out + (k / TURNS) * Math.PI * 2;
        let ok = true;
        for (let d = 0; ok && d <= NET_LENGTH_M; d += STEP_M) ok = free(x + Math.sin(a) * d, z + Math.cos(a) * d);
        if (ok) return { near: { x, z }, far: { x: x + Math.sin(a) * NET_LENGTH_M, z: z + Math.cos(a) * NET_LENGTH_M }, y: L.lake.level, yaw: a };
      }
    }
  return null;
}
