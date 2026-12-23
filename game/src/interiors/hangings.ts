import * as THREE from "three";
import type { GeoBag, Vec3 } from "./geo";

type Corner = readonly [spot: Vec3, normal: Vec3];
type Pair = readonly [number, number];

const RIM = 0.187;
const HALF = 0.024;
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

/** Flat pieces seen from both sides, each an outline (x, y; anticlockwise) and how far its two faces stand from the middle. Lit as if they were not turned by `twist`. */
function sheets(pieces: readonly (readonly [readonly Pair[], number])[], twist: number): THREE.BufferGeometry {
  const corners: Corner[] = [];
  const faces: number[] = [];
  for (const [outline, out] of pieces)
    for (const side of [1, -1]) {
      const at = corners.length;
      for (const [x, y] of outline)
        corners.push([
          [x, y, side * out],
          [-Math.sin(twist) * side, 0, Math.cos(twist) * side],
        ]);
      for (let i = 1; i < outline.length - 1; i++) faces.push(at, at + (side > 0 ? i : i + 1), at + (side > 0 ? i + 1 : i));
    }
  return mesh(corners, faces);
}

/** A necktie hanging down from its knot at `y`, `long` metres of it, turned a little about its own length by `twist` so that a row of them shows from its end too. */
export function necktie(b: GeoBag, x: number, y: number, z: number, long: number, lean: number, twist: number, silk: string, stripe?: string): void {
  const HALF_WIDE = 0.0425;
  const [cos, sin] = [Math.cos(lean), Math.sin(lean)];
  const hung = (across: number, down: number): Pair => {
    const from = long / 2 - down;
    return [across * cos - from * sin, across * sin + from * cos - long / 2 - 0.07];
  };
  const knot: Pair[] = [
    [-0.02, -0.07],
    [0.02, -0.07],
    [0.0275, 0],
    [-0.0275, 0],
  ];
  const blade = [hung(-HALF_WIDE, 0), hung(-HALF_WIDE, long), hung(0, long + 0.05), hung(HALF_WIDE, long), hung(HALF_WIDE, 0)];
  b.geo(
    sheets(
      [
        [knot, 0.017],
        [blade, 0.007],
      ],
      twist,
    ),
    x,
    y,
    z,
    silk,
    "solid",
    twist,
  );
  if (!stripe) return;
  const band = (k: number): [Pair[], number] => {
    const at = long * k;
    return [[hung(-HALF_WIDE, at + 0.006), hung(-HALF_WIDE, at + 0.04), hung(HALF_WIDE, at - 0.006), hung(HALF_WIDE, at - 0.04)], 0.0095];
  };
  b.geo(sheets([0.3, 0.55, 0.8].map(band), twist), x, y, z, stripe, "solid", twist);
}
