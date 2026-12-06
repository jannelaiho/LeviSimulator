// Facade relief for town buildings: window casings, sills and drip caps (with snow), floor belts,
// plinths, corner boards and log-cabin corner notches. Everything is emitted as plain quads in
// wall-local coordinates into the chunked detail MeshBuilders (merged, vertex-coloured, no textures).
//
// Wall frame: s along the wall (a -> b), y absolute height, d outwards from the wall plane.
import * as THREE from "three";
import type { MeshBuilder } from "./mesh";

export class WallFrame {
  ax = 0;
  az = 0;
  ux = 1;
  uz = 0;
  nx = 0;
  nz = 1;
  len = 0;
  set(ax: number, az: number, bx: number, bz: number): this {
    const len = Math.hypot(bx - ax, bz - az) || 1;
    this.ax = ax;
    this.az = az;
    this.len = len;
    this.ux = (bx - ax) / len;
    this.uz = (bz - az) / len;
    this.nx = -this.uz;
    this.nz = this.ux;
    return this;
  }
  /** world position of wall-local (s, y, d), written into `o` */
  P(s: number, y: number, d: number, o: number[]): number[] {
    o[0] = this.ax + this.ux * s + this.nx * d;
    o[1] = y;
    o[2] = this.az + this.uz * s + this.nz * d;
    return o;
  }
}

const _a = [0, 0, 0],
  _b = [0, 0, 0],
  _c = [0, 0, 0],
  _d = [0, 0, 0];

