import * as THREE from "three";
import { rng } from "../../world/util";
import { sprig } from "./closeBough";
import { type Ring, TUFTS, trunk } from "./pines";
import { treeStrokes } from "./treeStrokes";

const c = (hex: string) => new THREE.Color(hex);
const DEEP = c("#22342f");
const NEEDLE = c("#37503f");
const LIT = c("#6d8258");
const SNOW = c("#e6e7df");
const BLUE = c("#b9cbd0");
const PLATE = c("#5b4d45");
const CRACK = c("#352c2a");
const FLAKE = c("#927a69");
const FLAME = c("#a26a45");
const DEAD = c("#8d857a");

const mixed = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, t);

const SIDES = 8;
const STEM: Ring[] = [
  [0, 0, 0, 0.026, PLATE],
  [0.36, 0.012, -0.004, 0.019, mixed(PLATE, FLAME, 0.45)],
  [0.66, -0.004, 0.008, 0.013, FLAME],
  [0.93, 0.012, 0, 0, FLAME],
];

function stemAt(y: number): readonly [x: number, z: number, radius: number] {
  let k = 0;
  while (k < STEM.length - 2 && y > STEM[k + 1][0]) k++;
  const lo = STEM[k],
    hi = STEM[k + 1];
  const f = (y - lo[0]) / (hi[0] - lo[0]);
  return [lo[1] + (hi[1] - lo[1]) * f, lo[2] + (hi[2] - lo[2]) * f, lo[3] + (hi[3] - lo[3]) * f];
}

/** The near pine again, with its needles in bunches on bent limbs and its bark in plates. The tufts keep their places. */
export function closePine(): THREE.BufferGeometry {
  const s = treeStrokes();
  const r = rng(161);
  // the wind and lean bend each point by its height: long sides would cut the corner and leave the bark in the air
  const rings = STEM.slice(0, -1).flatMap((ring, k) =>
    Array.from({ length: 6 }, (_, j): Ring => {
      const y = ring[0] + ((STEM[k + 1][0] - ring[0]) * j) / 6;
      const [x, z, radius] = stemAt(y);
      return [y, x, z, radius, mixed(ring[4], STEM[k + 1][4], j / 6)];
    }),
  );
  trunk(s, [...rings, STEM[STEM.length - 1]], SIDES);
  for (let k = 0; k < 120; k++) {
    const y = 0.008 + 0.5 * (k / 120) ** 1.2;
    const [x, z, rad] = stemAt(y);
    // flat on one of the stem's sides, or it would stand off the bark
    const a = (((k * 3) % SIDES) + 0.5) * ((Math.PI * 2) / SIDES);
    const flat = rad * Math.cos(Math.PI / SIDES) * 1.01;
    const across = (r() - 0.5) * 0.3;
    const tall = 0.012 + r() * 0.016;
    const on = (side: number, up: number) => {
      const w = (across + side) * rad;
      return [x + Math.cos(a) * flat - Math.sin(a) * w, y + up, z + Math.sin(a) * flat + Math.cos(a) * w];
    };
    const tone = mixed(k % 2 ? CRACK : FLAKE, FLAME, y * 0.7);
    const w = 0.1 + r() * 0.13;
    s.tri(on(w, 0), on(-w, tall * 0.2), on(-w * 0.3, tall), tone, tone, tone, 0.1);
  }
  for (const [y, a] of [
    [0.29, 2.2],
    [0.35, 4.9],
    [0.39, 1.1],
  ]) {
    const x = Math.cos(a),
      z = Math.sin(a);
    sprig(s.tri, [x * 0.012, y, z * 0.012], [x * 0.075, y + 0.012, z * 0.075], 0.004, PLATE, DEAD, 0.004);
  }
  for (const [y, a, out, half, thick] of TUFTS) {
    const ox = Math.cos(a) * out,
      oz = Math.sin(a) * out;
    const [sx, sz] = stemAt(y - 0.07);
    const green = mixed(NEEDLE, DEEP, r() * 0.35);
    const heart = [ox * 0.75, y - thick * 0.25, oz * 0.75];
    sprig(s.tri, [sx, y - 0.075, sz], heart, 0.007, FLAME, PLATE, 0.006);
    const bunches = 13;
    for (let b = 0; b < bunches; b++) {
      const turn = b * 2.4 + r() * 0.5;
      const far = b === 0 ? 0 : half * (0.3 + 0.5 * Math.sqrt(b / bunches) + r() * 0.12);
      const x = ox + Math.cos(turn) * far,
        z = oz + Math.sin(turn) * far;
      const lift = thick * (0.75 - 1.05 * (far / half) ** 2 + (r() - 0.5) * 0.35);
      const foot = [x, y + lift, z];
      if (b) sprig(s.tri, heart, foot, 0.003, PLATE, FLAME, 0.003);
      const long = half * (0.36 + r() * 0.12);
      const inner = mixed(green, DEEP, 0.7);
      const needles = 26;
      for (let k = 0; k < needles; k++) {
        const w = k * 2.4 + r() * 0.6;
        const up = 0.95 - 1.35 * (k / needles) + (r() - 0.5) * 0.25;
        const flat = Math.sqrt(Math.max(0.05, 1 - up * up));
        const l = long * (0.75 + r() * 0.45);
        const cw = Math.cos(w),
          sw = Math.sin(w);
        const tip = [x + cw * l * flat, foot[1] + l * up * 0.7, z + sw * l * flat];
        const p = [x + cw * l * 0.12 - sw * l * 0.13, foot[1] + l * up * 0.12, z + sw * l * 0.12 + cw * l * 0.13],
          q = [x + cw * l * 0.12 + sw * l * 0.13, foot[1] + l * up * 0.12, z + sw * l * 0.12 - cw * l * 0.13];
        const end = mixed(green, LIT, Math.max(0, 0.35 + up * 0.5) * (0.4 + r() * 0.7));
        s.tri(p, tip, q, inner, end, inner, 0.45);
        s.tri(q, tip, p, DEEP, inner, DEEP, 0.1);
      }
      if (r() < 0.25) continue;
      const wide = long * (0.42 + r() * 0.25);
      const peak = [x, foot[1] + long * 0.5, z];
      const rim = Array.from({ length: 6 }, (_, k) => {
        const w = turn + (k / 6) * Math.PI * 2;
        const d = wide * (0.7 + r() * 0.6);
        return [x + Math.cos(w) * d, foot[1] + long * (0.24 + r() * 0.08), z + Math.sin(w) * d];
      });
      for (let k = 0; k < 6; k++) s.tri(rim[(k + 1) % 6], rim[k], peak, BLUE, k % 2 ? SNOW : BLUE, SNOW, 0.7);
    }
  }
  return s.done();
}
