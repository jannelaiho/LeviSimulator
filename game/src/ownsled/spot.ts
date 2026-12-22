export interface SledSpot {
  x: number;
  z: number;
  /** the parked sled's heading: nose away from the wall */
  yaw: number;
}

export interface SpotWorld {
  collide(p: { x: number; y: number; z: number }, r: number): boolean;
  heightAt(x: number, z: number): number;
  isOnRoad(x: number, z: number): boolean;
}

const SIDE_MIN = 3;
const SIDE_MAX = 9;
const OUT_MAX = 6;
const MAX_STEP = 0.55;
/** clear metres around the sled's middle line, and what a tighter place costs in metres of walking: drifts lie along the walls */
const ROOM = [
  { r: 1.9, cost: 0 },
  { r: 1.4, cost: 1.5 },
  { r: 0.85, cost: 4 },
] as const;
const P = { x: 0, y: 0, z: 0 };

const clear = (w: SpotWorld, x: number, z: number, r: number): boolean => {
  P.x = x;
  P.y = 0;
  P.z = z;
  return !w.collide(P, r);
};

/** The best place beside a door where a sled fits, stands level and can be ridden straight out. `doorYaw` looks into the house. */
export function findSledSpot(w: SpotWorld, door: readonly [number, number], doorYaw: number): SledSpot | null {
  const yaw = doorYaw + Math.PI;
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  const rx = Math.cos(yaw),
    rz = -Math.sin(yaw);
  let best: SledSpot | null = null;
  let bestCost = Infinity;
  for (let out = 1; out <= OUT_MAX; out += 0.5)
    for (let side = SIDE_MIN; side <= SIDE_MAX; side += 0.5)
      for (const s of [1, -1]) {
        const far = Math.hypot(side, out);
        if (far >= bestCost) continue;
        const x = door[0] + rx * side * s + fx * out,
          z = door[1] + rz * side * s + fz * out;
        const at = (f: number): [number, number] => [x + fx * f, z + fz * f];
        const room = ROOM.find((q) => [-1, 0, 1].every((f) => clear(w, ...at(f), q.r)));
        if (!room || far + room.cost >= bestCost) continue;
        if ([-1, 0, 1].some((f) => w.isOnRoad(...at(f)))) continue;
        if (![2.2, 3.4, 4.6].every((f) => clear(w, ...at(f), 0.7))) continue;
        if (Math.abs(w.heightAt(...at(1.4)) - w.heightAt(...at(-1.4))) > MAX_STEP) continue;
        bestCost = far + room.cost;
        best = { x, z, yaw };
      }
  return best;
}