/** One indexed quad (4 verts, 2 tris) with a flat normal `n`; winding made to face `n`. */
export function quadN(B: MeshBuilder, a: number[], b: number[], c: number[], d: number[], col: THREE.Color, n: number[]): void {
  const base = B.pos.length / 3;
  B.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
  for (let i = 0; i < 4; i++) {
    B.nor.push(n[0], n[1], n[2]);
    B.col.push(col.r, col.g, col.b);
  }
  if (B.withUv) B.uv.push(0, 0, 0, 0, 0, 0, 0, 0);
  if (B.withExtra) for (let i = 0; i < 16; i++) B.extra.push(0);
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    uz = b[2] - a[2];
  const vx = c[0] - a[0],
    vy = c[1] - a[1],
    vz = c[2] - a[2];
  const fx = uy * vz - uz * vy,
    fy = uz * vx - ux * vz,
    fz = ux * vy - uy * vx;
  if (fx * n[0] + fy * n[1] + fz * n[2] >= 0) B.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  else B.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

const _n = [0, 0, 0];
/**
 * Extrude a polyline profile given in the wall's (d, y) plane along s from s0 to s1. Profile points go
 * counter-clockwise seen from +s (d right, y up), so each segment's outward normal is (dy, -dd).
 * `cols[i]` colours segment i. `caps`: 1 = cap at s0, 2 = cap at s1, 3 = both (the profile is closed
 * for the cap and fanned from point 0, so keep it convex). Segments before `from` are not drawn (they
 * still close the caps).
 */
export function extrude(
  B: MeshBuilder,
  F: WallFrame,
  s0: number,
  s1: number,
  prof: number[],
  cols: THREE.Color | THREE.Color[],
  caps = 0,
  capCol?: THREE.Color,
  from = 0,
): void {
  const n = prof.length / 2;
  for (let i = from; i < n - 1; i++) {
    const d0 = prof[i * 2],
      y0 = prof[i * 2 + 1],
      d1 = prof[i * 2 + 2],
      y1 = prof[i * 2 + 3];
    let nd = y1 - y0,
      ny = -(d1 - d0);
    const l = Math.hypot(nd, ny) || 1;
    nd /= l;
    ny /= l;
    _n[0] = F.nx * nd;
    _n[1] = ny;
    _n[2] = F.nz * nd;
    const col = Array.isArray(cols) ? cols[Math.min(i, cols.length - 1)] : cols;
    quadN(B, F.P(s0, y0, d0, _a), F.P(s1, y0, d0, _b), F.P(s1, y1, d1, _c), F.P(s0, y1, d1, _d), col, _n);
  }
  if (!caps) return;
  const cc = capCol ?? (Array.isArray(cols) ? cols[0] : cols);
  for (const [s, bit, sg] of [
    [s0, 1, -1],
    [s1, 2, 1],
  ] as const) {
    if (!(caps & bit)) continue;
    _n[0] = F.ux * sg;
    _n[1] = 0;
    _n[2] = F.uz * sg;
    const m = prof[0] === prof[(n - 1) * 2] && prof[1] === prof[(n - 1) * 2 + 1] ? n - 2 : n - 1; // closed loop: skip the repeat
    for (let i = 1; i < m; i++) {
      // a degenerate quad (two identical points) = triangle; keeps quadN as the only emitter
      F.P(s, prof[1], prof[0], _a);
      F.P(s, prof[i * 2 + 1], prof[i * 2], _b);
      F.P(s, prof[i * 2 + 3], prof[i * 2 + 2], _c);
      triN(B, _a, _b, _c, cc, _n);
    }
  }
}

function triN(B: MeshBuilder, a: number[], b: number[], c: number[], col: THREE.Color, n: number[]): void {
  const base = B.pos.length / 3;
  B.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  for (let i = 0; i < 3; i++) {
    B.nor.push(n[0], n[1], n[2]);
    B.col.push(col.r, col.g, col.b);
  }
  if (B.withUv) B.uv.push(0, 0, 0, 0, 0, 0);
  if (B.withExtra) for (let i = 0; i < 12; i++) B.extra.push(0);
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    uz = b[2] - a[2];
  const vx = c[0] - a[0],
    vy = c[1] - a[1],
    vz = c[2] - a[2];
  const fx = uy * vz - uz * vy,
    fy = uz * vx - ux * vz,
    fz = ux * vy - uy * vx;
  if (fx * n[0] + fy * n[1] + fz * n[2] >= 0) B.idx.push(base, base + 1, base + 2);
  else B.idx.push(base, base + 2, base + 1);
}

/** Flat board on the wall: front face plus side faces (`sides`: 1 = at s0, 2 = at s1). */
export function board(B: MeshBuilder, F: WallFrame, s0: number, s1: number, y0: number, y1: number, dep: number, col: THREE.Color, sides = 3): void {
  _n[0] = F.nx;
  _n[1] = 0;
  _n[2] = F.nz;
  quadN(B, F.P(s0, y0, dep, _a), F.P(s1, y0, dep, _b), F.P(s1, y1, dep, _c), F.P(s0, y1, dep, _d), col, _n);
  for (const [s, sg, bit] of [
    [s0, -1, 1],
    [s1, 1, 2],
  ] as const) {
    if (!(sides & bit)) continue;
    _n[0] = F.ux * sg;
    _n[1] = 0;
    _n[2] = F.uz * sg;
    quadN(B, F.P(s, y0, 0, _a), F.P(s, y0, dep, _b), F.P(s, y1, dep, _c), F.P(s, y1, 0, _d), col, _n);
  }
}

export const SNOW_TOP = new THREE.Color("#eef3fa");
export const SNOW_SIDE = new THREE.Color("#d5deea");
const snowCols = [SNOW_SIDE, SNOW_SIDE, SNOW_TOP];

/** Snow cushion on a ledge of depth `dep` at height y: a front face and a top sloping back to the wall. */
export function snowLedge(B: MeshBuilder, F: WallFrame, s0: number, s1: number, y: number, dep: number, th: number, caps = 0): void {
  extrude(B, F, s0, s1, [0, y, dep + 0.02, y, dep + 0.015, y + th * 0.5, 0, y + th], snowCols, caps, SNOW_SIDE, 1);
}

/**
 * Window kit around a glass rectangle (casings, sill with snow, drip cap with snow): ~34 triangles.
 * gx0..gx1 along the wall, gy0..gy1 absolute heights.
 */
export function windowKit(B: MeshBuilder, F: WallFrame, gx0: number, gx1: number, gy0: number, gy1: number, trim: THREE.Color, sill: THREE.Color): void {
  const f = 0.12,
    dep = 0.05;
  // jambs (front + outer side face)
  board(B, F, gx0 - f, gx0, gy0 - 0.02, gy1 + f, dep, trim, 1);
  board(B, F, gx1, gx1 + f, gy0 - 0.02, gy1 + f, dep, trim, 2);
  // head casing (soffit over the glass + front) and a drip cap (underside + front) under a snow line
  const hy = gy1 + f;
  extrude(B, F, gx0, gx1, [0, gy1, dep, gy1, dep, hy], trim, 0);
  extrude(B, F, gx0 - f - 0.04, gx1 + f + 0.04, [0, hy, 0.085, hy, 0.085, hy + 0.06], trim, 0);
  snowLedge(B, F, gx0 - f - 0.04, gx1 + f + 0.04, hy + 0.06, 0.085, 0.05);
  // sill poking out past the casings, with a snow cushion
  const sy = gy0 - 0.04,
    sb = sy - 0.08;
  extrude(B, F, gx0 - f - 0.07, gx1 + f + 0.07, [0, sb, 0.16, sb, 0.16, sy], sill, 3, sill);
  snowLedge(B, F, gx0 - f - 0.06, gx1 + f + 0.06, sy, 0.16, 0.08, 3);
}

/** Horizontal ledge (floor belt / plinth top): profile out to `dep`, from y0 to y1, snow on top. */
export function ledge(B: MeshBuilder, F: WallFrame, s0: number, s1: number, y0: number, y1: number, dep: number, col: THREE.Color, snow: boolean): void {
  extrude(B, F, s0, s1, [0, y0, dep, y0 + Math.min(0.03, (y1 - y0) * 0.3), dep, y1, 0, y1 + 0.001], [col, col, snow ? SNOW_SIDE : col], 0);
  if (snow) snowLedge(B, F, s0, s1, y1, dep, 0.05);
}

/** Log end sticking out past a cabin corner: hexagonal prism along s, end grain cap at the outer end. */
const HEX: number[] = [];
for (let i = 0; i <= 6; i++) {
  const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
  HEX.push(Math.cos(a), Math.sin(a));
}
export function logEnd(B: MeshBuilder, F: WallFrame, sIn: number, sOut: number, y: number, dc: number, r: number, side: THREE.Color, grain: THREE.Color): void {
  const prof: number[] = [];
  for (let i = 0; i <= 6; i++) prof.push(dc + HEX[i * 2] * r, y + HEX[i * 2 + 1] * r * 0.92);
  extrude(B, F, Math.min(sIn, sOut), Math.max(sIn, sOut), prof, side, sOut > sIn ? 2 : 1, grain);
}
