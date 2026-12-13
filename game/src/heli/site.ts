/**
 * Where the village helipad goes: the nearest level, open ground to the village square. A pure search over probes
 * the world supplies, so the same world gives the same answer on every device and a test can run it.
 */

export interface Probes {
  /** nothing solid, no building, tree, road or piste within `r` metres of the point */
  clear(x: number, z: number, r: number): boolean;
  heightAt(x: number, z: number): number;
}

export interface Site {
  x: number;
  z: number;
  /** the highest ground under the pad: its top sits here */
  top: number;
  /** the lowest ground under it: the pad's base reaches down here so a sloping edge never shows a gap */
  low: number;
}

/** metres: the pad's radius, with room round it; and the most the ground may differ across the pad */
export const PAD_R = 6.5;
const ROOM = 2;
const LEVEL = 2.5;
const STEP = 7;
const MAX_R = 420;
const RING = 8;

export function findSite(from: readonly [number, number], p: Probes): Site | null {
  for (let r = 0; r <= MAX_R; r += STEP) {
    const n = r === 0 ? 1 : Math.ceil((Math.PI * 2 * r) / STEP);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = from[0] + Math.cos(a) * r;
      const z = from[1] + Math.sin(a) * r;
      if (!p.clear(x, z, PAD_R + ROOM)) continue;
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k <= RING; k++) {
        const b = (k / RING) * Math.PI * 2;
        const h = k === RING ? p.heightAt(x, z) : p.heightAt(x + Math.cos(b) * PAD_R, z + Math.sin(b) * PAD_R);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      if (hi - lo <= LEVEL) return { x, z, top: hi, low: lo };
    }
  }
  return null;
}
