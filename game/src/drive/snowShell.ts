import * as THREE from "three";
import type { TopGrid } from "../sim/climbShape";
import { type BodyProfile, N_CAR_VARIANTS, type ShapeKind, type VPart, vehicleShape } from "./vehicleLook";

type P2 = readonly [number, number];

export const SNOW_LOOKS = 32;
const HALF_POINTS = 12;
const LOW_POINTS = [0, 2, 3, 4, 6, 9, 10, 11] as const;
const SECTIONS = { full: 18, low: 10 } as const;
/** the drifts end this far below the ground (m), so a slope or the parking pad's edge never shows a gap */
const FOOT_Y = -0.12;
const CAP_BONNET = 0.11;
const CAP_ROOF = 0.24;
const FALL_K = 4.6;
const FALL_K_PLATE = 10;
const LUMP_SIDE = 0.012;
const LUMP_CAP = 0.012;
const SIDE_SNOW = 0.05;
const GLASS_SNOW = 0.04;
const MIN_COVER = 0.1;
const CAP_BOX = 0.12;
const END_MARGIN = 0.1;
/** the snow never reaches further than this (m) from the car origin: a parking bay's length, as world/props.ts carFoot assumes */
const REACH = 2.45;
const MIN_BANK = 0.05;
const FOOT_STEP_X = 0.1;
const FOOT_STEP_Z = 0.2;
const FOOT_EDGE = 0.6;
const FOOT_MIN = 0.5;
const STEP = 0.04;
const FOOT_TONE = [0.93, 0.95, 0.975] as const;

export interface SnowShell {
  geo: THREE.BufferGeometry;
  hints: VPart[];
  top: number;
  details: SnowDetail[];
}

export interface SnowDetail {
  name: string;
  root: readonly [number, number, number];
  tip: readonly [number, number, number];
  onSurface: boolean;
}

export interface SnowFoot {
  top: number;
  hw: number;
  hd: number;
  zc: number;
  grid: TopGrid;
}

export function snowLook(color: string, propId = -1): number {
  let h = 2166136261;
  const c = propId >= 0 ? `#${propId}` : (color || "").toLowerCase();
  for (let i = 0; i < c.length; i++) h = Math.imul(h ^ c.charCodeAt(i), 16777619) >>> 0;
  return h % SNOW_LOOKS;
}

const cache = new Map<string, SnowShell>();
export function snowShell(kind: ShapeKind, variant: number, look: number, low: boolean, keep = true): SnowShell | null {
  const v = kind === "car" ? variant % N_CAR_VARIANTS : 1;
  const lk = ((look % SNOW_LOOKS) + SNOW_LOOKS) % SNOW_LOOKS;
  const hit = cache.get(shellKey(kind, variant, look, low));
  if (hit) return hit;
  const body = vehicleShape(kind, v).body;
  if (!body) return null;
  const out = buildShell(body, lk, low, kind === "car" || kind === "taxi");
  if (keep) cache.set(shellKey(kind, variant, look, low), out);
  return out;
}
const shellKey = (kind: ShapeKind, variant: number, look: number, low: boolean): string =>
  `${kind}${kind === "car" ? variant % N_CAR_VARIANTS : 1}:${((look % SNOW_LOOKS) + SNOW_LOOKS) % SNOW_LOOKS}${low ? "L" : ""}`;

