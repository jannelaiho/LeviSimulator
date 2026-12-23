import type { Pt } from "../types";

const ANGLES = 72;
const NEAR_M = 6;
const FAR_M = 20;
const STEP_M = 0.5;
const LIKED_M = 12;
const RINGS = Math.round((FAR_M - NEAR_M) / STEP_M) + 1;
const TURN_RINGS = 2;

/** The way the elves walk round the square, past everything that stands there. Its last point is its first; empty when no way round is free. */
export function marketLoop([cx, cz]: Pt, free: (x: number, z: number) => boolean): Pt[] {
  const metres = (ring: number) => NEAR_M + ring * STEP_M;
  const at = (angle: number, ring: number): Pt => {
    const a = (angle / ANGLES) * Math.PI * 2;
    return [cx + Math.cos(a) * metres(ring), cz + Math.sin(a) * metres(ring)];
  };
  const open = Array.from({ length: ANGLES }, (_, a) => Array.from({ length: RINGS }, (_, r) => free(...at(a, r))));
  // leads[a][r]: the rings of the angle before from which the elf can step straight to ring r
  const leads = open.map((rings, a) =>
    rings.map((here, r) => {
      const before = (a + ANGLES - 1) % ANGLES;
      const from: number[] = [];
      for (let p = Math.max(0, r - TURN_RINGS); here && p <= Math.min(RINGS - 1, r + TURN_RINGS); p++) {
        if (!open[before][p]) continue;
        const [x0, z0] = at(before, p);
        const [x1, z1] = at(a, r);
        if (free((x0 + x1) / 2, (z0 + z1) / 2)) from.push(p);
      }
      return from;
    }),
  );
  let best: number[] = [];
  let bestCost = Infinity;
  for (let start = 0; start < RINGS; start++) {
    if (!open[0][start]) continue;
    let cost = new Array<number>(RINGS).fill(Infinity);
    cost[start] = 0;
    const cameFrom: number[][] = [];
    for (let a = 1; a <= ANGLES; a++) {
      const next = new Array<number>(RINGS).fill(Infinity);
      const from = new Array<number>(RINGS).fill(-1);
      for (let r = 0; r < RINGS; r++) {
        for (const p of leads[a % ANGLES][r]) {
          const c = cost[p] + Math.abs(r - p) + Math.abs(metres(r) - LIKED_M) * 0.1;
          if (c >= next[r]) continue;
          next[r] = c;
          from[r] = p;
        }
      }
      cost = next;
      cameFrom.push(from);
    }
    if (cost[start] >= bestCost) continue;
    bestCost = cost[start];
    best = [start];
    for (let a = ANGLES - 1; a >= 0; a--) best.unshift(cameFrom[a][best[0]]);
  }
  return best.map((ring, a) => at(a % ANGLES, ring));
}
