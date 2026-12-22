import { type ClimbShape, type GableTop, surfaceAt } from "../sim/climbShape";

interface DrawnRoof {
  shape: ClimbShape;
  feet: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const roofs: DrawnRoof[] = [];
/** Someone hanging from the eaves or standing in the doorway is not on the roof. */
const ON_ROOF_M = 0.6;

/** An art style draws this roof lower than the game stands people on it: their feet belong at `feet`. */
export function drawRoofLower(climb: { base: number; h: number; pitch: number; rise: number; poly: number[] }, feet: number): void {
  const xs = climb.poly.filter((_, i) => i % 2 === 0),
    zs = climb.poly.filter((_, i) => i % 2 === 1);
  roofs.push({
    shape: { id: -1, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, ck: 0, ...climb },
    feet,
    minX: Math.min(...xs) - 0.1,
    maxX: Math.max(...xs) + 0.1,
    minZ: Math.min(...zs) - 0.1,
    maxZ: Math.max(...zs) + 0.1,
  });
}

export function shapeDrawnRoof(corner: readonly number[] | undefined, gable: GableTop): void {
  for (const r of roofs) if (r.shape.poly?.[0] === corner?.[0] && r.shape.poly?.[1] === corner?.[1]) r.shape.gable = gable;
}

let surface = 0;
function roofUnder(x: number, y: number, z: number): DrawnRoof | null {
  let best: DrawnRoof | null = null;
  for (let i = 0; i < roofs.length; i++) {
    const r = roofs[i];
    if ((best && r.feet <= best.feet) || y < r.feet || x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
    const top = surfaceAt(r.shape, x, z);
    if (top <= r.feet || y <= top - ON_ROOF_M) continue;
    best = r;
    surface = top;
  }
  return best;
}

/** How far below their real height to draw someone at this point. Only for the picture: never send it, save it or simulate with it. */
export function roofDrop(x: number, y: number, z: number): number {
  const r = roofUnder(x, y, z);
  return r ? surface - r.feet : 0;
}

/** The drop for someone who stands or falls on their own feet, skis or behind. */
export function feetDrop(mode: string, x: number, y: number, z: number): number {
  return mode === "walk" || mode === "ski" || mode === "crashed" ? roofDrop(x, y, z) : 0;
}

const LOW_FLIGHT_M = 2.5;
const HIGH_FLIGHT_M = 8;

/** The drop for something thrown: all of it near the roof, so it leaves the drawn hand and lands on the drawn snow, and none high above. */
export function flightDrop(x: number, y: number, z: number): number {
  const r = roofUnder(x, y, z);
  if (!r) return 0;
  const high = (y - surface - LOW_FLIGHT_M) / (HIGH_FLIGHT_M - LOW_FLIGHT_M);
  return (surface - r.feet) * (1 - Math.min(1, Math.max(0, high)));
}

/** Where to draw a thing that lies at this height. */
export function lyingAt(x: number, y: number, z: number): number {
  return roofUnder(x, y, z)?.feet ?? y;
}
