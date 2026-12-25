import type { VehicleKind } from "./driveTypes";
import type { Vec3 } from "./types";

/** Metres from where a vehicle stands to the sides, nose and tail of its drawn body (`outline-unit` compares them). */
export type Outline = readonly [half: number, front: number, back: number];

const OUTLINES: Record<Exclude<VehicleKind, "car">, Outline> = {
  taxi: [0.93, 2.38, 2.35],
  van: [0.97, 2.52, 2.47],
  police: [0.99, 2.6, 2.55],
  pickup: [0.95, 2.67, 2.65],
  snowmobile: [0.55, 1.5, 1.46],
  kicksled: [0.3, 1, 1],
  snowcat: [2.1, 3.28, 4.07],
};
/** One for each body style; a car's colour decides its style. */
const CARS: readonly Outline[] = [
  [0.88, 2.1, 2.19],
  [0.9, 2.43, 2.53],
  [0.9, 2.3, 2.38],
  [0.92, 2.3, 2.39],
  [0.97, 2.5, 2.73],
  [0.94, 2.48, 2.58],
  [0.86, 2.43, 2.53],
  [0.93, 2.3, 2.39],
];

export function carVariant(color: string): number {
  let h = 7;
  for (const ch of (color || "").toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 1000;
}

const byColor = new Map<string, Outline>();
export function outlineOf(kind: VehicleKind, color: string): Outline {
  if (kind !== "car") return OUTLINES[kind] ?? OUTLINES.taxi;
  let o = byColor.get(color);
  if (!o) byColor.set(color, (o = CARS[(carVariant(color) % (CARS.length * 3)) % CARS.length]));
  return o;
}

/** Rounds that together fill a vehicle's outline to within a few centimetres: along, to the right, radius. */
const ROW_STEP = 0.75;
const SMALLEST_CORNER_M = 0.3;
const rounds = new Map<Outline, Float32Array>();
export function roundsOf(o: Outline): Float32Array {
  const had = rounds.get(o);
  if (had) return had;
  const [half, front, back] = o;
  const out: number[] = [];
  const length = front + back - 2 * half;
  const n = Math.max(1, Math.ceil(length / (half * ROW_STEP)));
  // the ends first: they meet a wall before the middle, and big before small, so that a corner never slips past a thin fence
  out.push(front - half, 0, half, half - back, 0, half);
  for (let i = 1; i < n; i++) out.push(half - back + (length * i) / n, 0, half);
  for (let r = half / 2; ; r /= 2) {
    for (const along of [front - r, r - back]) out.push(along, r - half, r, along, half - r, r);
    if (r <= SMALLEST_CORNER_M) break;
  }
  const list = new Float32Array(out);
  rounds.set(o, list);
  return list;
}

export interface Standing {
  x: number;
  z: number;
  yaw: number;
}
/** A push off something solid: which way, how far, and where on the vehicle it was. */
export type Pushed = (nx: number, nz: number, by: number, along: number, right: number) => void;

const AT: Vec3 = { x: 0, y: 0, z: 0 };
/** `World.collide` leaves out snow forts, stalls and parked sleds for a wider circle. */
const WIDEST_ASK_M = 3;
export type Solid = (pos: Vec3, r: number) => boolean;

/** Moves a vehicle out of everything `solid` knows, by its whole outline. */
export function pushOutline(v: Standing, o: Outline, solid: Solid, pushed?: Pushed): boolean {
  const [half, front, back] = o;
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  let parts = 2;
  while (Math.hypot((front + back) / (2 * parts), half) > WIDEST_ASK_M) parts++;
  const piece = (front + back) / (2 * parts),
    reach = Math.hypot(piece, half);
  let near = false;
  for (let i = 0; i < parts && !near; i++) {
    const along = front - piece * (2 * i + 1);
    AT.x = v.x + fx * along;
    AT.z = v.z + fz * along;
    near = solid(AT, reach);
  }
  if (!near) return false;
  let hit = false;
  const list = roundsOf(o);
  for (let i = 0; i < list.length; i += 3) {
    const along = list[i],
      right = list[i + 1];
    const x = v.x + fx * along - fz * right,
      z = v.z + fz * along + fx * right;
    AT.x = x;
    AT.z = z;
    if (!solid(AT, list[i + 2])) continue;
    hit = true;
    const dx = AT.x - x,
      dz = AT.z - z,
      by = Math.hypot(dx, dz);
    if (by < 1e-6) continue;
    v.x += dx;
    v.z += dz;
    pushed?.(dx / by, dz / by, by, along, right);
  }
  return hit;
}
