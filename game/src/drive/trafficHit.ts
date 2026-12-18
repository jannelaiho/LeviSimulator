/** The same vehicle never runs you over twice in a row: one that stays on top of you must not loop the knockdown. */
export const HIT_AGAIN_S = 12;
/** Seconds after getting up before any traffic can hit again, to get off the road. */
export const GETUP_GRACE_S = 2;

const TALL = [1.7, 1.7, 3.4, 1.4, 3.4, 3.2, 2.4];

export function levelWithVehicle(py: number, cy: number, type: number, along = 0): boolean {
  if (!Number.isFinite(py) || !Number.isFinite(cy)) return true;
  const slope = 0.5 * Math.abs(along);
  return py > cy - 1 - slope && py < cy + (TALL[type] ?? 2) + slope;
}

/** Already lying in the snow (a ski crash or a knockdown): traffic does not hit a body that is down. */
export function playerDown(mode: string, downT: number): boolean {
  return mode === "crashed" || downT > 0;
}

/** May this vehicle hit now? `last` is when it last ran the player over (undefined: never). */
export function mayHitAgain(last: number | undefined, now: number): boolean {
  return last === undefined || now - last >= HIT_AGAIN_S;
}
