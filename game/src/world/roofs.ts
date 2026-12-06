// Roofs for town buildings, shaped from the real OSM footprints:
//  - footprints are simplified and squared to their dominant axis; rectilinear L/T/U/Z outlines are cut into
//    rectangles (greedy largest-first on the outline's own grid) and every rectangle gets its own roof with
//    the ridge along its long side, so wings meet as cross gables with lower ridges on narrower wings;
//  - gabled / hipped / pyramidal / skillion (lean-to) / flat-with-parapet forms, pitch from the data;
//  - small wings attached to a bigger one become lean-tos sloping away from it;
//  - terraced holiday blocks ("rivitalo") get one small cross gable per unit on the street side;
//  - irregular outlines that are not rectilinear fall back to a min-area rectangle (if they fill it) or to
//    an inset hipped roof that follows the outline.
// Snow lies on every roof (thinner on steep ones); the roof's own colour (sampled from the orthophoto by
// tools/build_buildings.py) shows on the eave edge, the verges and, on some steep metal roofs, as a bare
// strip along the eaves where the snow has slid off.
import * as THREE from "three";
import type { Pt, RoofShape } from "../types";
import { pointInPolygon, signedArea } from "./util";

export const CELL_M = 3; // one window cell = 3 x 3 m of wall
export const ATLAS = 8; // window atlas has 8 x 8 cells
export const PLAIN_UV = 0.5 / ATLAS; // centre of cell (0,0), which is always a plain wall

export const SNOW = new THREE.Color("#eef3fa");
export const SNOW_SHADE = new THREE.Color("#d5deea");
const UNDERSIDE = new THREE.Color("#2a1e16");

/** Accumulates non-indexed triangles with colour, uv and the ground height under each vertex. */
export class Builder {
  pos: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  gnd: number[] = [];
  ground = 0;
  tri(a: number[], b: number[], c: number[], color: THREE.Color, uva = [PLAIN_UV, PLAIN_UV], uvb = uva, uvc = uva): void {
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b);
    this.uv.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1]);
    this.gnd.push(this.ground, this.ground, this.ground);
  }
  quad(a: number[], b: number[], c: number[], d: number[], color: THREE.Color, uvs?: number[][]): void {
    // a-b-c-d counter-clockwise seen from the front
    if (uvs) {
      this.tri(a, b, c, color, uvs[0], uvs[1], uvs[2]);
      this.tri(a, c, d, color, uvs[0], uvs[2], uvs[3]);
    } else {
      this.tri(a, b, c, color);
      this.tri(a, c, d, color);
    }
  }
  /** Quad whose winding is flipped if needed so the face normal points along `dir`. */
  quadFacing(a: number[], b: number[], c: number[], d: number[], color: THREE.Color, dir: number[]): void {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    if (nx * dir[0] + ny * dir[1] + nz * dir[2] >= 0) this.quad(a, b, c, d, color);
    else this.quad(d, c, b, a, color);
  }
  triFacing(a: number[], b: number[], c: number[], color: THREE.Color, dir: number[]): void {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    if (nx * dir[0] + ny * dir[1] + nz * dir[2] >= 0) this.tri(a, b, c, color);
    else this.tri(a, c, b, color);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("aGround", new THREE.Float32BufferAttribute(this.gnd, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** A gable end (wall triangle) for decorations: base centre on the wall plane, along/outward directions. */
export interface GableInfo {
  x: number;
  z: number;
  y: number; // base centre (wall top)
  rise: number;
  half: number; // triangle height and half width
  ux: number;
  uz: number; // along the base
  nx: number;
  nz: number; // outward
  dormer: boolean; // small unit gable of a terraced block
}

/** What a roof reports back for decorations. */
export interface RoofInfo {
  eaves: number[][]; // [x0,y0,z0,x1,y1,z1] eave lines (for icicles / Christmas lights)
  chimneys: number[][]; // [x, roofY, z, topY]
  gables: GableInfo[];
  ridgeY: number; // highest ridge
  ridge?: number[]; // main ridge line [x0,y,z0,x1,y,z1]
}

export interface RoofStyle {
  shape: RoofShape;
  pitch: number; // degrees
  roof: THREE.Color; // roof covering
  trim: THREE.Color; // fascia / barge boards
  wall: THREE.Color; // gable triangles
  overhang: number;
  maxRise: number;
  bare: number; // m of snow-free roof along the eaves (0 = fully snow-covered)
  terrace: boolean;
  /** score of a building side for the unit gables (lower = street side), given a point and outward normal */
  sideScore?: (x: number, z: number, nx: number, nz: number) => number;
}

// ---------------------------------------------------------------- footprint analysis

interface Rect {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  i0: number;
  i1: number;
  j0: number;
  j1: number;
}

/** Drop duplicate and nearly collinear vertices. */
function simplify(pts: Pt[]): Pt[] {
  const p = pts.slice();
  for (let guard = 0; guard < 200 && p.length > 3; guard++) {
    let hit = -1;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length],
        b = p[i],
        c = p[(i + 1) % p.length];
      const ax = b[0] - a[0],
        az = b[1] - a[1],
        bx = c[0] - b[0],
        bz = c[1] - b[1];
      const l1 = Math.hypot(ax, az),
        l2 = Math.hypot(bx, bz);
      if (l1 < 0.3) {
        hit = i;
        break;
      }
      const sin = (ax * bz - az * bx) / (l1 * l2 || 1),
        cos = (ax * bx + az * bz) / (l1 * l2 || 1);
      if (Math.abs(sin) < 0.13 && cos > 0) {
        hit = i;
        break;
      }
    }
    if (hit < 0) break;
    p.splice(hit, 1);
  }
  return p;
}

/** Dominant axis of the outline (edge-length weighted, modulo 90 deg). */
function dominantAxis(pts: Pt[]): { ux: number; uz: number; rectilinear: number } {
  let sx = 0,
    sy = 0,
    per = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % pts.length];
    const l = Math.hypot(bx - ax, bz - az);
    const t = Math.atan2(bz - az, bx - ax) * 4;
    sx += Math.cos(t) * l;
    sy += Math.sin(t) * l;
    per += l;
  }
  const th = Math.atan2(sy, sx) / 4;
  const ux = Math.cos(th),
    uz = Math.sin(th);
  let ok = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % pts.length];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 1e-6) continue;
    const c = ((bx - ax) * ux + (bz - az) * uz) / l,
      s = (-(bx - ax) * uz + (bz - az) * ux) / l;
    if (Math.abs(2 * s * c) < 0.4) ok += l; // within ~12 deg of an axis
  }
  return { ux, uz, rectilinear: ok / (per || 1) };
}

