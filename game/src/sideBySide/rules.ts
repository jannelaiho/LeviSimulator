export interface Place {
  x: number;
  z: number;
}

export const TOUCHING_M = 1;
export const GAP_M = 1.8;
export const TIGHT_GAP_M = 1.2;
const STEP_M = 0.4;
const MAX_RISE_M = 0.6;

/** Steps to the right and forward of the way the player faces: a row first, then a second one behind it. */
const PLACES = [
  [1, 0],
  [-1, 0],
  [2, 0],
  [-2, 0],
  [0, -1],
  [1, -1],
  [-1, -1],
  [0, 1],
  [1, 1],
  [-1, 1],
  [2, -1],
  [-2, -1],
  [2, 1],
  [-2, 1],
  [0, -2],
  [0, 2],
] as const;

export interface Ground {
  free(x: number, z: number): boolean;
  heightAt(x: number, z: number): number;
}

function walkable(g: Ground, from: Place, to: Place): boolean {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / STEP_M);
  let y = g.heightAt(from.x, from.z);
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const z = from.z + ((to.z - from.z) * i) / steps;
    const next = g.heightAt(x, z);
    if (Math.abs(next - y) > MAX_RISE_M || !g.free(x, z)) return false;
    y = next;
  }
  return true;
}

/** The place beside `at` for whoever is number `turn` among those who step aside at the same moment; null when nothing is free. */
export function placeBeside(at: Place, yaw: number, gap: number, others: readonly Place[], turn: number, g: Ground): Place | null {
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  let last: Place | null = null;
  for (const [right, forward] of PLACES) {
    const to = { x: at.x + (rx * right + rz * forward) * gap, z: at.z + (rz * right - rx * forward) * gap };
    if (others.some((o) => Math.hypot(o.x - to.x, o.z - to.z) < TOUCHING_M)) continue;
    if (!walkable(g, at, to)) continue;
    last = to;
    if (turn-- <= 0) break;
  }
  return last;
}
