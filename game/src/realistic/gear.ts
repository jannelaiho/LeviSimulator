import * as THREE from "three";

type Piece = [THREE.BufferGeometry, number | null, number];

function strip(rings: [number, number, number, number][], cross: (w: number, t: number) => [number, number][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const m = cross(1, 1).length;
  for (const [z, y, w, t] of rings) for (const [cx, cy] of cross(w, t)) pos.push(cx, y + cy, z);
  for (let i = 0; i < rings.length - 1; i++)
    for (let k = 0; k < m; k++) {
      const a = i * m + k;
      const b = i * m + ((k + 1) % m);
      idx.push(a, a + m, b, b, a + m, b + m);
    }
  const last = (rings.length - 1) * m;
  for (let k = 1; k < m - 1; k++) idx.push(0, k, k + 1, last, last + k + 1, last + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

const LEN = 1.72;
const FRONT = -0.98;
/** Real side cut, rocker and camber: 126 mm shovel, 82 mm waist, 110 mm tail. */
function skiRings(inset: number, lift: number, thick: number, from = 0, to = 1): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let i = 0; i <= 44; i++) {
    const u = from + ((to - from) * i) / 44;
    const z = FRONT + u * LEN;
    const waist = 0.041 + 0.022 * Math.max(0, 1 - u / 0.52) ** 1.7 + 0.014 * Math.max(0, (u - 0.52) / 0.48) ** 1.8;
    const nose = Math.sqrt(Math.min(1, u / 0.075));
    const tail = Math.sqrt(Math.min(1, (1 - u) / 0.028));
    const up = 0.105 * Math.max(0, 1 - u / 0.15) ** 2 + 0.018 * Math.max(0, (u - 0.95) / 0.05) ** 2;
    const body = 0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.05) / 0.9)));
    out.push([z, -0.1 + up + lift, Math.max(0.002, waist * nose * tail - inset), thick * body]);
  }
  return out;
}
const slab = (w: number, t: number): [number, number][] => [
  [-w, 0],
  [-w, t * 0.55],
  [-w * 0.93, t],
  [w * 0.93, t],
  [w, t * 0.55],
  [w, 0],
];

export function realSkiGeo(): Piece[] {
  const base = strip(skiRings(0, 0, 0.012), slab);
  const top = strip(skiRings(0.005, 0.0008, 0.0125), slab);
  const band = strip(skiRings(0.004, 0.0012, 0.0127, 0.13, 0.3), slab);
  const tailBand = strip(skiRings(0.004, 0.0012, 0.0127, 0.82, 0.93), slab);
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, rx = 0) =>
    new THREE.BoxGeometry(w, h, d, 1, 1, 1).rotateX(rx).translate(x, y, z).toNonIndexed();
  const y = -0.086;
  return [
    [base, 0x0c0d10, 0.35],
    [top, 0x16181d, 0.28],
    [band, null, 0.3],
    [tailBand, null, 0.3],
    [box(0, y + 0.004, -0.02, 0.05, 0.008, 0.42), 0x1a1a1c, 0.5],
    [box(0, y + 0.02, -0.215, 0.062, 0.034, 0.07), 0x101012, 0.4],
    [box(0, y + 0.034, -0.19, 0.074, 0.016, 0.035), 0xb8bcc2, 0.3],
    [box(0, y + 0.026, 0.145, 0.062, 0.044, 0.075), 0x101012, 0.4],
    [box(0, y + 0.062, 0.125, 0.056, 0.05, 0.02, -0.35), 0x26272a, 0.4],
    [box(0, y + 0.052, 0.19, 0.036, 0.014, 0.075, -0.4), 0xb8bcc2, 0.3],
  ];
}

export function realPoleGeo(): Piece[] {
  const cyl = (r0: number, r1: number, h: number, y: number, n = 14) => new THREE.CylinderGeometry(r0, r1, h, n).translate(0, y, 0).toNonIndexed();
  const grip = new THREE.LatheGeometry(
    [
      [0.0, -0.11],
      [0.012, -0.11],
      [0.0135, -0.08],
      [0.0125, -0.05],
      [0.0145, -0.03],
      [0.013, -0.01],
      [0.015, 0.015],
      [0.014, 0.035],
      [0.021, 0.052],
      [0.02, 0.064],
      [0.0, 0.07],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    16,
  ).toNonIndexed();
  const strap = new THREE.TorusGeometry(0.05, 0.0045, 4, 24)
    .scale(0.55, 1, 1)
    .rotateY(Math.PI / 2)
    .translate(0, 0.012, 0.03)
    .toNonIndexed();
  const basket = new THREE.CylinderGeometry(0.026, 0.045, 0.012, 20).translate(0, -1.06, 0).toNonIndexed();
  return [
    [cyl(0.0085, 0.0085, 0.62, -0.4), 0x9aa0a8, 0.3],
    [cyl(0.0085, 0.0055, 0.38, -0.9), 0x15161a, 0.35],
    [grip, 0x101113, 0.7],
    [strap, 0x17181b, 0.85],
    [basket, 0x121315, 0.5],
    [cyl(0.0055, 0.002, 0.05, -1.1), 0x8d9096, 0.3],
  ];
}
