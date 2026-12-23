import * as THREE from "three";
import type { treeStrokes } from "./treeStrokes";

const SHADE = new THREE.Color("#1b2b28");
const TIP = new THREE.Color("#6a8156");
const SNOW = new THREE.Color("#e6e7df");
const BLUE = new THREE.Color("#b9cbd0");

type Tri = ReturnType<typeof treeStrokes>["tri"];
type Point = number[];

const between = (a: Point, b: Point, t: number, drop: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - drop, a[2] + (b[2] - a[2]) * t];

/** One twig in needles, laid on with a single stroke: narrow, folded along its middle, light on top and dark beneath. */
export function sprig(tri: Tri, root: Point, tip: Point, wide: number, root_: THREE.Color, tip_: THREE.Color, sag: number): void {
  const dx = tip[0] - root[0],
    dz = tip[2] - root[2],
    l = Math.hypot(dx, dz) || 1;
  const ax = (-dz / l) * wide,
    az = (dx / l) * wide;
  const mid = between(root, tip, 0.45, 0);
  const l_ = [mid[0] - ax, mid[1] - sag, mid[2] - az],
    r_ = [mid[0] + ax, mid[1] - sag, mid[2] + az];
  tri(root, tip, l_, root_, tip_, root_, 0.45);
  tri(root, r_, tip, root_, root_, tip_, 0.45);
  tri(root, l_, tip, SHADE, SHADE, root_, 0.1);
  tri(root, tip, r_, SHADE, root_, SHADE, 0.1);
}

/** A bough hangs like a comb: twigs to both sides of a drooping rib, longest in the middle, and the snow lying along the rib. `at` is the bough's own surface. */
export function closeBough(
  tri: Tri,
  at: (along: number, side: number, lift?: number) => Point,
  length: number,
  half: number,
  load: number,
  push: number,
  color: THREE.Color,
  r: () => number,
): void {
  const pairs = Math.max(3, Math.min(9, Math.round(length * 60)));
  const dark = color.clone().lerp(SHADE, 0.65);
  for (let i = 0; i < pairs; i++) {
    const t = 0.12 + (i / pairs) * 0.72;
    for (const side of [-1, 1]) {
      const out = Math.sin(Math.PI * Math.min(1, 0.28 + t * 0.72)) * (0.75 + r() * 0.5);
      const tip = at(Math.min(1.04, t + 0.2 + r() * 0.12), side * out, -length * (0.05 + r() * 0.12));
      sprig(tri, at(t, side * 0.03), tip, Math.max(0.0026, half * 0.095) * (0.75 + r() * 0.6), dark, color.clone().lerp(TIP, r() * 0.85), 0.003);
    }
  }
  sprig(tri, at(0.7, 0), at(1.05, (r() - 0.5) * 0.3), Math.max(0.0028, half * 0.14), color, TIP, 0.003);
  if (!load) return;
  const lumps = 4;
  let left = at(0.1, -0.05, load * 0.5),
    right = at(0.1, 0.05, load * 0.5),
    ridge = at(0.1, 0, load);
  for (let i = 1; i <= lumps; i++) {
    const t = 0.1 + (i / lumps) * 0.68;
    const wide = i === lumps ? 0.03 : push * (0.5 + r() * 0.75);
    const l = at(t - r() * 0.04, -wide, load * 0.35),
      q = at(t + r() * 0.04, wide * (0.7 + r() * 0.5), load * 0.35),
      m = at(t, 0, load * (i === lumps ? 0.5 : 1.5 + r() * 0.7));
    tri(ridge, m, left, SNOW, SNOW, BLUE, 0.7);
    tri(m, l, left, SNOW, BLUE, BLUE, 0.7);
    tri(ridge, right, m, SNOW, BLUE, SNOW, 0.7);
    tri(m, right, q, SNOW, BLUE, BLUE, 0.7);
    left = l;
    right = q;
    ridge = m;
  }
}