/** Minimum-area rectangle over the outline's edge directions: frame + extents. */
function minRect(pts: Pt[]) {
  let best = { ux: 1, uz: 0, a0: 0, a1: 0, b0: 0, b1: 0, area: Infinity };
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % pts.length];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.5) continue;
    const ux = (bx - ax) / l,
      uz = (bz - az) / l;
    let a0 = Infinity,
      a1 = -Infinity,
      b0 = Infinity,
      b1 = -Infinity;
    for (const [x, z] of pts) {
      const a = x * ux + z * uz,
        b = -x * uz + z * ux;
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    }
    const ar = (a1 - a0) * (b1 - b0);
    if (ar < best.area) best = { ux, uz, a0, a1, b0, b1, area: ar };
  }
  return best;
}

/** Cluster sorted coordinate values (weighted) closer than tol. */
function cluster(vals: [number, number][], tol: number): number[] {
  vals.sort((p, q) => p[0] - q[0]);
  const out: number[] = [];
  let s = 0,
    w = 0,
    last = -Infinity;
  for (const [v, wt] of vals) {
    if (w > 0 && v - last > tol) {
      out.push(s / w);
      s = 0;
      w = 0;
    }
    s += v * wt;
    w += wt;
    last = v;
  }
  if (w > 0) out.push(s / w);
  return out;
}

/**
 * Cut a rectilinear outline (in its own a/b frame) into rectangles. Returns null if the outline is not a
 * clean rectilinear polygon (too many grid lines). Also returns the cell grid for adjacency queries.
 */
function decompose(ab: Pt[]): { rects: Rect[]; as: number[]; bs: number[]; filled: (i: number, j: number) => boolean } | null {
  const av: [number, number][] = [],
    bv: [number, number][] = [];
  for (let i = 0; i < ab.length; i++) {
    const [a0, b0] = ab[i],
      [a1, b1] = ab[(i + 1) % ab.length];
    const l = Math.hypot(a1 - a0, b1 - b0) + 0.01;
    if (Math.abs(a1 - a0) > Math.abs(b1 - b0)) bv.push([b0, l], [b1, l]);
    else av.push([a0, l], [a1, l]);
  }
  const as = cluster(av, 0.8),
    bs = cluster(bv, 0.8);
  const ni = as.length - 1,
    nj = bs.length - 1;
  if (ni < 1 || nj < 1 || ni > 12 || nj > 12) return null;
  const fill: boolean[] = [];
  for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) fill.push(pointInPolygon((as[i] + as[i + 1]) / 2, (bs[j] + bs[j + 1]) / 2, ab));
  const filled = (i: number, j: number) => i >= 0 && j >= 0 && i < ni && j < nj && fill[j * ni + i];
  const used = new Array(ni * nj).fill(false);
  const rects: Rect[] = [];
  for (let guard = 0; guard < 20; guard++) {
    let best: Rect | null = null,
      bestScore = 0;
    for (let j0 = 0; j0 < nj; j0++)
      for (let i0 = 0; i0 < ni; i0++) {
        if (!fill[j0 * ni + i0] || used[j0 * ni + i0]) continue;
        // grow rectangles from (i0, j0)
        let maxI = ni - 1;
        for (let j1 = j0; j1 < nj; j1++) {
          let i1 = i0;
          while (i1 <= maxI && fill[j1 * ni + i1] && !used[j1 * ni + i1]) i1++;
          maxI = Math.min(maxI, i1 - 1);
          if (maxI < i0) break;
          const w = as[maxI + 1] - as[i0],
            h = bs[j1 + 1] - bs[j0];
          const score = w * h * Math.min(1, Math.min(w, h) / 3);
          if (score > bestScore) {
            bestScore = score;
            best = { a0: as[i0], a1: as[maxI + 1], b0: bs[j0], b1: bs[j1 + 1], i0, i1: maxI, j0, j1 };
          }
        }
      }
    if (!best) break;
    for (let j = best.j0; j <= best.j1; j++) for (let i = best.i0; i <= best.i1; i++) used[j * ni + i] = true;
    rects.push(best);
  }
  if (used.some((u, k) => fill[k] && !u)) return null;
  return { rects, as, bs, filled };
}

