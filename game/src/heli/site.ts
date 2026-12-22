export interface Probes {
  clear(x: number, z: number, r: number): boolean;
  heightAt(x: number, z: number): number;
}

export interface Site {
  x: number;
  z: number;
  top: number;
  /** the lowest ground under it: the pad's base reaches down here so a sloping edge never shows a gap */
  low: number;
}

/** metres: the pad's radius, with room round it; and the most the ground may differ across the pad */
export const PAD_R = 6.5;
const ROOM = 2;
const LEVEL = 1.1;
const MAX_R = 420;
const RING = 8;
/** what a search looks for: the level radius, the open room round it, metres between the places it tries, and how far it goes */
const PAD_FIT = { radius: PAD_R, room: ROOM, step: 7, maxR: MAX_R };

export function findSite(from: readonly [number, number], p: Probes, fit = PAD_FIT): Site | null {
  for (let r = 0; r <= fit.maxR; r += fit.step) {
    const n = r === 0 ? 1 : Math.ceil((Math.PI * 2 * r) / fit.step);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = from[0] + Math.cos(a) * r;
      const z = from[1] + Math.sin(a) * r;
      if (!p.clear(x, z, fit.radius + fit.room)) continue;
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k <= RING; k++) {
        const b = (k / RING) * Math.PI * 2;
        const h = k === RING ? p.heightAt(x, z) : p.heightAt(x + Math.cos(b) * fit.radius, z + Math.sin(b) * fit.radius);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      if (hi - lo <= LEVEL) return { x, z, top: hi, low: lo };
    }
  }
  return null;
}