export function snowFoot(kind: ShapeKind, variant: number, look: number): SnowFoot | null {
  const sh = snowShell(kind, variant, look, false, false);
  if (!sh) return null;
  const pos = sh.geo.getAttribute("position");
  let xm = 0;
  for (let i = 0; i < pos.count; i++) xm = Math.max(xm, Math.abs(pos.getX(i)));
  const fine = raster(sh.geo, xm, 0, REACH, 0.05, 0.05);
  let hw = 0,
    z0 = Infinity,
    z1 = -Infinity;
  for (let j = 0; j < fine.nz; j++)
    for (let i = 0; i < fine.nx; i++) {
      if (fine.h[j * fine.nx + i] < FOOT_EDGE) continue;
      hw = Math.max(hw, Math.abs(-fine.gx + i * 0.05));
      const z = -fine.gz + j * 0.05;
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
  const zc = (z0 + z1) / 2,
    hd = (z1 - z0) / 2;
  const g = raster(sh.geo, hw, zc, hd, FOOT_STEP_X, FOOT_STEP_Z);
  let top = 0;
  for (let k = 0; k < g.h.length; k++) {
    top = Math.max(top, g.h[k]);
    g.h[k] = Math.max(FOOT_MIN, g.h[k]);
  }
  if (cache.get(shellKey(kind, variant, look, false)) !== sh) {
    sh.geo.dispose();
    for (const p of sh.hints) p.geo.dispose();
  }
  return { top, hw, hd, zc, grid: g };
}

function raster(geo: THREE.BufferGeometry, gx: number, zc: number, gz: number, sx: number, sz: number): TopGrid {
  const nx = Math.max(2, Math.ceil((2 * gx) / sx) + 1),
    nz = Math.max(2, Math.ceil((2 * gz) / sz) + 1);
  const dx = (2 * gx) / (nx - 1),
    dz = (2 * gz) / (nz - 1);
  const h = new Float32Array(nx * nz);
  const pos = geo.getAttribute("position");
  const ix = geo.index!;
  for (let t = 0; t < ix.count; t += 3) {
    const a = ix.getX(t),
      b = ix.getX(t + 1),
      c = ix.getX(t + 2);
    const ax = -pos.getX(a),
      az = zc - pos.getZ(a),
      bx = -pos.getX(b),
      bz = zc - pos.getZ(b),
      cx = -pos.getX(c),
      cz = zc - pos.getZ(c);
    const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(den) < 1e-9) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) + gx) / dx - 1e-6)),
      i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) + gx) / dx + 1e-6)),
      j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) + gz) / dz - 1e-6)),
      j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) + gz) / dz + 1e-6));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const px = -gx + i * dx,
          pz = -gz + j * dz;
        const wa = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / den,
          wb = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / den,
          wc = 1 - wa - wb;
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
        const y = wa * pos.getY(a) + wb * pos.getY(b) + wc * pos.getY(c);
        if (y > h[j * nx + i]) h[j * nx + i] = y;
      }
  }
  return { nx, nz, gx, gz, h };
}

function rand(seed: number): () => number {
  let a = (Math.imul(seed + 1, 2654435761) + 1013904223) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function yAt(poly: readonly P2[], z: number): number {
  let best = -1;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const z0 = poly[j][0],
      y0 = poly[j][1],
      z1 = poly[i][0],
      y1 = poly[i][1];
    if ((z0 <= z && z <= z1) || (z1 <= z && z <= z0)) {
      const y = z1 === z0 ? Math.max(y0, y1) : y0 + ((z - z0) / (z1 - z0)) * (y1 - y0);
      if (y > best) best = y;
    }
  }
  return best;
}

interface Bare {
  side: number;
  z0: number;
  z1: number;
  ragged: readonly [number, number, number, number];
}
const bareAt = (b: Bare | null, side: number, z: number, lower: boolean): number => {
  if (!b || b.side !== side) return 0;
  const z0 = b.z0 + b.ragged[lower ? 2 : 0],
    z1 = b.z1 - b.ragged[lower ? 3 : 1];
  return sstep(z0 - 0.12, z0 + 0.08, z) * (1 - sstep(z1 - 0.08, z1 + 0.12, z));
};

/** car: a passenger car or taxi (rear side windows, a roof aerial); otherwise a van or pickup cab */
interface ShellRoll {
  windSide: number;
  lee: number;
  plateEnd: number;
  phase: number;
  side: Map<number, { out: number; top: number; lip: number }>;
  zScreenTop: number;
  win: Bare | null;
  door: Bare | null;
  aerial: boolean;
  wipers: boolean;
  capWobble: number;
}

