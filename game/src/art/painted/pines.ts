import * as THREE from "three";
import { rng } from "../../world/util";
import { treeStrokes } from "./treeStrokes";

const c = (hex: string) => new THREE.Color(hex);
const DEEP = c("#22342f");
const NEEDLE = c("#37503f");
const LIT = c("#5b7150");
const SNOW = c("#e6e7df");
const BLUE = c("#b9cbd0");
const PLATE = c("#5b4d45");
const FLAME = c("#a26a45");
const DEAD = c("#8d857a");
const BIRCH = c("#dcdad0");
const BIRCH_SHADE = c("#a9adaa");
const SCAR = c("#3c3634");
const LIMB = c("#4c4342");
const TWIG = c("#6d6462");
const RIME = c("#9d9d99");

type Strokes = ReturnType<typeof treeStrokes>;
export type Ring = [y: number, x: number, z: number, radius: number, color: THREE.Color];

export function trunk({ tri }: Strokes, rings: Ring[], sides: number): void {
  const at = ([y, x, z, r]: Ring, s: number) => {
    const a = (s / sides) * Math.PI * 2;
    return [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
  };
  for (let k = 0; k + 1 < rings.length; k++) {
    const lo = rings[k],
      hi = rings[k + 1];
    for (let s = 0; s < sides; s++) {
      tri(at(lo, s + 1), at(lo, s), at(hi, s), lo[4], lo[4], hi[4], 0.1);
      if (hi[3] > 0) tri(at(lo, s + 1), at(hi, s), at(hi, s + 1), lo[4], hi[4], hi[4], 0.1);
    }
  }
}

const mixed = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, t);

/** Height, direction, reach along it, half width and thickness of each tuft of needles. */
export const TUFTS: readonly (readonly number[])[] = [
  [0.44, 0.4, 0.14, 0.099, 0.055],
  [0.53, 3.5, 0.135, 0.116, 0.061],
  [0.6, 1.4, 0.11, 0.133, 0.067],
  [0.65, 5.1, 0.11, 0.128, 0.067],
  [0.7, 2.9, 0.09, 0.133, 0.073],
  [0.76, 0.6, 0.07, 0.133, 0.073],
  [0.81, 4.2, 0.06, 0.128, 0.073],
  [0.87, 1.9, 0.04, 0.116, 0.073],
  [0.93, 5.5, 0.012, 0.093, 0.073],
];
const FAR_TUFTS: readonly (readonly number[])[] = [
  [0.49, 3.3, 0.1, 0.14, 0.1],
  [0.6, 0.5, 0.07, 0.17, 0.13],
  [0.69, 4.4, 0.04, 0.17, 0.14],
  [0.78, 2.0, 0.03, 0.15, 0.14],
  [0.87, 0, 0, 0.12, 0.13],
];

/** A fell pine: a scaly foot, a flame-coloured stem, and needles in a few ragged tufts that reach up for light. Unit height. */
export function paintedPine(lod: number): THREE.BufferGeometry {
  const far = lod === 1;
  const s = treeStrokes();
  const r = rng(61);
  if (far)
    trunk(
      s,
      [
        [0, 0, 0, 0.024, PLATE],
        [0.93, 0.01, 0, 0, FLAME],
      ],
      3,
    );
  else
    trunk(
      s,
      [
        [0, 0, 0, 0.026, PLATE],
        [0.36, 0.012, -0.004, 0.019, mixed(PLATE, FLAME, 0.45)],
        [0.66, -0.004, 0.008, 0.013, FLAME],
        [0.93, 0.012, 0, 0, FLAME],
      ],
      4,
    );
  if (!far)
    for (const [y, a] of [
      [0.29, 2.2],
      [0.35, 4.9],
      [0.39, 1.1],
    ]) {
      const x = Math.cos(a),
        z = Math.sin(a);
      s.tri([x * 0.012, y - 0.004, z * 0.012], [x * 0.012, y + 0.008, z * 0.012], [x * 0.075, y + 0.012, z * 0.075], PLATE, PLATE, DEAD, 0.5);
      s.tri([x * 0.012, y + 0.008, z * 0.012], [x * 0.012, y - 0.004, z * 0.012], [x * 0.075, y + 0.012, z * 0.075], PLATE, PLATE, DEAD, 0.5);
    }
  for (const [y, a, out, half, thick] of far ? FAR_TUFTS : TUFTS) {
    const ox = Math.cos(a) * out,
      oz = Math.sin(a) * out;
    const rim = far ? 6 : 8;
    const turn = r() * 6;
    const green = mixed(NEEDLE, r() < 0.5 ? DEEP : LIT, r() * 0.45);
    const edge = Array.from({ length: rim }, (_, k) => {
      const b = turn + ((k + (r() - 0.5) * 0.6) / rim) * Math.PI * 2;
      const tip = k % 2 === 0;
      const wide = half * (tip ? 1 + r() * 0.3 : 0.7 + r() * 0.15);
      const lean = Math.cos(b - a) * thick * 0.35;
      return [ox + Math.cos(b) * wide, y + lean + thick * (tip ? r() * 0.7 - 0.55 : (far ? -0.1 : 0.25) + r() * 0.2), oz + Math.sin(b) * wide];
    });
    const crown = [ox + (r() - 0.5) * half * 0.5, y + thick, oz + (r() - 0.5) * half * 0.5];
    const belly = [ox * 0.8, y - thick * 0.35, oz * 0.8];
    const tones = edge.map((_, k) => (k % 2 ? mixed(green, DEEP, 0.4) : mixed(green, LIT, 0.3 + r() * 0.5)));
    for (let k = 0; k < rim; k++) {
      const n = (k + 1) % rim;
      s.tri(edge[n], edge[k], crown, tones[n], tones[k], far ? mixed(green, SNOW, 0.4) : mixed(green, LIT, 0.3), 0.5);
      if (!far) s.tri(edge[k], edge[n], belly, green, green, DEEP, 0.15);
    }
    if (far) continue;
    s.tri([0.008, y - 0.068, -0.008], [0, y - 0.06, 0], belly, FLAME, FLAME, PLATE, 0.3);
    const load = [0, 1, 2].map((k) => {
      const b = turn + k * 2.1 + r() * 0.8;
      const w = half * (0.5 + r() * 0.4);
      return [crown[0] + Math.cos(b) * w, crown[1] + thick * (0.16 - 0.55 * (w / half)), crown[2] + Math.sin(b) * w];
    });
    const peak = [crown[0], crown[1] + thick * 0.34, crown[2]];
    for (let k = 0; k < 3; k++) s.tri(load[(k + 1) % 3], load[k], peak, BLUE, k % 2 ? SNOW : BLUE, SNOW, 0.7);
  }
  return s.done();
}