// ---------------------------------------------------------------- roof pieces

/** Orthonormal frame: world (x, z) = a * A + b * B. */
interface Frame {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}
const P = (f: Frame, a: number, b: number, h: number) => [a * f.ax + b * f.bx, h, a * f.az + b * f.bz];

type End = "gable" | "hip" | "open";

interface Ctx {
  roof: Builder;
  walls: Builder;
  st: RoofStyle;
  info: RoofInfo;
  snowT: number;
}

/**
 * Gable / hip roof over the rectangle a0..a1 x b0..b1 with the ridge along A at y + rise. `ends` say how each
 * end is closed: gable (wall triangle + verge overhang), hip (sloped face), open (gable without overhang or
 * wall triangle: buried in another roof). `sides` turns the eave overhang per side off (dormers).
 */
function pitched(
  c: Ctx,
  f: Frame,
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  y: number,
  rise: number,
  ends: [End, End],
  opts: { o?: number; bare?: number; gableWall?: boolean; dormer?: boolean } = {},
): void {
  const { roof, walls, st } = c;
  const T = c.snowT;
  const halfW = (b1 - b0) / 2,
    bm = (b0 + b1) / 2;
  const k = rise / halfW;
  const o = opts.o ?? st.overhang,
    oe = o * 0.75;
  const eaveY = y - o * k,
    ridgeY = y + rise;
  const ea = [ends[0] === "gable" ? a0 - oe : ends[0] === "hip" ? a0 - o : a0, ends[1] === "gable" ? a1 + oe : ends[1] === "hip" ? a1 + o : a1];
  let ra0 = ends[0] === "hip" ? a0 + halfW : ea[0];
  let ra1 = ends[1] === "hip" ? a1 - halfW : ea[1];
  if (ra0 > ra1) ra0 = ra1 = (a0 + a1) / 2; // pyramid
  const up = [0, 1, 0],
    down = [0, -1, 0];
  const lift = (p: number[], h = T) => [p[0], p[1] + h, p[2]];
  const fasciaH = 0.2;
  const bare = Math.min(opts.bare ?? 0, halfW * 0.6);
  const Aout0 = [-f.ax, 0, -f.az],
    Aout1 = [f.ax, 0, f.az];

  for (const side of [-1, 1]) {
    const be = side < 0 ? b0 - o : b1 + o;
    const outB = [side * f.bx, 0, side * f.bz];
    const E0 = P(f, ea[0], be, eaveY),
      E1 = P(f, ea[1], be, eaveY);
    const R0 = P(f, ra0, bm, ridgeY),
      R1 = P(f, ra1, bm, ridgeY);
    // soffit (underside) and fascia board
    roof.quadFacing(E0, E1, R1, R0, UNDERSIDE, down);
    roof.quadFacing(lift(E0, -fasciaH), lift(E1, -fasciaH), E1, E0, st.trim, outB);
    // thin edge of the roof covering
    roof.quadFacing(E0, E1, lift(E1, 0.05), lift(E0, 0.05), st.roof, outB);
    if (bare > 0) {
      // bare covering from the eave up to the snow line, then the snow slab's front edge
      const t = bare / (halfW + o);
      const lerpA = (e: number, r: number) => e + (r - e) * t;
      const bb = be + (bm - be) * t,
        yb = eaveY + (ridgeY - eaveY) * t;
      const S0 = P(f, lerpA(ea[0], ra0), bb, yb),
        S1 = P(f, lerpA(ea[1], ra1), bb, yb);
      roof.quadFacing(lift(E0, 0.05), lift(E1, 0.05), lift(S1, 0.05), lift(S0, 0.05), st.roof, up);
      roof.quadFacing(lift(S0, 0.05), lift(S1, 0.05), lift(S1, T), lift(S0, T), SNOW_SHADE, [outB[0], 0.3, outB[2]]);
      roof.quadFacing(lift(S0, T), lift(S1, T), lift(R1, T), lift(R0, T), SNOW, up);
    } else {
      // snow overhanging the eave with a rounded cornice (two bands)
      const vb = be + side * 0.14,
        vt = be + side * 0.08;
      const yb = eaveY + T * 0.45,
        yt = eaveY + T;
      const C0 = P(f, ea[0], vb, yb),
        C1 = P(f, ea[1], vb, yb);
      const D0 = P(f, ea[0] - (ends[0] === "gable" ? 0.04 : 0), vt, yt),
        D1 = P(f, ea[1] + (ends[1] === "gable" ? 0.04 : 0), vt, yt);
      roof.quadFacing(lift(E0, 0.05), lift(E1, 0.05), C1, C0, SNOW_SHADE, outB);
      roof.quadFacing(C0, C1, D1, D0, SNOW, [outB[0], 1, outB[2]]);
      const r0 = ends[0] === "gable" ? -0.04 : 0,
        r1 = ends[1] === "gable" ? 0.04 : 0;
      roof.quadFacing(D0, D1, P(f, ra1 + r1, bm, ridgeY + T), P(f, ra0 + r0, bm, ridgeY + T), SNOW, up);
    }
    if (!opts.dormer) c.info.eaves.push([...P(f, ea[0], be - side * 0.02, eaveY - fasciaH), ...P(f, ea[1], be - side * 0.02, eaveY - fasciaH)]);
  }

  for (let e = 0; e < 2; e++) {
    const end = ends[e];
    const aEdge = ea[e],
      aWall = e ? a1 : a0;
    const out = e ? Aout1 : Aout0;
    if (end === "hip") {
      const Ea = P(f, aEdge, b0 - o, eaveY),
        Eb = P(f, aEdge, b1 + o, eaveY),
        R = P(f, e ? ra1 : ra0, bm, ridgeY);
      roof.triFacing(Ea, Eb, R, UNDERSIDE, down);
      roof.quadFacing(lift(Ea, -fasciaH), lift(Eb, -fasciaH), Eb, Ea, st.trim, out);
      roof.quadFacing(
        lift(Ea, 0.05),
        lift(Eb, 0.05),
        P(f, aEdge + (e ? 0.14 : -0.14), b1 + o, eaveY + T * 0.45),
        P(f, aEdge + (e ? 0.14 : -0.14), b0 - o, eaveY + T * 0.45),
        SNOW_SHADE,
        out,
      );
      roof.triFacing(P(f, aEdge + (e ? 0.14 : -0.14), b0 - o, eaveY + T * 0.45), P(f, aEdge + (e ? 0.14 : -0.14), b1 + o, eaveY + T * 0.45), lift(R), SNOW, up);
      if (!opts.dormer) c.info.eaves.push([...P(f, aEdge, b0 - o, eaveY - fasciaH), ...P(f, aEdge, b1 + o, eaveY - fasciaH)]);
      continue;
    }
    if (end === "open") continue;
    // verges: barge boards and the snow's side edge
    const d = e ? 0.04 : -0.04;
    for (const side of [-1, 1]) {
      const be = side < 0 ? b0 - o : b1 + o;
      const vt = be + side * 0.08;
      roof.quadFacing(P(f, aEdge, be, eaveY - fasciaH), P(f, aEdge, bm, ridgeY - fasciaH), P(f, aEdge, bm, ridgeY), P(f, aEdge, be, eaveY), st.trim, out);
      roof.quadFacing(
        P(f, aEdge, be, eaveY + 0.05),
        P(f, aEdge, bm, ridgeY + 0.05),
        P(f, aEdge + d, bm, ridgeY + T),
        P(f, aEdge + d, vt, eaveY + T),
        SNOW_SHADE,
        out,
      );
      roof.quadFacing(P(f, aEdge, be, eaveY), P(f, aEdge, bm, ridgeY), P(f, aEdge, bm, ridgeY + 0.05), P(f, aEdge, be, eaveY + 0.05), st.roof, out);
    }
    // gable triangle (double sided)
    if (opts.gableWall !== false) {
      const A = P(f, aWall, b0, y),
        B = P(f, aWall, b1, y),
        Cc = P(f, aWall, bm, ridgeY);
      walls.tri(A, B, Cc, st.wall);
      walls.tri(A, Cc, B, st.wall);
      const cx = (A[0] + B[0]) / 2,
        cz = (A[2] + B[2]) / 2;
      c.info.gables.push({ x: cx, z: cz, y, rise, half: halfW, ux: f.bx, uz: f.bz, nx: out[0], nz: out[2], dormer: !!opts.dormer });
    }
  }
  c.info.ridgeY = Math.max(c.info.ridgeY, ridgeY + T);
}

