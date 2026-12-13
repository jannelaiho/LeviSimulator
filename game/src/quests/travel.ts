/**
 * What the Quests app offers for getting to a quest's place: the map marker, a taxi, or the teleport to the map
 * hotspot nearest the place. Pure choice logic, so the phone app and its test do not need the world.
 */
export interface Spot {
  x: number;
  z: number;
}
export interface HopSpot extends Spot {
  id: string;
  name: string;
}

/** a taxi or teleport is only worth offering when the place is farther than this (m), the Today card's rule */
export const FAR_M = 120;
/** a teleport must bring you at least this much (m) closer than you are, or it is no help */
export const HOP_GAIN_M = 150;

/** The hotspot that lands you nearest the place, or null when none beats walking by HOP_GAIN_M. */
export function nearestHop(from: Spot, to: Spot, spots: readonly HopSpot[]): HopSpot | null {
  let best: HopSpot | null = null;
  let bd = Infinity;
  for (const h of spots) {
    const d = Math.hypot(h.x - to.x, h.z - to.z);
    if (d < bd) (bd = d), (best = h);
  }
  return best && bd + HOP_GAIN_M <= Math.hypot(from.x - to.x, from.z - to.z) ? best : null;
}
