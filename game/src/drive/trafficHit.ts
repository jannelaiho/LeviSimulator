/**
 * When NPC traffic counts as running the player over (src/drive/impacts.ts). Pure, so tests/traffic-hit-unit.mjs
 * can check it without a scene.
 */

/** The same vehicle never runs you over twice in a row: one that stays on top of you must not loop the knockdown. */
export const HIT_AGAIN_S = 12;
/** Seconds after getting up before any traffic can hit again, to get off the road. */
export const GETUP_GRACE_S = 2;

/** Roof height (m) above the vehicle's ground point, by traffic type (car, taxi, bus, snowmobile, plough, groomer, van). */
const TALL = [1.7, 1.7, 3.4, 1.4, 3.4, 3.2, 2.4];

/**
 * The player's feet are at the vehicle's level: the footprint test is flat, and without this a vehicle on a road
 * below a bank, or the player on a roof or in the air above one, is hit by something nowhere near them. `along`
 * is how far ahead of (or behind) the vehicle's ground point the player stands: on a slope the ground there is
 * lower or higher, so the band widens with it (half a metre per metre, a 50 % grade).
 */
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
