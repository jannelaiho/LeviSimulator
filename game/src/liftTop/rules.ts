export interface Place {
  x: number;
  z: number;
}
export interface OtherPlayer extends Place {
  id: number;
  riding: boolean;
}

export const GAP_M = 1.8;
export const TOGETHER_M = 15;
const TOUCHING_M = 1.2;
export const BOTH_SIDES = [0, 1, -1, 2, -2, 3, -3];
export const OUTWARD = [0, 1, 2, 3, 4, 5, 6];

/**
 * Where a rider steps off. Every player works it out alone: riders who come up together take the free places
 * in the order of their ids, and a place somebody already stands on is not free.
 */
export function stepOff(
  self: number,
  top: Place,
  side: Place,
  steps: readonly number[],
  chair: Place,
  others: readonly OtherPlayer[],
  fits: (x: number, z: number) => boolean,
): Place {
  let before = 0;
  for (const o of others) if (o.riding && o.id < self && Math.hypot(o.x - chair.x, o.z - chair.z) <= TOGETHER_M) before++;
  let last = top;
  for (const k of steps) {
    const at = { x: top.x + side.x * k * GAP_M, z: top.z + side.z * k * GAP_M };
    if (k !== 0 && !fits(at.x, at.z)) continue;
    if (others.some((o) => !o.riding && Math.hypot(o.x - at.x, o.z - at.z) < TOUCHING_M)) continue;
    last = at;
    if (before-- === 0) break;
  }
  return last;
}
