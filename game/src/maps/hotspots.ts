/**
 * The big map's teleport hotspots: a short fixed list of the places people go most, made from the world data.
 * The spawn points are already safe ground; the others are put down on free ground by the caller (`settle`).
 * Ids are stable, and the list is short on purpose: everywhere else the card offers a waypoint, not a teleport.
 */
import type { WorldFeatures } from "../types";

export interface Hotspot {
  /** stable: tests and the debug handle name hotspots by it */
  id: string;
  name: string;
  /** what the card says under the name */
  what: string;
  x: number;
  z: number;
  /** the heading you arrive with, if it matters */
  yaw?: number;
}

/** a world point, or null where the world has none */
type At = { x: number; z: number } | null;

/** spawn id → hotspot id, name and what the card says; in the order the list is shown */
const SPAWNS: readonly (readonly [string, string, string, string])[] = [
  ["village", "hotel", "Your hotel", "Your room and the ski storage"],
  ["frontslope", "front", "Front Slope", "Express gondoli and the North chair"],
  ["summit", "summit", "Levitunturi summit", "The top of the fell"],
  ["lift23480535", "gondola", "Gondoli 2000", "The gondola on the north side"],
  ["lift23480533", "south", "Levi South", "Sunny Express and the South chair"],
  ["lift779425284", "west", "Levi West", "The Levi West chair"],
  ["lift23480526", "east", "Levi Six", "The east side's six-seat chair"],
];

/**
 * The hotspots for this world: the spawns above, the village square, the cross-country start and the main
 * après-ski venue (its door, from outside). settle(x, z) moves a point onto free ground, or returns null to drop it.
 */
export function hotspotsOf(
  f: WorldFeatures,
  square: At,
  xcStart: At,
  apres: { x: number; z: number; name: string } | null,
  settle: (x: number, z: number) => [number, number] | null,
): Hotspot[] {
  const out: Hotspot[] = [];
  for (const [spawn, id, name, what] of SPAWNS) {
    const s = f.spawns.find((p) => p.id === spawn);
    if (s) out.push({ id, name, what, x: s.x, z: s.z });
  }
  const add = (id: string, name: string, what: string, at: At) => {
    if (!at) return;
    const p = settle(at.x, at.z);
    if (p) out.push({ id, name, what, x: p[0], z: p[1] });
  };
  add("square", "Village square", "Where the happenings start", square);
  add("xc", "Cross-country start", "The latu and the kota", xcStart);
  if (apres) add("apres", apres.name, "Après-ski, from four", apres);
  return out;
}

/** metres from a hotspot that count as it: a tapped place this close offers the hotspot's teleport */
export const HOTSPOT_NEAR = 40;

/** The hotspot within HOTSPOT_NEAR metres of a point, or null. */
export function hotspotNear(list: readonly Hotspot[], x: number, z: number): Hotspot | null {
  let best: Hotspot | null = null;
  let bd = HOTSPOT_NEAR;
  for (const h of list) {
    const d = Math.hypot(h.x - x, h.z - z);
    if (d < bd) {
      bd = d;
      best = h;
    }
  }
  return best;
}