/** (looks) One extra gabled roof over a rectangle in the frame A = (ax, az) along the ridge, B = (bx, bz) across it
 * (a / b are dot products with A / B), e.g. a landmark's row of parallel gables on top of its main roof. */
export function gableSection(
  roofB: Builder,
  wallsB: Builder,
  info: RoofInfo,
  f: { ax: number; az: number; bx: number; bz: number },
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  y: number,
  rise: number,
  st: RoofStyle,
): void {
  const snowT = st.pitch > 38 ? 0.22 : st.pitch > 20 ? 0.3 : 0.4;
  pitched({ roof: roofB, walls: wallsB, st, info, snowT }, f, a0, a1, b0, b1, y, rise, ["gable", "gable"], { bare: st.bare });
}

/** Lean-to: one slope across the rectangle, high along b1 (or b0 if `highAtB0`). */
function skillion(c: Ctx, f: Frame, a0: number, a1: number, b0: number, b1: number, y: number, rise: number, highAtB0: boolean, topClamp = Infinity): void {
  const { roof, walls, st } = c;
  const T = c.snowT;
  // flip so the high side is always at b1 in a mirrored frame
  if (highAtB0) {
    f = { ax: f.ax, az: f.az, bx: -f.bx, bz: -f.bz };
    [b0, b1] = [-b1, -b0];
  }
  const w = b1 - b0;
  rise = Math.min(rise, topClamp - y);
  const k = rise / w;
  const o = st.overhang * 0.8,
    oh = 0.25,
    oe = o * 0.6;
  const h = (b: number) => y + (b - b0) * k;
  const aA = a0 - oe,
    aB = a1 + oe;
  const L0 = P(f, aA, b0 - o, h(b0 - o)),
    L1 = P(f, aB, b0 - o, h(b0 - o));
  const H0 = P(f, aA, b1 + oh, h(b1 + oh)),
    H1 = P(f, aB, b1 + oh, h(b1 + oh));
  const up = [0, 1, 0],
    down = [0, -1, 0];
  const lift = (p: number[], dy = T) => [p[0], p[1] + dy, p[2]];
  const outLow = [-f.bx, 0, -f.bz],
    outHigh = [f.bx, 0, f.bz];
  roof.quadFacing(L0, L1, H1, H0, UNDERSIDE, down);
  roof.quadFacing(lift(L0, -0.18), lift(L1, -0.18), L1, L0, st.trim, outLow);
  roof.quadFacing(lift(H0, -0.18), lift(H1, -0.18), lift(H1, T), lift(H0, T), st.trim, outHigh);
  roof.quadFacing(lift(L0, 0.04), lift(L1, 0.04), lift(L1, T), lift(L0, T), SNOW_SHADE, outLow);
  roof.quadFacing(lift(L0), lift(L1), lift(H1), lift(H0), SNOW, up);
  for (const [a, s] of [
    [aA, -1],
    [aB, 1],
  ] as const) {
    const out = [s * f.ax, 0, s * f.az];
    roof.quadFacing(
      P(f, a, b0 - o, h(b0 - o) - 0.18),
      P(f, a, b1 + oh, h(b1 + oh) - 0.18),
      P(f, a, b1 + oh, h(b1 + oh) + T),
      P(f, a, b0 - o, h(b0 - o) + T),
      st.trim,
      out,
    );
  }
  // side walls up to the slope, and the high wall
  for (const a of [a0, a1]) {
    const A = P(f, a, b0, y),
      B = P(f, a, b1, y),
      Cc = P(f, a, b1, y + rise);
    walls.tri(A, B, Cc, st.wall);
    walls.tri(A, Cc, B, st.wall);
  }
  walls.quadFacing(P(f, a0, b1, y), P(f, a1, b1, y), P(f, a1, b1, y + rise), P(f, a0, b1, y + rise), st.wall, outHigh);
  c.info.eaves.push([...P(f, aA, b0 - o + 0.02, h(b0 - o) - 0.18), ...P(f, aB, b0 - o + 0.02, h(b0 - o) - 0.18)]);
  c.info.ridgeY = Math.max(c.info.ridgeY, y + rise + T);
}

