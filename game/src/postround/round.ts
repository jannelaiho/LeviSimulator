import type { CabinDoor } from "../nuutti/route";
import { TIME_SCALE } from "../sim/timeScale";

export const START_MIN = 9 * 60;
const END_MIN = 16 * 60;
export const ROUND_S = (END_MIN - START_MIN) / TIME_SCALE;
const HOUSES = 7;
const NEAREST_M = 30;
const FARTHEST_M = 260;
const APART_M = 55;

export interface HouseDoor {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

/** Houses round the middle of the village, far enough apart that there is a way to go between two of them. */
export function pickHouses(doors: readonly HouseDoor[], cx: number, cz: number, clear: (x: number, z: number) => boolean): CabinDoor[] {
  const far = (d: HouseDoor): number => Math.hypot(d.x - cx, d.z - cz);
  const out: CabinDoor[] = [];
  for (const d of [...doors].sort((a, b) => far(a) - far(b))) {
    if (out.length === HOUSES || far(d) > FARTHEST_M) break;
    if (far(d) < NEAREST_M || out.some((o) => Math.hypot(o.door[0] - d.x, o.door[1] - d.z) < APART_M)) continue;
    if (!clear(d.x + d.nx * 2.3, d.z + d.nz * 2.3)) continue;
    out.push({ id: `post${out.length}`, door: [d.x, d.z], yaw: Math.atan2(-d.nx, -d.nz) });
  }
  return out;
}

/** Real seconds since the round began today, or -1 outside working hours. */
export function roundSeconds(time: number): number {
  const m = ((time % 1440) + 1440) % 1440;
  return m >= START_MIN && m < END_MIN ? (m - START_MIN) / TIME_SCALE : -1;
}
