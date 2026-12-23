import * as THREE from "three";
import type { GeoBag } from "./geo";

/** A line through the hide from its neck to its rump, in metres from the seat it lies on: [z, y], front is -z. */
type Lie = readonly (readonly [number, number])[];

const OVER_BACK: Lie = [
  [0.262, 0.2],
  [0.258, 0.38],
  [0.243, 0.515],
  [0.21, 0.533],
  [0.17, 0.5],
  [0.156, 0.34],
  [0.148, 0.19],
  [0.125, 0.085],
  [0.05, 0.05],
  [-0.1, 0.05],
  [-0.215, 0.048],
  [-0.262, 0.01],
  [-0.27, -0.07],
];
const ON_BENCH: Lie = [
  [0.2, 0.05],
  [0.1, 0.05],
  [0, 0.05],
  [-0.1, 0.05],
  [-0.2, 0.048],
  [-0.262, 0.01],
  [-0.27, -0.08],
];
/** Half the width along the line, one row a hide: narrow neck, wide belly, and the legs that make the edge uneven. */
const CUTS = [
  [0.07, 0.17, 0.22, 0.2, 0.165, 0.185, 0.2, 0.17, 0.2, 0.165, 0.2, 0.225, 0.1],
  [0.13, 0.215, 0.175, 0.22, 0.19, 0.155, 0.19, 0.2, 0.17, 0.2, 0.16, 0.215, 0.15],
  [0.08, 0.15, 0.225, 0.185, 0.21, 0.17, 0.155, 0.195, 0.2, 0.155, 0.195, 0.2, 0.09],
];
const COATS = [
  ["#d8d0c0", "#83786b"],
  ["#cfc6b6", "#5f564d"],
  ["#e6e0d4", "#b3a896"],
];
const ACROSS = [-1, -0.55, 0, 0.55, 1];

function hideShape(lie: Lie, cut: readonly number[], width: number, lift: number): THREE.BufferGeometry {
  const spots: number[] = [];
  const faces: number[] = [];
  const row = ACROSS.length * 2;
  lie.forEach(([z, y], i) => {
    const [z0, y0] = lie[Math.max(0, i - 1)];
    const [z1, y1] = lie[Math.min(lie.length - 1, i + 1)];
    const run = Math.hypot(z1 - z0, y1 - y0);
    const half = cut[i] * width;
    for (const top of [1, 0])
      ACROSS.forEach((u, j) => {
        const skew = j === 0 ? 0.92 : j === ACROSS.length - 1 ? 1.04 : 1;
        const thick = lift + top * (0.004 + 0.026 * (1 - (u * width) ** 2));
        spots.push(u * half * skew, y - ((z1 - z0) / run) * thick, z + ((y1 - y0) / run) * thick);
      });
  });
  const quad = (a: number, b: number, c: number, d: number) => faces.push(a, b, c, a, c, d);
  const n = ACROSS.length;
  for (let i = 0; i < lie.length - 1; i++) {
    const at = i * row;
    for (let j = 0; j < n - 1; j++) {
      quad(at + j, at + j + 1, at + row + j + 1, at + row + j);
      quad(at + n + j, at + n + row + j, at + n + row + j + 1, at + n + j + 1);
    }
    quad(at, at + row, at + row + n, at + n);
    quad(at + n - 1, at + n * 2 - 1, at + row + n * 2 - 1, at + row + n - 1);
  }
  const end = (lie.length - 1) * row;
  for (let j = 0; j < n - 1; j++) {
    quad(j, j + n, j + n + 1, j + 1);
    quad(end + j, end + j + 1, end + j + n + 1, end + j + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

const shapes = new Map<string, readonly THREE.BufferGeometry[]>();

/** A reindeer hide, thrown over a chair's back and seat or laid on a bench. The bag's origin is 3 cm under the top of the seat. */
export function drawHide(b: GeoBag, which: number, on: "chair" | "bench" = "chair"): void {
  const k = which % CUTS.length;
  const key = on + k;
  let layers = shapes.get(key);
  if (!layers) {
    const lie = on === "chair" ? OVER_BACK : ON_BENCH;
    layers = [hideShape(lie, CUTS[k], 1, 0), hideShape(lie, [...CUTS[k]].reverse(), 0.6, 0.007)];
    shapes.set(key, layers);
  }
  layers.forEach((g, i) => b.geo(g, 0, 0, 0, COATS[k][i]));
}

/** The same chair always gets the same hide. */
export const hideAt = (x: number, z: number): number => Math.abs(Math.round(x * 7 + z * 13));