interface ShellCtx extends ShellRoll {
  b: BodyProfile;
  zf: number;
  zr: number;
  zMid: number;
  halfLen: number;
  roofY: number;
  carTop: Float32Array;
  top: Float32Array;
  marginF: number;
  marginR: number;
  za: number;
  zb: number;
  cabHalfAt: (y: number, planK: number) => number;
  planAt: (z: number) => number;
  sample: (arr: Float32Array, z: number) => number;
}

interface ShellMesh {
  geo: THREE.BufferGeometry;
  maxY: number;
  midZ: Float32Array;
  midY: Float32Array;
  N: number;
}

interface SnowHeights {
  carTop: Float32Array;
  top: Float32Array;
  marginF: number;
  marginR: number;
  za: number;
  zb: number;
  sample: (arr: Float32Array, z: number) => number;
}

function rollShell(r: () => number, b: BodyProfile, car: boolean): ShellRoll {
  const windSide = r() < 0.5 ? -1 : 1;
  const lee = -windSide;
  const plateEnd = r() < 0.5 ? 0 : r() < 0.5 ? -1 : 1;
  const phase = r() * 10;
  const driftOut = (s: number) => (s === windSide ? 0.3 : 0.16) + 0.1 * r();
  const driftTop = (s: number) => (s === windSide ? 0.42 : 0.3) + 0.08 * r();
  const lip = (s: number) => (s === windSide ? 0.025 : 0.06) + 0.03 * r();
  const side = new Map<number, { out: number; top: number; lip: number }>();
  for (const s of [-1, 1]) side.set(s, { out: driftOut(s), top: driftTop(s), lip: lip(s) });
  const zScreenTop = b.screen[1][0];
  const ragged = (): [number, number, number, number] => [0.15 * r(), 0.15 * r(), 0.15 * r(), 0.15 * r()];
  let win: Bare | null = null;
  let winFront = false;
  if (r() < 0.8) {
    const len = 0.55 + 0.35 * r();
    winFront = !car || r() < 0.6;
    win = winFront
      ? { side: lee, z0: zScreenTop + 0.12, z1: zScreenTop + 0.12 + len, ragged: ragged() }
      : { side: lee, z0: b.roof[1] - 0.1 - len, z1: b.roof[1] - 0.1, ragged: ragged() };
  }
  let door: Bare | null = null;
  if (win && r() < 0.6) {
    door = { side: lee, z0: win.z0 - 0.05 - 0.1 * r(), z1: win.z1 + 0.1 + 0.2 * r(), ragged: ragged() };
  }
  const aerial = car && r() < 0.35;
  const wipers = r() < 0.45;
  const capWobble = 0.02 + 0.02 * r();
  return { windSide, lee, plateEnd, phase, side, zScreenTop, win, door, aerial, wipers, capWobble };
}

