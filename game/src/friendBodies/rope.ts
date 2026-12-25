import type { LiftPath } from "../sim";
import { seatUnderRope } from "../sim/physics";

const BESIDE_ROPE_M = 2;
/** a chair may be drawn a little past either end of the line */
const PAST_END_M = 12;
const OFF_LINE_M = 10;

/**
 * How high riders sit at a place on the nearest of these lifts, or null when none runs there.
 * Past an end they hang as high as over the station's deck, or they would jump at its edge.
 */
export function seatOnLine(paths: readonly LiftPath[], x: number, z: number, heightAt: (x: number, z: number) => number): number | null {
  let nearest = Infinity;
  let rope = 0;
  let endGround = -Infinity;
  for (const { points } of paths) {
    const last = points.length - 2;
    for (let i = 0; i <= last; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const f = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1);
      const on = Math.min(1, Math.max(0, f));
      const off = Math.hypot(a.x + dx * on - x, a.z + dz * on - z);
      const isEnd = (i === 0 && f < 0) || (i === last && f > 1);
      if (off >= nearest || off > (isEnd ? PAST_END_M : BESIDE_ROPE_M)) continue;
      nearest = off;
      rope = a.y + (b.y - a.y) * on;
      endGround = isEnd ? heightAt(a.x + dx * on, a.z + dz * on) : -Infinity;
    }
  }
  return nearest === Infinity ? null : seatUnderRope(rope, Math.max(endGround, heightAt(x, z)));
}

/** How far up its line a place beside the rope is, or -1 for one that is not beside it. */
export function alongRope({ points, cum }: LiftPath, x: number, z: number): number {
  let nearest = OFF_LINE_M;
  let along = -1;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const dx = points[i + 1].x - a.x;
    const dz = points[i + 1].z - a.z;
    const on = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const off = Math.hypot(a.x + dx * on - x, a.z + dz * on - z);
    if (off >= nearest) continue;
    nearest = off;
    along = cum[i] + (cum[i + 1] - cum[i]) * on;
  }
  return along;
}
