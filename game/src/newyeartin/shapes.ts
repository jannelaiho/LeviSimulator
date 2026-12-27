import { hash01 } from "../npc/rng";

/** A stroke: how thick it is, then the points it runs through. The whole shape fits -1 to 1 each way. */
type Stroke = readonly [r: number, ...xy: number[]];

const ring = (r: number, x: number, y: number, radius: number): Stroke => {
  const xy: number[] = [];
  for (let i = 0; i <= 10; i++) xy.push(x + Math.cos((i / 5) * Math.PI) * radius, y + Math.sin((i / 5) * Math.PI) * radius);
  return [r, ...xy];
};

const star = (): Stroke[] => {
  const out: Stroke[] = [[0.24, 0, 0, 0, 0.01]];
  for (let i = 0; i < 5; i++) {
    const a = Math.PI / 2 + (i / 5) * Math.PI * 2;
    const [x, y] = [Math.cos(a), Math.sin(a)];
    out.push([0.13, x * 0.2, y * 0.2, x * 0.5, y * 0.5], [0.06, x * 0.5, y * 0.5, x * 0.95, y * 0.95]);
  }
  return out;
};

export const SHAPES = {
  reindeer: [
    [0.2, -0.3, -0.05, 0.42, -0.05],
    [0.13, -0.4, 0.05, -0.58, 0.36],
    [0.1, -0.58, 0.38, -0.86, 0.28],
    [0.045, -0.56, 0.46, -0.72, 0.72, -0.6, 0.98],
    [0.045, -0.5, 0.46, -0.28, 0.68, -0.34, 0.98],
    [0.04, -0.7, 0.68, -0.92, 0.78],
    [0.04, -0.3, 0.7, -0.08, 0.8],
    [0.06, -0.36, -0.2, -0.42, -0.9],
    [0.06, -0.2, -0.2, -0.16, -0.9],
    [0.06, 0.34, -0.2, 0.3, -0.9],
    [0.06, 0.5, -0.15, 0.58, -0.9],
    [0.06, 0.6, 0.05, 0.72, 0],
  ],
  fish: [
    [0.29, -0.25, 0, 0.1, 0],
    [0.2, -0.55, -0.02, 0.35, 0],
    [0.1, -0.75, -0.03, -0.9, -0.03],
    [0.1, 0.45, 0, 0.6, 0],
    [0.09, 0.6, 0.02, 0.88, 0.38],
    [0.09, 0.6, -0.02, 0.88, -0.38],
    [0.07, 0.1, 0.28, 0.32, 0.42],
  ],
  key: [ring(0.09, -0.52, 0, 0.33), [0.085, -0.15, 0, 0.88, 0], [0.075, 0.55, -0.05, 0.55, -0.36], [0.075, 0.84, -0.05, 0.84, -0.42]],
  froth: [],
  bottle: [
    [0.27, 0, -0.66, 0, 0],
    [0.17, 0, 0.1, 0, 0.26],
    [0.1, 0, 0.3, 0, 0.8],
    [0.14, 0, 0.86, 0, 0.88],
  ],
  gondola: [
    [0.035, -0.95, 0.92, 0.95, 0.78],
    [0.05, 0, 0.84, 0, 0.38],
    [0.1, -0.42, 0.28, 0.42, 0.28, 0.46, -0.6, -0.46, -0.6, -0.42, 0.28],
    [0.15, -0.34, -0.42, 0.34, -0.42],
    [0.05, 0, 0.25, 0, -0.4],
  ],
  heart: [
    [0.3, -0.32, 0.28, -0.3, 0.27],
    [0.3, 0.32, 0.28, 0.3, 0.27],
    [0.24, -0.34, 0.14, -0.02, -0.3],
    [0.24, 0.34, 0.14, 0.02, -0.3],
    [0.12, 0, -0.5, 0, -0.72],
  ],
  fell: [
    [0.15, -0.85, -0.55, 0.85, -0.55],
    [0.18, -0.55, -0.3, 0.55, -0.3],
    [0.18, -0.28, -0.05, 0.32, -0.05],
    [0.13, -0.05, 0.16, 0.12, 0.16],
    [0.035, 0.04, 0.25, 0.04, 0.95],
    [0.07, 0.1, 0.86, 0.36, 0.8],
    [0.06, 0.1, 0.74, 0.32, 0.72],
  ],
  star: star(),
  boot: [
    [0.22, -0.28, 0.66, -0.24, -0.2],
    [0.2, -0.22, -0.4, 0.4, -0.42],
    [0.13, 0.5, -0.45, 0.66, -0.47],
    [0.07, -0.46, -0.6, 0.86, -0.62],
    [0.045, -0.1, 0.45, 0.16, 0.5],
    [0.045, -0.1, 0.12, 0.18, 0.18],
  ],
  skis: [
    [0.065, -0.72, -0.9, 0.55, 0.72, 0.8, 0.86],
    [0.065, 0.72, -0.9, -0.55, 0.72, -0.8, 0.86],
  ],
} as const satisfies Record<string, readonly Stroke[]>;