function snowHeights(b: BodyProfile, r: () => number, roll: ShellRoll, zf: number, zr: number): SnowHeights {
  const { plateEnd, phase, capWobble } = roll;
  const roofY = b.roof[2];
  const g0 = zf - 1.2;
  const n = Math.ceil((zr - zf + 2.4) / STEP) + 1;
  const carTop = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const z = g0 + i * STEP;
    if (z >= zf && z <= zr) carTop[i] = Math.max(yAt(b.top, z), yAt(b.cabin, z), 0);
  }
  const pre = new Float32Array(n),
    suf = new Float32Array(n);
  for (let i = 0, m = 0; i < n; i++) pre[i] = m = Math.max(m, carTop[i]);
  for (let i = n - 1, m = 0; i >= 0; i--) suf[i] = m = Math.max(m, carTop[i]);
  const base = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (carTop[i] <= 0) continue;
    const z = g0 + i * STEP;
    const h = Math.max(carTop[i], Math.min(pre[i], suf[i]) - 0.04);
    carTop[i] = h;
    const cap = CAP_BONNET + (CAP_ROOF - CAP_BONNET) * clamp01((h - 0.85) / (roofY - 0.85));
    base[i] = h + cap + capWobble * Math.sin(z * 2.7 + phase) + 0.012 * Math.sin(z * 7.1 + phase * 2);
  }
  const sample = (arr: Float32Array, z: number) => {
    const f = (z - g0) / STEP;
    const i = Math.max(0, Math.min(n - 2, Math.floor(f)));
    const t = f - i;
    return arr[i] * (1 - t) + arr[i + 1] * t;
  };
  const kF = plateEnd === -1 ? FALL_K_PLATE : FALL_K * (0.85 + 0.3 * r()),
    kR = plateEnd === 1 ? FALL_K_PLATE : FALL_K * (0.85 + 0.3 * r());
  const dil = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let j = 0; j < n; j++) {
      if (base[j] <= 0) continue;
      const d = (i - j) * STEP;
      const v = base[j] - (i < j ? kF : kR) * d * d;
      if (v > best) best = v;
    }
    dil[i] = best;
  }
  const top = blur(blur(dil, 3), 3);
  const reachF = Math.max(REACH, -zf + MIN_BANK),
    reachR = Math.max(REACH, zr + MIN_BANK);
  const hF = sample(top, zf),
    hR = sample(top, zr);
  for (let i = 0; i < n; i++) {
    const z = g0 + i * STEP;
    if (z > zr) top[i] = Math.min(top[i], hR * shoulder((z - zr) / (reachR - zr)));
    else if (z < zf) top[i] = Math.min(top[i], hF * shoulder((zf - z) / (reachF + zf)));
  }
  // how far the sides carry on past the bumpers (never more than a part of the bank)
  const marginF = Math.min(END_MARGIN, (reachF + zf) * 0.25),
    marginR = Math.min(END_MARGIN, (reachR - zr) * 0.25);
  let i0 = 0,
    i1 = n - 1;
  while (i0 < n - 1 && top[i0] < 0.03) i0++;
  while (i1 > 0 && top[i1] < 0.03) i1--;
  const za = Math.max(-reachF, g0 + Math.max(0, i0 - 1) * STEP),
    zb = Math.min(reachR, g0 + Math.min(n - 1, i1 + 1) * STEP);
  return { carTop, top, marginF, marginR, za, zb, sample };
}

function humpAt(rb: BodyProfile["roofBox"], z: number, S: number): number {
  return rb
    ? Math.max(0, rb.top + CAP_BOX - S) *
        sstep(rb.z - rb.len / 2 - 0.3, rb.z - rb.len / 2 + 0.05, z) *
        (1 - sstep(rb.z + rb.len / 2 - 0.05, rb.z + rb.len / 2 + 0.3, z))
    : 0;
}

function humpX(rb: BodyProfile["roofBox"], x: number): number {
  return rb ? 1 - sstep(rb.w / 2 + 0.05, rb.w / 2 + 0.45, Math.abs(x - rb.x)) : 0;
}

