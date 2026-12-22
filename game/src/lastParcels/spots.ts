import { hash01 } from "../npc/rng";

export const LANTERN = { bucket: 0, snowballs: 1, tin: 2 } as const;
export type LanternKind = (typeof LANTERN)[keyof typeof LANTERN];

export interface LanternSpot {
  x: number;
  z: number;
  kind: LanternKind;
  size: number;
  yaw: number;
  /** Index of the door it belongs to. */
  door: number;
}

export interface LanternDoor {
  x: number;
  z: number;
  nx: number;
  nz: number;
  kind: string;
  venue?: unknown;
}

const HOME_SIDE_M = 1.35;
const VENUE_SIDE_M = 2.3;
const ROW_M = 1.5;
const MOST = 5;

export const isHome = (d: LanternDoor): boolean => !d.venue && (d.kind === "house" || d.kind === "cabin");

/** Every household lights its own way: one to five of the same kind, by the step and out along the path. */
export function lanternSpots(doors: readonly LanternDoor[], free: (x: number, z: number) => boolean): LanternSpot[] {
  const out: LanternSpot[] = [];
  doors.forEach((d, door) => {
    if (d.kind === "industrial") return;
    const seed = Math.round(d.x * 10) * 31 + Math.round(d.z * 10);
    const kind: LanternKind = d.venue ? LANTERN.tin : hash01(seed, 1) < 0.55 ? LANTERN.bucket : LANTERN.snowballs;
    const n = d.venue ? 2 : 1 + Math.floor(hash01(seed, 2) * MOST);
    const side = hash01(seed, 3) < 0.5 ? -1 : 1;
    const base = d.venue ? VENUE_SIDE_M : HOME_SIDE_M;
    for (let i = 0; i < n; i++) {
      const s = i % 2 ? -side : side;
      const across = s * (base + 0.3 * hash01(seed, 4, i));
      const ahead = 0.5 + 0.5 * hash01(seed, 5, i) + (i >> 1) * ROW_M;
      const x = d.x + d.nx * ahead - d.nz * across;
      const z = d.z + d.nz * ahead + d.nx * across;
      if (free(x, z)) out.push({ x, z, kind, size: 1.05 + 0.4 * hash01(seed, 6, i), yaw: hash01(seed, 7, i) * Math.PI * 2, door });
    }
  });
  return out;
}
