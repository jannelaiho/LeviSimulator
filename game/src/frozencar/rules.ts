export interface StallCar {
  id: number;
  kind: string;
  x: number;
  z: number;
  yaw?: number;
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

export const CELLS = 9;
export const SWEEP = 2.4;
export const MAX_SPARKS = 3;
export const SPARK_COST = 5;
export const CLEAN_BONUS = 10;
export const MIN_PAY = 15;

export type Clamp = "spark" | "bolt" | "slip";

export function gaugeCell(t: number): number {
  const ph = (((t / (SWEEP / 2)) % 2) + 2) % 2;
  const pos = ph < 1 ? ph : 2 - ph;
  return Math.min(CELLS - 1, Math.floor(pos * CELLS));
}

export function clampAt(cell: number): Clamp {
  if (cell === 0 || cell === CELLS - 1) return "spark";
  return cell === (CELLS - 1) / 2 ? "bolt" : "slip";
}

export const jumpPay = (r: number, sparks: number): number => Math.max(MIN_PAY, thanks(true, r) - sparks * SPARK_COST + (sparks === 0 ? CLEAN_BONUS : 0));

export function gaugeText(cell: number): string {
  let out = "";
  for (let i = 0; i < CELLS; i++) {
    const c = clampAt(i);
    const g = c === "spark" ? "✗" : c === "bolt" ? "★" : "·";
    out += i === cell ? `[${g}]` : g;
  }
  return out;
}
