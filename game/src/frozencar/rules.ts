/**
 * Rules of the frozen car: on a very cold day a tourist's parked car will not start. The player jump-starts it with
 * the cables from the glovebox of a car of their own standing nearby, or pushes it. Plain numbers, no three.js.
 */
export interface StallCar {
  id: number;
  kind: string;
  x: number;
  z: number;
}

/** below this temperature (°C) a parked car may stall */
export const STALL_TEMP = -22;
/** seconds of eligible time before the first stall, and between two */
export const FIRST: [number, number] = [90, 180];
export const GAP: [number, number] = [240, 480];
/** how close the player must be to the car to push or connect the cables */
export const REACH = 4;
/** how close the player's own car must stand for the cables to reach */
export const CABLE_REACH = 11;
export const PUSHES = 6;
/** the stalled car is picked this far from the player, and let go when they are further than GIVE_UP */
export const PICK_MIN = 40;
export const PICK_MAX = 260;
export const GIVE_UP = 450;
/** seconds a stall waits for help before the tourists call a tow truck */
export const PATIENCE = 600;

const CARS = new Set(["car", "van", "pickup"]);
/** a parked car with an engine, not a sled or a pile of snow */
export const canStall = (kind: string): boolean => CARS.has(kind);

/** The parked car to stall: a random one, between PICK_MIN and PICK_MAX metres from the player, outside `skip`. */
export function pickStalled(cars: readonly StallCar[], px: number, pz: number, r: number, skip?: ReadonlySet<number>): StallCar | null {
  let n = 0;
  for (const c of cars) if (ok(c, px, pz, skip)) n++;
  if (!n) return null;
  let k = Math.min(n - 1, Math.floor(r * n));
  for (const c of cars) if (ok(c, px, pz, skip) && k-- === 0) return c;
  return null;
}

function ok(c: StallCar, px: number, pz: number, skip?: ReadonlySet<number>): boolean {
  if (!canStall(c.kind) || skip?.has(c.id)) return false;
  const d = Math.hypot(c.x - px, c.z - pz);
  return d >= PICK_MIN && d <= PICK_MAX;
}

/** Whether a car of the player's at (vx, vz) is close enough to the stalled car for the cables. */
export const cablesReach = (car: { x: number; z: number }, vx: number, vz: number): boolean => Math.hypot(car.x - vx, car.z - vz) <= CABLE_REACH;

/** What the tourists give: more for the quick jump-start than for a sweaty push. r is 0..1. */
export const thanks = (jump: boolean, r: number): number => (jump ? 30 : 20) + Math.floor(r * 4) * 5;

/** metres a shoved stalled car may move before it counts as taken */
export const MOVED = 3;

/**
 * Whether somebody has made the stalled car theirs. Waking a parked car into a vehicle also lists it as taken, which
 * the player's own car driving up for the cables does, so the list alone says nothing: a vehicle still standing at
 * its spot, never entered, is still the stalled car. Listed with no vehicle left means it was driven off or removed.
 */
export function carClaimed(listed: boolean, vehicle: { entered: boolean; movedM: number } | null): boolean {
  if (vehicle) return vehicle.entered || vehicle.movedM > MOVED;
  return listed;
}