/** Flat roof with a parapet following the outline and a snow slab inside. */
function flatRoof(c: Ctx, pts: Pt[], y: number): void {
  const { roof, walls, st } = c;
  const ph = 0.55,
    n = pts.length;
  const inner = offsetPolygon(pts, -0.3) ?? pts;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ex = pts[j][0] - pts[i][0],
      ez = pts[j][1] - pts[i][1];
    const el = Math.hypot(ex, ez) || 1;
    const out = [-ez / el, 0, ex / el],
      inn = [ez / el, 0, -ex / el];
    const A = [pts[i][0], y, pts[i][1]],
      B = [pts[j][0], y, pts[j][1]];
    const I0 = [inner[i][0], y, inner[i][1]],
      I1 = [inner[j][0], y, inner[j][1]];
    walls.quadFacing(A, B, [B[0], y + ph, B[2]], [A[0], y + ph, A[2]], st.wall, out);
    roof.quadFacing([I0[0], y + 0.25, I0[2]], [I1[0], y + 0.25, I1[2]], [I1[0], y + ph, I1[2]], [I0[0], y + ph, I0[2]], st.wall, inn);
    // metal coping (roof colour) with a little snow on it
    roof.quadFacing([A[0], y + ph, A[2]], [B[0], y + ph, B[2]], [I1[0], y + ph, I1[2]], [I0[0], y + ph, I0[2]], st.roof, [0, 1, 0]);
    roof.quadFacing(
      [A[0] + out[0] * 0.05, y + ph - 0.15, A[2] + out[2] * 0.05],
      [B[0] + out[0] * 0.05, y + ph - 0.15, B[2] + out[2] * 0.05],
      [B[0] + out[0] * 0.05, y + ph + 0.01, B[2] + out[2] * 0.05],
      [A[0] + out[0] * 0.05, y + ph + 0.01, A[2] + out[2] * 0.05],
      st.trim,
      out,
    );
    if (el > 2) c.info.eaves.push([A[0] + out[0] * 0.07, y + ph - 0.15, A[2] + out[2] * 0.07, B[0] + out[0] * 0.07, y + ph - 0.15, B[2] + out[2] * 0.07]);
  }
  fillPolygon(roof, inner, y + 0.25 + c.snowT, SNOW);
  c.info.ridgeY = Math.max(c.info.ridgeY, y + ph);
}