/** A bare winter birch: white stem, and twigs laid on with a nearly dry brush. Unit height. */
export function paintedBirch(lod: number): THREE.BufferGeometry {
  const s = treeStrokes();
  const r = rng(83);
  if (lod === 1) {
    trunk(
      s,
      [
        [0, 0, 0, 0.022, BIRCH_SHADE],
        [0.8, 0.01, 0, 0, BIRCH],
      ],
      3,
    );
    for (let k = 0; k < 4; k++) {
      const a = k * 1.9 + r() * 0.6,
        b = a + 1 + r() * 0.6;
      const reach = 0.19 - k * 0.02;
      const foot = [0, 0.24 + k * 0.1, 0],
        p = [Math.cos(a) * reach, [0.7, 0.52, 0.8, 0.62][k], Math.sin(a) * reach],
        q = [Math.cos(b) * reach * 0.35, 0.84 + k * 0.05, Math.sin(b) * reach * 0.35];
      s.tri(foot, p, q, LIMB, TWIG, TWIG, 0.4);
      s.tri(p, foot, q, TWIG, LIMB, RIME, 0.4);
    }
    return s.done();
  }
  const stem: Ring[] = [
    [0, 0, 0, 0.024, mixed(BIRCH_SHADE, SCAR, 0.45)],
    [0.13, 0.008, 0.002, 0.018, BIRCH],
    [0.48, -0.008, 0.01, 0.012, BIRCH],
    [0.92, 0.014, -0.006, 0, LIMB],
  ];
  trunk(s, stem, 4);
  const stemAt = (y: number) => {
    const k = y < 0.13 ? 0 : y < 0.48 ? 1 : 2;
    const f = (y - stem[k][0]) / (stem[k + 1][0] - stem[k][0]);
    return [stem[k][1] + (stem[k + 1][1] - stem[k][1]) * f, y, stem[k][2] + (stem[k + 1][2] - stem[k][2]) * f, stem[k][3] + (stem[k + 1][3] - stem[k][3]) * f];
  };
  for (let k = 0; k < 8; k++) {
    const y = 0.09 + k * 0.05 + r() * 0.02,
      a = k * 2.4;
    const [x, , z, rad] = stemAt(y);
    const at = (turn: number, up: number) => [x + Math.cos(a + turn) * rad * 1.06, y + up, z + Math.sin(a + turn) * rad * 1.06];
    s.tri(at(0.7, 0), at(-0.7, 0.003), at(0, 0.012 + r() * 0.01), SCAR, SCAR, SCAR, 0.1);
  }
  const twig = (from: number[], to: number[], wide: number, color: THREE.Color, tip: THREE.Color) => {
    const dx = to[0] - from[0],
      dz = to[2] - from[2],
      l = Math.hypot(dx, dz) || 1;
    const p = [from[0] - (dz / l) * wide, from[1] - wide, from[2] + (dx / l) * wide],
      q = [from[0] + (dz / l) * wide, from[1] + wide, from[2] - (dx / l) * wide];
    s.tri(p, q, to, color, color, tip, 0.45);
    s.tri(q, p, to, color, color, tip, 0.45);
  };
  const limbs = 10;
  for (let i = 0; i < limbs; i++) {
    const f = i / (limbs - 1);
    const y = 0.27 + f * 0.5;
    const a = i * 2.4 + r() * 0.5;
    const L = 0.2 * (1 - 0.62 * f) * (0.8 + r() * 0.35);
    const rise = L * (1.0 + 0.7 * f + r() * 0.4);
    const root = stemAt(y);
    const end = [root[0] + Math.cos(a) * L, y + rise, root[2] + Math.sin(a) * L];
    twig(root, end, 0.0065, LIMB, LIMB);
    const n = lod === 2 ? 6 : 10;
    for (let j = 0; j < n; j++) {
      const t = 0.22 + (j / (n - 1)) * 0.74;
      const from = [root[0] + (end[0] - root[0]) * t, y + rise * t, root[2] + (end[2] - root[2]) * t];
      const b = a + (j % 2 ? 1 : -1) * (0.3 + r() * 0.9);
      const l = 0.115 * (1.2 - 0.5 * f) * (0.7 + r() * 0.6);
      const to = [from[0] + Math.cos(b) * l * 0.8, from[1] + l * (0.05 + r() * 0.95), from[2] + Math.sin(b) * l * 0.8];
      twig(from, to, 0.0055, TWIG, r() < 0.55 ? RIME : TWIG);
    }
  }
  return s.done();
}

