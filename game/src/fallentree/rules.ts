/**
 * Rules of the fallen tree: a storm leaves a tree across the village main road. Every press of E near it adds a unit
 * of sawing; the units of everybody in the room add up, so friends clear it faster. Plain numbers, no three.js.
 */
/** units of work that clear the tree */
export const WORK = 18;
/** metres from the trunk a player may stand and still saw it */
export const REACH = 5;
/** the trunk's length across the road, in metres */
export const TRUNK = 10;
/** seconds between two presses that count (holding E must not make a sawing machine) */
export const PRESS_GAP = 0.3;
/** presses of one's own that earn a share of the thanks: one tap while passing is not helping */
export const HELPED = 3;
/** seconds between two progress messages to the room (the relay allows about three a second for everything) */
export const SEND_GAP = 0.6;
/** seconds between reminders that the road is clear, for players who arrive after it was cleared */
export const CLEAR_REPEAT = 20;

/** Both sides' counts are lower bounds of the real total, so the larger one is the better guess. */
export const merge = (mine: number, theirs: number): number => Math.min(WORK, Math.max(mine, Math.round(theirs)));

/** Distance from (px, pz) to the trunk lying from (ax, az) to (bx, bz). */
export function trunkDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax,
    dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/** The trunk's ends across the road at (x, z), where (tx, tz) is the road's direction. */
export function trunkEnds(x: number, z: number, tx: number, tz: number): [number, number, number, number] {
  const h = TRUNK / 2;
  return [x - tz * h, z + tx * h, x + tz * h, z - tx * h];
}

/** Points along the trunk for traffic to brake for: one a car's lane can always hit, whichever way the trunk lies. */
export function blockers(x: number, z: number, tx: number, tz: number, out: number[]): void {
  const [ax, az, bx, bz] = trunkEnds(x, z, tx, tz);
  for (let i = 0; i <= 6; i++) out.push(ax + ((bx - ax) * i) / 6, az + ((bz - az) * i) / 6);
}

/** What the grateful drivers pay a helper, in whole euros; r is 0..1. */
export const fee = (r: number): number => 25 + Math.floor(r * 4) * 5;