function fillPolygon(B: Builder, poly: Pt[], y: number, col: THREE.Color): void {
  const contour = poly.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  for (const [a, b, c] of tris) B.triFacing([poly[a][0], y, poly[a][1]], [poly[b][0], y, poly[b][1]], [poly[c][0], y, poly[c][1]], col, [0, 1, 0]);
}

/** Offset a (negative-area) polygon outwards by d (negative = inset). Returns null if it degenerates. */
export function offsetPolygon(pts: Pt[], d: number): Pt[] | null {
  const n = pts.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n],
      p1 = pts[i],
      p2 = pts[(i + 1) % n];
    let ax = p1[0] - p0[0],
      az = p1[1] - p0[1];
    let bx = p2[0] - p1[0],
      bz = p2[1] - p1[1];
    const la = Math.hypot(ax, az) || 1,
      lb = Math.hypot(bx, bz) || 1;
    ax /= la;
    az /= la;
    bx /= lb;
    bz /= lb;
    const nax = -az,
      naz = ax,
      nbx = -bz,
      nbz = bx;
    let mx = nax + nbx,
      mz = naz + nbz;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-3) {
      mx = nbx;
      mz = nbz;
    } else {
      mx /= ml;
      mz /= ml;
    }
    const cosHalf = mx * nbx + mz * nbz;
    const k = d / Math.max(0.35, cosHalf);
    out.push([p1[0] + mx * k, p1[1] + mz * k]);
  }
  if (Math.sign(signedArea(out)) !== Math.sign(signedArea(pts))) return null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ox = pts[j][0] - pts[i][0],
      oz = pts[j][1] - pts[i][1];
    const nx = out[j][0] - out[i][0],
      nz = out[j][1] - out[i][1];
    if (ox * nx + oz * nz <= 0.05 * (ox * ox + oz * oz)) return null;
  }
  return out;
}

/** Hipped roof following any outline (inset ring + flat snowy top); for irregular footprints. */
function insetHip(c: Ctx, pts: Pt[], y: number, inset: number, rise: number): boolean {
  const { roof, st } = c;
  const o = Math.min(0.6, st.overhang);
  const outer = offsetPolygon(pts, o);
  if (!outer) return false;
  let inner: Pt[] | null = null;
  let d = inset;
  while (d > 0.25 && !(inner = offsetPolygon(pts, -d))) d *= 0.7;
  if (!inner) return false;
  rise *= d / inset;
  const k = rise / d;
  const top = y + rise,
    eave = y - o * k,
    T = c.snowT;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ex = pts[j][0] - pts[i][0],
      ez = pts[j][1] - pts[i][1];
    const el = Math.hypot(ex, ez) || 1;
    const outV = [-ez / el, 0, ex / el];
    const O0 = [outer[i][0], eave, outer[i][1]],
      O1 = [outer[j][0], eave, outer[j][1]];
    const I0 = [inner[i][0], top, inner[i][1]],
      I1 = [inner[j][0], top, inner[j][1]];
    roof.quadFacing(O0, O1, I1, I0, UNDERSIDE, [0, -1, 0]);
    roof.quadFacing([O0[0], eave - 0.2, O0[2]], [O1[0], eave - 0.2, O1[2]], O1, O0, st.trim, outV);
    const ob = (p: number[], s: number, h: number) => [p[0] + outV[0] * s, h, p[2] + outV[2] * s];
    roof.quadFacing([O0[0], eave + 0.05, O0[2]], [O1[0], eave + 0.05, O1[2]], ob(O1, 0.12, eave + T * 0.45), ob(O0, 0.12, eave + T * 0.45), SNOW_SHADE, outV);
    roof.quadFacing(O0, O1, [O1[0], eave + 0.05, O1[2]], [O0[0], eave + 0.05, O0[2]], st.roof, outV);
    roof.quadFacing(ob(O0, 0.12, eave + T * 0.45), ob(O1, 0.12, eave + T * 0.45), [I1[0], top + T, I1[2]], [I0[0], top + T, I0[2]], SNOW, [0, 1, 0]);
    if (el > 2) c.info.eaves.push([O0[0] - outV[0] * 0.02, eave - 0.2, O0[2] - outV[2] * 0.02, O1[0] - outV[0] * 0.02, eave - 0.2, O1[2] - outV[2] * 0.02]);
  }
  fillPolygon(roof, inner, top + T + 0.02, SNOW);
  c.info.ridgeY = Math.max(c.info.ridgeY, top + T);
  return true;
}

// ---------------------------------------------------------------- entry point

/**
 * Build the roof of one building. `pts` is the footprint with negative signed area (outward normal of edge
 * (dx,dz) is (-dz,dx)); `y` the wall top.
 */