export function paintPineCard(x: CanvasRenderingContext2D, W: number, H: number): void {
  const r = rng(62);
  const half = W / 0.46;
  const stem = x.createLinearGradient(0, H, 0, H * 0.35);
  stem.addColorStop(0, "#5b4d45");
  stem.addColorStop(1, "#a26a45");
  x.fillStyle = stem;
  x.beginPath();
  x.moveTo(W / 2 - 5, H);
  x.lineTo(W / 2 - 2, H * 0.1);
  x.lineTo(W / 2 + 2, H * 0.1);
  x.lineTo(W / 2 + 5, H);
  x.fill();
  for (const [y, a, out, wide, thick] of TUFTS) {
    const cx = W / 2 + Math.cos(a) * out * half,
      cy = H * (1 - y),
      w = wide * half,
      h = thick * H;
    for (const [fill, dy, k] of [
      ["#22342f", h * 0.4, 1],
      ["#37503f", 0, 1.08],
      ["#4b6248", -h * 0.4, 0.8],
    ] as const) {
      x.fillStyle = fill;
      for (let j = 0; j < 7; j++) {
        x.beginPath();
        x.ellipse(cx + (r() - 0.5) * w * 1.3 * k, cy + dy + (r() - 0.5) * h * 0.6, w * 0.42 * k, h * 0.42, (r() - 0.5) * 0.7, 0, 7);
        x.fill();
      }
    }
    x.fillStyle = "#e6e7df";
    for (let j = 0; j < 3; j++) {
      x.beginPath();
      x.ellipse(cx + (r() - 0.5) * w * 0.9, cy - h * (0.75 + r() * 0.25), w * 0.36, h * 0.2, (r() - 0.5) * 0.5, 0, 7);
      x.fill();
    }
  }
}

export function paintBirchCard(x: CanvasRenderingContext2D, W: number, H: number): void {
  const r = rng(84);
  const mid = W / 2;
  x.lineCap = "round";
  const stroke = (color: string, wide: number, x0: number, y0: number, x1: number, y1: number) => {
    x.strokeStyle = color;
    x.lineWidth = wide;
    x.beginPath();
    x.moveTo(x0, y0);
    x.quadraticCurveTo((x0 + x1) / 2 + (x1 - x0) * 0.2, (y0 + y1) / 2 + 4, x1, y1);
    x.stroke();
  };
  for (let i = 0; i < 46; i++) {
    const f = i / 45;
    const y = H * (0.68 - 0.55 * f);
    const side = i % 2 ? 1 : -1;
    const w = W * 0.38 * (1 - 0.72 * f) * (0.45 + r() * 0.65);
    stroke(
      ["#6d6462", "#817b77", "#9d9d99", "#4c4342"][Math.floor(r() * 4)],
      3.5 + r() * 4,
      mid + side * w * 0.25,
      y,
      mid + side * w,
      y - H * (0.05 + 0.08 * r()),
    );
  }
  x.fillStyle = "#dcdad0";
  x.beginPath();
  x.moveTo(mid - 4.5, H);
  x.lineTo(mid - 1.5, H * 0.16);
  x.lineTo(mid + 1.5, H * 0.16);
  x.lineTo(mid + 4.5, H);
  x.fill();
  x.fillStyle = "#3c3634";
  for (let k = 0; k < 7; k++) x.fillRect(mid - 4 + (k % 2) * 3, H * (0.96 - k * 0.07), 5, 3);
}
