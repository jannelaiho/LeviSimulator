import * as THREE from "three";
import type { GeoBag, Vec3 } from "./geo";

type Corner = readonly [spot: Vec3, normal: Vec3];
type Pair = readonly [number, number];

const RIM = 0.187;
const HALF = 0.028;
const HOLE = 0.084;

function mesh(corners: readonly Corner[], faces: readonly number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      corners.flatMap(([spot]) => [...spot]),
      3,
    ),
  );
  const normals = corners.flatMap(([, normal]) => new THREE.Vector3(...normal).normalize().toArray());
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setIndex([...faces]);
  return g;
}

const spoke = (i: number, n: number): Pair => [Math.cos((i / n) * Math.PI * 2), Math.sin((i / n) * Math.PI * 2)];
const fan = (n: number): number[] => Array.from({ length: n - 2 }, (_, i) => [0, i + 1, i + 2]).flat();

/**
 * A loaf round the z axis. Its back has as many corners as its front, half a step further round, so that it looks
 * round with `n` corners a side and 4n - 4 triangles. `turn` is in corners.
 */
function loaf(n: number, turn = 0): THREE.BufferGeometry {
  const corners = [0, 1].flatMap((back) =>
    Array.from({ length: n }, (_, i): Corner => {
      const [x, y] = spoke(i + back / 2 + turn, n);
      const side = back ? -1 : 1;
      return [
        [x * RIM, y * RIM, side * HALF],
        [x, y, side * 1.6],
      ];
    }),
  );
  const rim = Array.from({ length: n }, (_, i) => {
    const next = (i + 1) % n;
    return [i, n + i, next, next, n + i, n + next];
  }).flat();
  const front = fan(n);
  return mesh(corners, [...front, ...front.map((i) => n + i).reverse(), ...rim]);
}

const endLoaf = loaf(7);
const innerLoaves = [loaf(5), loaf(5, 0.25)];
const hole = mesh(
  Array.from({ length: 8 }, (_, i): Corner => {
    const [x, y] = spoke(i, 8);
    return [
      [x * HOLE, y * HOLE, HALF + 0.003],
      [0, 0, 1],
    ];
  }),
  fan(8),
);

const CRUSTS = ["#7a4a26", "#8c5a30", "#6a3f22"];

/** Rye loaves with a hole, `count` of them close together along x from `x0`; `first` is the number of the first along the whole pole. */
export function loafRow(b: GeoBag, x0: number, y: number, z: number, step: number, count: number, first: number): void {
  const last = count - 1;
  for (let i = 0; i <= last; i++) {
    const nth = first + i;
    const yaw = Math.PI / 2 + ((nth * 5) % 3) * 0.08;
    const put = (g: THREE.BufferGeometry, paint: string, turn = 0) => b.geo(g, x0 + i * step, y, z, paint, "solid", yaw + turn);
    put(i === 0 || i === last ? endLoaf : innerLoaves[i % 2], CRUSTS[nth % CRUSTS.length]);
    if (i === 0) put(hole, "#1c100b", Math.PI);
    if (i === last) put(hole, "#1c100b");
  }
}

const TIE_HALF = 0.0425;
const TIE_THICK = 0.02;
const KNOT_THICK = 0.034;

/**
 * A necktie hanging down from its knot at `y`, `long` metres of it. It is a wedge, shut along one edge and `TIE_THICK`
 * deep along the other, `open` (1 or -1 along x), so that it shows from every side.
 */
export function necktie(b: GeoBag, x: number, y: number, z: number, long: number, lean: number, open: number, silk: string, stripe?: string): void {
  const [cos, sin] = [Math.cos(lean), Math.sin(lean)];
  const hung = (across: number, down: number): Pair => {
    const from = long / 2 - down;
    return [across * cos - from * sin, across * sin + from * cos - long / 2 - 0.05];
  };
  /** Both sides of the wedge, each given outline anticlockwise from the front with how far across each corner lies. */
  const sides = (outlines: readonly (readonly (readonly [Pair, number])[])[], thick: number, proud = 0): [Corner[], number[]] => {
    const corners: Corner[] = [];
    const faces: number[] = [];
    for (const outline of outlines)
      for (const side of [1, -1]) {
        const at = corners.length;
        for (const [[cx, cy], across] of outline)
          corners.push([
            [cx, cy, side * ((thick / 4) * (1 + (open * across) / TIE_HALF) + proud)],
            [0, 0, side],
          ]);
        const turned = fan(outline.length).map((i) => at + i);
        faces.push(...(side > 0 ? turned : turned.reverse()));
      }
    return [corners, faces];
  };
  const spot = (across: number, down: number): [Pair, number] => [hung(across, down), across];

  const blade = [spot(-TIE_HALF, 0), spot(-TIE_HALF, long + 0.02), spot(0, long + 0.07), spot(TIE_HALF, long + 0.02), spot(TIE_HALF, 0)];
  const [corners, faces] = sides([blade], TIE_THICK);
  const edge = corners.length;
  for (const down of [0, long + 0.02])
    for (const side of [1, -1])
      corners.push([
        [...hung(open * TIE_HALF, down), (side * TIE_THICK) / 2],
        [open, 0, 0],
      ]);
  const shut = [edge, edge + 2, edge + 3, edge, edge + 3, edge + 1];
  faces.push(...(open > 0 ? shut : shut.reverse()));
  const put = (g: THREE.BufferGeometry, color: string) => b.geo(g, x, y, z, color);
  put(mesh(corners, faces), silk);

  const knot: [Pair, number][] = [
    [[-0.0275, 0], -0.0275],
    [[0, -0.14], 0],
    [[0.0275, 0], 0.0275],
  ];
  put(mesh(...sides([knot], KNOT_THICK, 0.002)), silk);
  if (!stripe) return;
  const bands = [0.3, 0.55, 0.8].map((k) => {
    const at = long * k + 0.02;
    return [spot(-TIE_HALF, at + 0.006), spot(-TIE_HALF, at + 0.04), spot(TIE_HALF, at - 0.006), spot(TIE_HALF, at - 0.04)];
  });
  put(mesh(...sides(bands, TIE_THICK, 0.002)), stripe);
}