export function buildRoof(roofB: Builder, wallsB: Builder, pts: Pt[], y: number, st: RoofStyle): RoofInfo {
  const info: RoofInfo = { eaves: [], chimneys: [], gables: [], ridgeY: y };
  const tan = Math.tan((Math.max(0, Math.min(60, st.pitch)) * Math.PI) / 180);
  const snowT = st.pitch > 38 ? 0.22 : st.pitch > 20 ? 0.3 : 0.4;
  const c: Ctx = { roof: roofB, walls: wallsB, st, info, snowT };
  const sp = simplify(pts);
  if (st.shape === "flat" || st.pitch < 3) {
    flatRoof(c, sp.length >= 3 ? sp : pts, y);
    return info;
  }
  const area = Math.abs(signedArea(sp));
  const dom = dominantAxis(sp);
  let rects: Rect[] | null = null;
  let frame: Frame = { ax: dom.ux, az: dom.uz, bx: -dom.uz, bz: dom.ux };
  let grid: ReturnType<typeof decompose> = null;
  if (dom.rectilinear > 0.88) {
    const ab: Pt[] = sp.map(([x, z]) => [x * frame.ax + z * frame.az, x * frame.bx + z * frame.bz]);
    grid = decompose(ab);
    if (grid && grid.rects.length <= 12) rects = grid.rects;
  }
  if (!rects) {
    const mr = minRect(sp);
    if (area / mr.area > 0.8) {
      frame = { ax: mr.ux, az: mr.uz, bx: -mr.uz, bz: mr.ux };
      rects = [{ a0: mr.a0, a1: mr.a1, b0: mr.b0, b1: mr.b1, i0: 0, i1: 0, j0: 0, j1: 0 }];
      grid = null;
    } else {
      const w = Math.sqrt(area) * 0.5;
      if (!insetHip(c, sp, y, Math.min(6, w * 0.45), Math.min(st.maxRise, Math.min(6, w * 0.45) * tan))) flatRoof(c, sp, y);
      return info;
    }
  }

  // biggest rectangle first (rects come largest-first from decompose)
  const main = rects[0];
  const mainArea = (main.a1 - main.a0) * (main.b1 - main.b0);
  const internalFrac = (r: Rect, side: "a0" | "a1" | "b0" | "b1"): number => {
    if (!grid) return 0;
    const { as, bs, filled } = grid;
    let tot = 0,
      hit = 0;
    if (side === "a0" || side === "a1") {
      const i = side === "a0" ? r.i0 - 1 : r.i1 + 1;
      for (let j = r.j0; j <= r.j1; j++) {
        const l = bs[j + 1] - bs[j];
        tot += l;
        if (filled(i, j)) hit += l;
      }
    } else {
      const j = side === "b0" ? r.j0 - 1 : r.j1 + 1;
      for (let i = r.i0; i <= r.i1; i++) {
        const l = as[i + 1] - as[i];
        tot += l;
        if (filled(i, j)) hit += l;
      }
    }
    return tot ? hit / tot : 0;
  };

  let mainRidge = 0;
  for (let ri = 0; ri < rects.length; ri++) {
    const r = rects[ri];
    const la = r.a1 - r.a0,
      lb = r.b1 - r.b0;
    if (la < 0.8 || lb < 0.8) continue;
    // ridge along the longer side: local frame (A along ridge)
    let alongA = la >= lb;
    // a wing joined to the rest along its long side gets a cross gable facing out (ridge perpendicular)
    if (ri > 0 && Math.max(internalFrac(r, alongA ? "b0" : "a0"), internalFrac(r, alongA ? "b1" : "a1")) > 0.5) alongA = !alongA;
    const f: Frame = alongA ? frame : { ax: frame.bx, az: frame.bz, bx: frame.ax, bz: frame.az };
    const [a0, a1, b0, b1] = alongA ? [r.a0, r.a1, r.b0, r.b1] : [r.b0, r.b1, r.a0, r.a1];
    const sideA0 = alongA ? "a0" : "b0",
      sideA1 = alongA ? "a1" : "b1";
    const sideB0 = alongA ? "b0" : "a0",
      sideB1 = alongA ? "b1" : "a1";
    const halfW = (b1 - b0) / 2,
      len = a1 - a0;
    const rArea = la * lb;
    let rise = Math.min(halfW * tan, st.maxRise);
    // small wing on a bigger block: lean-to sloping away from it
    const smallWing = ri > 0 && rArea < mainArea * 0.25 && Math.min(la, lb) < 4.5;
    if (st.shape === "skillion" || smallWing) {
      // high side = the side touching the rest of the building (if any)
      const fb0 = internalFrac(r, sideB0),
        fb1 = internalFrac(r, sideB1);
      const fa0 = internalFrac(r, sideA0),
        fa1 = internalFrac(r, sideA1);
      if (Math.max(fa0, fa1) > Math.max(fb0, fb1) + 0.1) {
        // touches across a short end: slope along A instead
        const f2: Frame = { ax: f.bx, az: f.bz, bx: f.ax, bz: f.az };
        skillion(
          c,
          f2,
          b0,
          b1,
          a0,
          a1,
          y,
          Math.min((a1 - a0) * Math.tan((Math.max(10, st.pitch * 0.5) * Math.PI) / 180), 2.5),
          fa0 > fa1,
          mainRidge ? y + (mainRidge - y) * 0.6 : Infinity,
        );
      } else {
        const sk = st.shape === "skillion" ? Math.max(5, st.pitch) : Math.max(10, st.pitch * 0.5);
        skillion(
          c,
          f,
          a0,
          a1,
          b0,
          b1,
          y,
          Math.min((b1 - b0) * Math.tan((sk * Math.PI) / 180), 2.5),
          fb0 > fb1,
          mainRidge ? y + (mainRidge - y) * 0.6 : Infinity,
        );
      }
      continue;
    }
    const e0Internal = internalFrac(r, sideA0) > 0.5,
      e1Internal = internalFrac(r, sideA1) > 0.5;
    let shape: End = "gable";
    const squareish = len / (b1 - b0) < 1.35;
    if (st.shape === "hipped" || st.shape === "pyramidal" || (st.shape === "gabled" && squareish && halfW > 10)) shape = "hip";
    // a secondary wing never rises above the main ridge
    if (ri > 0 && mainRidge) rise = Math.min(rise, mainRidge - y - 0.3);
    if (rise < 0.4) rise = 0.4;
    const ends: [End, End] = [e0Internal ? "open" : shape, e1Internal ? "open" : shape];
    const bare = st.bare > 0 && ri === 0 ? st.bare : 0;
    pitched(c, f, a0, a1, b0, b1, y, rise, ends, { bare });
    if (ri === 0) {
      mainRidge = y + rise;
      const am = (a0 + a1) / 2,
        bm = (b0 + b1) / 2;
      const ra0 = ends[0] === "hip" ? Math.min(am, a0 + halfW) : a0,
        ra1 = ends[1] === "hip" ? Math.max(am, a1 - halfW) : a1;
      info.ridge = [...P(f, ra0, bm, y + rise), ...P(f, ra1, bm, y + rise)];
      // chimney on one slope of steeper roofs
      if (st.pitch >= 24 && len > 4) {
        const ca = a0 + len * 0.3,
          cb = bm + halfW * 0.35;
        const ry = y + rise * (1 - 0.35);
        const p = P(f, ca, cb, ry);
        info.chimneys.push([p[0], ry, p[2], y + rise + 0.9]);
      }
      if (st.terrace && len >= 14 && rise > 1.2) terraceGables(c, f, a0, a1, b0, b1, y, rise);
    }
  }
  return info;
}

