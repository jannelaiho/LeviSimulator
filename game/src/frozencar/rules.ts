export interface StallCar {
  id: number;
  kind: string;
  x: number;
  z: number;
}

export const STALL_TEMP = -22;
export const FIRST: [number, number] = [90, 180];
export const GAP: [number, number] = [240, 480];
export const REACH = 4;
export const CABLE_REACH = 11;
export const PUSHES = 6;
export const PICK_MIN = 40;
export const PICK_MAX = 260;
export const GIVE_UP = 450;
export const PATIENCE = 600;

const CARS = new Set(["car", "van", "pickup"]);
export const canStall = (kind: string): boolean => CARS.has(kind);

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

export const cablesReach = (car: { x: number; z: number }, vx: number, vz: number): boolean => Math.hypot(car.x - vx, car.z - vz) <= CABLE_REACH;

export const thanks = (jump: boolean, r: number): number => (jump ? 30 : 20) + Math.floor(r * 4) * 5;

export const MOVED = 3;

export function carClaimed(listed: boolean, hasVehicle: boolean, entered: boolean, movedM: number): boolean {
  if (hasVehicle) return entered || movedM > MOVED;
  return listed;
}