// points in the same roles (cap, lip, window, sill, door, drift), so the lines they make run cleanly along the car.
function sectionPoints(c: ShellCtx, z: number, s: number, S0: number): [number, number][] {
  const { b, zf, zr, marginF, marginR, phase, side, win, door, carTop, cabHalfAt, planAt, sample } = c;
  const rb = b.roofBox;
  let S = S0;
  const sd = side.get(s)!;
  // the sides carry on a little past the bumpers, so the bank never cuts a bumper's corner
  const inBody = z >= zf - marginF && z <= zr + marginR;
  const zc = Math.min(zr - 0.08, Math.max(zf + 0.08, z));
  const planK = planAt(zc);
  let halfBody = (b.W / 2) * planK;
  if (!inBody) {
    const d = (z < zf ? zf - marginF - z : z - zr - marginR) / 0.6;
    halfBody *= Math.max(0.45, 1 - 0.55 * d * d);
  }
  const ct = inBody ? sample(carTop, zc) : 0;
  // the smoothing must not thin the cap over the body's top corners
  if (z >= zf && z <= zr) S = Math.max(S, ct + MIN_COVER);
  const cap = Math.max(0.04, S - ct);
  const dOut = sd.out * (0.85 + 0.15 * Math.sin(z * 1.3 + phase + s));
  const foot: [number, number] = [halfBody + dOut, FOOT_Y];
  const pts: [number, number][] = [];
  if (!inBody) {
    const th = Math.max(0.15, halfBody - 0.1);
    pts.push([0, S], [th * 0.5, S - 0.01], [th - 0.03, S - cap * 0.3]);
    const dx = th + sd.lip * 0.4,
      dy = S - cap * 0.6;
    for (let i = 0; i <= 8; i++) {
      const t = ((i + 1) / 9) * (Math.PI / 2);
      pts.push([dx + (foot[0] - dx) * Math.sin(t), FOOT_Y + (dy - FOOT_Y) * Math.cos(t)]);
    }
    pts[pts.length - 1] = foot;
    return pts;
  }
  const belt = Math.max(0, yAt(b.top, zc));
  const inCab = yAt(b.cabin, zc) > belt + 0.03;
  const topHalf = inCab ? cabHalfAt(ct, planK) : Math.max(0.15, halfBody - 0.08);
  const ewHi = inCab ? bareAt(win, s, z, false) : 0,
    ewLo = inCab ? bareAt(win, s, z, true) : 0;
  const edHi = bareAt(door, s, z, false),
    edLo = bareAt(door, s, z, true);
  const dTop = Math.min(sd.top * (1 + 0.12 * Math.sin(z * 1.9 + phase * s)) * (1 - 0.25 * edLo), S * 0.75);
  const under = ct - 0.05;
  const bodyThere = under > belt ? cabHalfAt(under, planK) : halfBody;
  const hump = humpAt(rb, z, S);
  pts.push(
    [0, S + hump * humpX(rb, 0)],
    [topHalf * 0.5, S - 0.01 + hump * humpX(rb, s * topHalf * 0.5)],
    [topHalf - 0.03, S - cap * 0.3 + hump * humpX(rb, s * (topHalf - 0.03))],
    [topHalf + sd.lip, S - cap * 0.72],
  );
  const E: [number, number] = [Math.max(topHalf + sd.lip * 0.3, bodyThere + 0.02), under];
  const I: [number, number] = [halfBody + SIDE_SNOW - 0.09 * edHi, belt - 0.12];
  pts.push(E);
  const yHi = ct - 0.14,
    yLo = belt + 0.1;
  if (inCab && yHi > yLo + 0.02)
    pts.push(
      [cabHalfAt(yHi, planK) + GLASS_SNOW - 0.085 * ewHi, yHi],
      [cabHalfAt(yLo, planK) + GLASS_SNOW - 0.085 * ewLo, yLo],
      [halfBody + SIDE_SNOW - 0.09 * Math.min(ewLo, edHi), belt + 0.035],
    );
  else for (const t of [0.25, 0.5, 0.75]) pts.push([E[0] + (I[0] - E[0]) * t, E[1] + (I[1] - E[1]) * t]);
  pts.push(I, [halfBody + SIDE_SNOW - 0.09 * edLo, dTop + 0.08], [halfBody + 0.05 + dOut * 0.35, dTop * 0.75], foot);
  for (let i = 1; i < pts.length; i++) if (pts[i][1] > pts[i - 1][1] - 0.004) pts[i][1] = pts[i - 1][1] - 0.004;
  return pts;
}