/** One small cross gable per unit along the street side of a terraced block. */
function terraceGables(c: Ctx, f: Frame, a0: number, a1: number, b0: number, b1: number, y: number, rise: number): void {
  const halfW = (b1 - b0) / 2,
    k = rise / halfW;
  const len = a1 - a0;
  const n = Math.max(2, Math.round(len / 7.5));
  const unit = len / n;
  // street side: ask the caller which long side scores better
  let side = 1;
  if (c.st.sideScore) {
    const mid = (a0 + a1) / 2;
    const p0 = P(f, mid, b0, 0),
      p1 = P(f, mid, b1, 0);
    const s0 = c.st.sideScore(p0[0], p0[2], -f.bx, -f.bz),
      s1 = c.st.sideScore(p1[0], p1[2], f.bx, f.bz);
    side = s0 < s1 ? -1 : 1;
  }
  const gw = Math.min(unit * 0.55, 4.4, halfW * 1.1);
  const pg = Math.max(40, (Math.atan(k) * 180) / Math.PI + 6);
  let rg = (gw / 2) * Math.tan((pg * Math.PI) / 180);
  rg = Math.min(rg, rise * 0.8);
  const dMeet = rg / k + 0.4; // where the small ridge runs into the main roof
  const wallB = side > 0 ? b1 : b0;
  // dormer frame: A' points inward from the facade, B' along the block
  const fd: Frame = { ax: -side * f.bx, az: -side * f.bz, bx: f.ax, bz: f.az };
  const aw = -side * wallB; // facade plane coordinate in the dormer frame (a' = dot(p, A'))
  for (let i = 0; i < n; i++) {
    const am = a0 + (i + 0.5) * unit;
    pitched(c, fd, aw, aw + dMeet, am - gw / 2, am + gw / 2, y, rg, ["gable", "open"], { o: 0.35, dormer: true });
  }
}

/** (debug/tests) how a footprint is cut up: dominant-axis rectilinearity and the rectangles. */
export function analyzeFootprint(pts: Pt[]): { rectilinear: number; rects: number[][] | null; simplified: number } {
  const sp = simplify(pts);
  const dom = dominantAxis(sp);
  const ab: Pt[] = sp.map(([x, z]) => [x * dom.ux + z * dom.uz, -x * dom.uz + z * dom.ux]);
  const g = decompose(ab);
  return { rectilinear: dom.rectilinear, rects: g ? g.rects.map((r) => [r.a0, r.a1, r.b0, r.b1]) : null, simplified: sp.length };
}
