export interface Spot {
  x: number;
  z: number;
}
export interface HopSpot extends Spot {
  id: string;
  name: string;
}

export const FAR_M = 120;
export const HOP_GAIN_M = 150;

export function nearestHop(from: Spot, to: Spot, spots: readonly HopSpot[]): HopSpot | null {
  let best: HopSpot | null = null;
  let bd = Infinity;
  for (const h of spots) {
    const d = Math.hypot(h.x - to.x, h.z - to.z);
    if (d < bd) (bd = d), (best = h);
  }
  return best && bd + HOP_GAIN_M <= Math.hypot(from.x - to.x, from.z - to.z) ? best : null;
}