export type ShapeId = keyof typeof SHAPES;

export interface Blob {
  x: number;
  y: number;
  z: number;
  r: number;
  /** taller or flatter than round */
  tall: number;
}

const SALT = 0x7174;
const FROTH = 38;
const DEEP = 0.55;

/**
 * The cold lump of a seed. From the front its strokes lie as drawn; in depth they are thrown about, so from any other side it is
 * a splash of metal and only the last turn of the thread shows what it is.
 */
export function lumpBlobs(shape: ShapeId, seed: number): Blob[] {
  const rnd = (i: number, k: number): number => hash01(seed + i * 131, k, SALT);
  const flip = rnd(0, 1) < 0.5 ? -1 : 1;
  const lean = (rnd(0, 2) - 0.5) * 0.3;
  const [wide, high] = [0.86 + 0.2 * rnd(0, 18), 0.86 + 0.2 * rnd(0, 19)];
  const [bendX, bendY] = [(rnd(0, 20) - 0.5) * 0.28, (rnd(0, 21) - 0.5) * 0.28];
  const out: Blob[] = [];
  let n = 1;
  const add = (x: number, y: number, z: number, r: number): void => {
    const i = n++;
    const bx = wide * (x + bendX * y * y) + (rnd(i, 3) - 0.5) * 0.05;
    const by = high * (y + bendY * x * x) + (rnd(i, 4) - 0.5) * 0.05;
    out.push({
      x: flip * (bx * Math.cos(lean) - by * Math.sin(lean)),
      y: bx * Math.sin(lean) + by * Math.cos(lean),
      z,
      r: r * (0.88 + 0.3 * rnd(i, 5)),
      tall: 0.85 + 0.35 * rnd(i, 6),
    });
  };
  if (shape === "froth")
    for (let i = 0; i < FROTH; i++) {
      const a = rnd(i, 7) * Math.PI * 2;
      const far = 0.72 * Math.sqrt(rnd(i, 8));
      add(Math.cos(a) * far * 1.15, Math.sin(a) * far * 0.8, (rnd(i, 9) - 0.5) * DEEP, 0.09 + 0.15 * rnd(i, 10) ** 2);
    }
  SHAPES[shape].forEach((stroke: Stroke, s) => {
    const [r, ...xy] = stroke;
    const z0 = (rnd(s, 11) - 0.5) * 2 * DEEP;
    const z1 = (rnd(s, 12) - 0.5) * 2 * DEEP;
    const legs = xy.length / 2 - 1;
    for (let k = 0; k < legs; k++) {
      const [x, y, tx, ty] = xy.slice(k * 2, k * 2 + 4);
      const steps = Math.max(1, Math.ceil(Math.hypot(tx - x, ty - y) / (r * 1.05)));
      for (let i = k ? 1 : 0; i <= steps; i++) {
        const u = i / steps;
        const along = (k + u) / legs;
        add(x + (tx - x) * u, y + (ty - y) * u, z0 + (z1 - z0) * along, r);
      }
    }
  });
  const body = out.length;
  const drops = 5 + Math.floor(rnd(0, 13) * 10);
  for (let i = 0; i < drops; i++) {
    const from = out[Math.floor(rnd(i, 14) * body)];
    const a = rnd(i, 15) * Math.PI * 2;
    const r = 0.03 + 0.035 * rnd(i, 16);
    const far = from.r + r * 0.7;
    out.push({ x: from.x + Math.cos(a) * far, y: from.y + Math.sin(a) * far, z: from.z + (rnd(i, 17) - 0.5) * 0.3, r, tall: 1 });
  }
  return out;
}