function shellMesh(c: ShellCtx, low: boolean, look: number): ShellMesh {
  const { zf, zr, za, zb, marginF, marginR, top, sample } = c;
  const pick = low ? LOW_POINTS : null;
  const M = pick ? pick.length : HALF_POINTS;
  const N = low ? SECTIONS.low : SECTIONS.full;
  const R = 2 * M - 1;
  const pos = new Float32Array(N * R * 3);
  const col = new Float32Array(N * R * 3);
  let maxY = 0;
  const nEnd = low ? 2 : 3;
  const zBody0 = Math.max(za + 0.05, zf - marginF),
    zBody1 = Math.min(zb - 0.05, zr + marginR);
  const midZ = new Float32Array(N),
    midY = new Float32Array(N);
  const zAt = (k: number): number => {
    if (k < nEnd) return za + ((zBody0 - za) * k) / (nEnd - 1);
    if (k >= N - nEnd) return zBody1 + ((zb - zBody1) * (k - (N - nEnd))) / (nEnd - 1);
    return zBody0 + ((zBody1 - zBody0) * (k - nEnd + 1)) / (N - 2 * nEnd + 1);
  };
  const sF = sample(top, zBody0),
    sR = sample(top, zBody1);
  for (let k = 0; k < N; k++) {
    const z = zAt(k);
    let S = Math.max(0.02, sample(top, z));
    if (z > zBody1 + 1e-6) S = Math.max(0.02, sR + ((FOOT_Y - sR) * (z - zBody1)) / Math.max(1e-6, zb - zBody1));
    else if (z < zBody0 - 1e-6) S = Math.max(0.02, sF + ((FOOT_Y - sF) * (zBody0 - z)) / Math.max(1e-6, zBody0 - za));
    for (const s of [-1, 1]) {
      const full = sectionPoints(c, z, s, S);
      for (let j = 0; j < M; j++) {
        const role = pick ? pick[j] : j;
        const q = full[role];
        const idx = s < 0 ? M - 1 - j : M - 1 + j;
        const o = (k * R + idx) * 3;
        // a few centimetres of lumpiness on the cap and the sides, so it reads as snow rather than a cover
        const lx = role >= 3 && role <= 10 && k > 0 && k < N - 1 ? LUMP_SIDE * lump(k, role, s, look) : 0;
        const ly = role >= 1 && role <= 3 && k > 0 && k < N - 1 ? LUMP_CAP * lump(k, role + 20, s, look) : 0;
        const y = k === 0 || k === N - 1 ? Math.min(q[1], FOOT_Y) : q[1] + ly;
        if (role === 0) {
          midZ[k] = z;
          midY[k] = y;
        }
        pos[o] = s * (q[0] + lx);
        pos[o + 1] = y;
        pos[o + 2] = z;
        maxY = Math.max(maxY, y);
        const t = sstep(FOOT_Y, 0.55, y);
        col[o] = FOOT_TONE[0] + (1 - FOOT_TONE[0]) * t;
        col[o + 1] = FOOT_TONE[1] + (1 - FOOT_TONE[1]) * t;
        col[o + 2] = FOOT_TONE[2] + (1 - FOOT_TONE[2]) * t;
      }
    }
  }
  const idx: number[] = [];
  for (let k = 0; k < N - 1; k++)
    for (let j = 0; j < R - 1; j++) {
      const a = k * R + j,
        c = a + R;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return { geo, maxY, midZ, midY, N };
}

function meshMidAt(m: ShellMesh, z: number): number {
  const { midZ, midY, N } = m;
  if (z <= midZ[0]) return midY[0];
  for (let k = 1; k < N; k++) if (z <= midZ[k]) return midY[k - 1] + ((z - midZ[k - 1]) / Math.max(1e-6, midZ[k] - midZ[k - 1])) * (midY[k] - midY[k - 1]);
  return midY[N - 1];
}

function fixtureHints(c: ShellCtx, hints: VPart[], details: SnowDetail[]): void {
  const { b, roofY, aerial, wipers } = c;
  for (const s of [-1, 1]) {
    const mx = s * (b.W / 2 + 0.1),
      my = b.mirror[1] + 0.06,
      mz = b.mirror[0];
    hints.push({ geo: new THREE.BoxGeometry(0.1, 0.13, 0.17).translate(mx, my, mz), role: "black" });
    hints.push({ geo: new THREE.BoxGeometry(0.12, 0.03, 0.05).translate(s * (b.W / 2 + 0.02), b.mirror[1], mz + 0.03), role: "black" });
    hints.push({ geo: new THREE.BoxGeometry(0.12, 0.05, 0.19).translate(mx, my + 0.085, mz), role: "snow" });
    details.push({ name: "mirror", root: [s * (b.W / 2 - 0.04), b.mirror[1], mz + 0.03], tip: [s * (b.W / 2 + 0.15), my, mz], onSurface: false });
  }
  if (aerial) {
    const az = b.roof[1] - 0.2;
    hints.push({ geo: stick(0, roofY, az, 0, roofY + CAP_ROOF + 0.4, az + 0.12, 0.009), role: "black" });
    details.push({ name: "aerial", root: [0, roofY, az], tip: [0, roofY + CAP_ROOF + 0.4, az + 0.12], onSurface: false });
  }
  if (wipers) {
    // lifted off the glass, as people up here leave them so they do not freeze to it
    const [sz, sy] = b.screen[0];
    for (const wx of [-0.38, 0.12]) {
      hints.push({ geo: stick(wx, sy + 0.04, sz + 0.06, wx + 0.06, sy + 0.5, sz - 0.2, 0.012), role: "black" });
      details.push({ name: "wiper", root: [wx, sy + 0.04, sz + 0.06], tip: [wx + 0.06, sy + 0.5, sz - 0.2], onSurface: false });
    }
  }
}

function plateHints(c: ShellCtx, mesh: ShellMesh, hints: VPart[], details: SnowDetail[]): void {
  const { b, zf, zr, plateEnd } = c;
  const { midZ, N } = mesh;
  const py = plateEnd < 0 ? b.bumperY : b.plateR[0];
  const zEnd = plateEnd < 0 ? zf : zr;
  const zOut = plateEnd < 0 ? midZ[0] : midZ[N - 1];
  let pz = zEnd;
  for (let d = 0; d <= 1; d += 0.01) {
    const z = zEnd + plateEnd * d;
    if (plateEnd * (z - zOut) >= 0) break;
    if (meshMidAt(mesh, z) <= py + 0.005) {
      let a = pz,
        c = z;
      for (let i = 0; i < 12; i++) {
        const m = (a + c) / 2;
        if (meshMidAt(mesh, m) > py + 0.005) a = m;
        else c = m;
      }
      pz = c;
      break;
    }
    pz = z;
  }
  const face = plateEnd;
  hints.push({ geo: new THREE.BoxGeometry(0.46, 0.12, 0.014).translate(0, py, pz), role: "plate" });
  const read = face < 0 ? -1 : 1;
  hints.push({ geo: new THREE.BoxGeometry(0.05, 0.11, 0.004).translate(-read * 0.2, py, pz + face * 0.008), role: "plateBlue" });
  for (let i = 0; i < 3; i++)
    hints.push({ geo: new THREE.BoxGeometry(0.04, 0.07, 0.004).translate(read * (-0.1 + i * 0.06), py, pz + face * 0.008), role: "plateText" });
  details.push({ name: "plate", root: [0, py, pz], tip: [0, py + 0.06, pz], onSurface: true });
}

function shellHints(c: ShellCtx, low: boolean, mesh: ShellMesh): { hints: VPart[]; details: SnowDetail[] } {
  const { b, zf, zr, zMid, halfLen, roofY, zScreenTop, win, door, cabHalfAt, planAt, plateEnd } = c;
  const hints: VPart[] = [];
  const details: SnowDetail[] = [];
  // a core in the car's colours, so a gap at the edge of a bare patch never shows the sky through the shell
  const beltMin = Math.min(yAt(b.top, zMid - halfLen * 0.6), yAt(b.top, zMid + halfLen * 0.6));
  hints.push({
    geo: new THREE.BoxGeometry(b.W - 0.12, Math.max(0.2, beltMin - 0.25), halfLen * 2 - 0.6).translate(0, 0.2 + (beltMin - 0.25) / 2, zMid),
    role: "paint",
  });
  hints.push({
    geo: new THREE.BoxGeometry(b.cabinW * (1 - b.tumble[2]) - 0.14, Math.max(0.1, roofY - beltMin - 0.12), Math.max(0.3, b.roof[1] - zScreenTop)).translate(
      0,
      (roofY + beltMin) / 2 - 0.04,
      (b.roof[1] + zScreenTop) / 2,
    ),
    role: "tint",
  });
  if (win) hints.push({ geo: windowStrip(b, win, zf, zr, planAt, cabHalfAt), role: "tint" });
  if (door) {
    const zc = (door.z0 + door.z1) / 2;
    const belt = yAt(b.top, zc);
    const halfBody = (b.W / 2) * planAt(zc);
    const y0 = 0.15,
      y1 = belt + 0.05;
    hints.push({
      geo: new THREE.BoxGeometry(0.01, y1 - y0, door.z1 - door.z0 + 0.4).translate(door.side * (halfBody - 0.006), (y0 + y1) / 2, zc),
      role: "paint",
    });
  }
  if (!low) {
    fixtureHints(c, hints, details);
    if (plateEnd !== 0) plateHints(c, mesh, hints, details);
  }
  return { hints, details };
}

function buildShell(b: BodyProfile, look: number, low: boolean, car: boolean): SnowShell {
  const r = rand(look);
  let zf = Infinity,
    zr = -Infinity;
  for (const p of b.top) {
    zf = Math.min(zf, p[0]);
    zr = Math.max(zr, p[0]);
  }
  const zMid = (zf + zr) / 2,
    halfLen = (zr - zf) / 2;
  const roofY = b.roof[2];
  const cabHalfAt = (y: number, planK: number) => (b.cabinW / 2) * (1 - b.tumble[2] * sstep(b.tumble[0], b.tumble[1], y)) * planK;
  const planAt = (z: number) => 1 - 0.5 * b.plan * Math.min(1, Math.abs(z - zMid) / halfLen) ** 6;

  const roll = rollShell(r, b, car);
  const heights = snowHeights(b, r, roll, zf, zr);
  const c: ShellCtx = { ...roll, ...heights, b, zf, zr, zMid, halfLen, roofY, cabHalfAt, planAt };
  const mesh = shellMesh(c, low, look);
  const { hints, details } = shellHints(c, low, mesh);
  return { geo: mesh.geo, hints, top: mesh.maxY, details };
}

function lump(k: number, j: number, s: number, look: number): number {
  const v = Math.sin(k * 12.9898 + j * 78.233 + s * 37.719 + look * 3.137) * 43758.5453;
  return 2 * (v - Math.floor(v)) - 1;
}

function shoulder(t: number): number {
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  return t < 0.25 ? 1 - 2 * t * t : (1 - t) * (0.875 / 0.75);
}

function blur(a: Float32Array, r: number): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    let s = 0,
      c = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(a.length - 1, i + r); j++) {
      s += a[j];
      c++;
    }
    out[i] = s / c;
  }
  return out;
}

function windowStrip(
  b: BodyProfile,
  w: Bare,
  zf: number,
  zr: number,
  planAt: (z: number) => number,
  cabHalfAt: (y: number, k: number) => number,
): THREE.BufferGeometry {
  const steps = 5;
  const pos: number[] = [];
  const idx: number[] = [];
  const z0 = Math.max(zf, w.z0 - 0.2),
    z1 = Math.min(zr, w.z1 + 0.2);
  for (let i = 0; i <= steps; i++) {
    const z = z0 + ((z1 - z0) * i) / steps;
    const belt = yAt(b.top, z);
    const cab = Math.max(belt + 0.06, yAt(b.cabin, z));
    const k = planAt(z);
    for (const y of [belt + 0.03, cab - 0.05]) pos.push(w.side * (cabHalfAt(y, k) + 0.006), y, z);
  }
  for (let i = 0; i < steps; i++) {
    const a = i * 2;
    if (w.side > 0) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function stick(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): THREE.BufferGeometry {
  const a = new THREE.Vector3(ax, ay, az),
    d = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, 4, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate(a.x + (bx - ax) / 2, a.y + (by - ay) / 2, a.z + (bz - az) / 2);
}
