/**
 * The snow on a car that has stood parked all winter: a shell that follows the car's own side profile (bonnet,
 * windscreen, roof, boot), with a rounded cap and a lip over the roof edge, drifts banked against the sides and
 * ends, and a few places where the car shows through. Built once per body style and snow look, then shared.
 * It knows nothing about where a car stands; the look comes from the prop id or the paint (snowLook), so every
 * player agrees. snowFoot gives what you can stand on, from the full-detail shell whatever the graphics tier.
 */
import * as THREE from "three";
import type { TopGrid } from "../sim/climbShape";
import { type BodyProfile, N_CAR_VARIANTS, type ShapeKind, type VPart, vehicleShape } from "./vehicleLook";

type P2 = readonly [number, number];

/** distinct snow looks per body style */
export const SNOW_LOOKS = 32;
/** points per half cross-section (roof centre to the foot of the drift); low graphics keeps these of them */
const HALF_POINTS = 12;
const LOW_POINTS = [0, 2, 3, 4, 6, 9, 10, 11] as const;
/** cross-sections from the front drift to the rear one: full / low graphics */
const SECTIONS = { full: 18, low: 10 } as const;
/** the drifts end this far below the ground (m), so a slope or the parking pad's edge never shows a gap */
const FOOT_Y = -0.12;
/** cap thickness over the bonnet and over the roof (m) */
const CAP_BONNET = 0.11;
const CAP_ROOF = 0.24;
/** how fast the snow falls away past an edge (m of drop per m² of distance): softer than this reads as a blob */
const FALL_K = 4.6;
/** the end with a number plate showing has been brushed by passers-by: a steeper face */
const FALL_K_PLATE = 10;
/** lumps in the snow surface, sideways on the sides and up and down on the cap (m, either way) */
const LUMP_SIDE = 0.012;
const LUMP_CAP = 0.012;
/** snow on the doors and on the side windows (m): more than the handles, trims and pillars stand out */
const SIDE_SNOW = 0.05;
const GLASS_SNOW = 0.04;
/** the least snow over any part of the body, and over a ski box (m) */
const MIN_COVER = 0.1;
const CAP_BOX = 0.12;
/** how far the sides carry on past the bumpers before the end bank (m) */
const END_MARGIN = 0.1;
/** the snow never reaches further than this from the car's origin, front or back (m): a parking bay's length, as
 *  the door and road checks for a parked car assume (world/props.ts carFoot). A body longer than that (a pickup)
 *  keeps a bank of MIN_BANK past its bumper. */
const REACH = 2.45;
const MIN_BANK = 0.05;
/** spacing of the standing-height grid across and along the car (m): the sides drop away fast */
const FOOT_STEP_X = 0.1;
const FOOT_STEP_Z = 0.2;
/** the collision box takes in the snow higher than this (m); lower drifts are walked over like the ground */
const FOOT_EDGE = 0.6;
/** the lowest standing height (m): above a step, so the snow is climbed rather than walked up from the ground */
const FOOT_MIN = 0.5;
/** sampling step of the profile along the car (m) */
const STEP = 0.04;
/** snow colour at the foot (shaded, like the ground snow beside it) and on the cap, as multipliers of the snow colour */
const FOOT_TONE = [0.93, 0.95, 0.975] as const;

export interface SnowShell {
  /** the snow, indexed, with position, normal and a colour attribute (a multiplier: 1 on the cap) */
  geo: THREE.BufferGeometry;
  /** bits of the car that show through, for a prop with no car under it (a drivable model has the real car) */
  hints: VPart[];
  /** highest point (m above the ground) */
  top: number;
  /** the small bits sticking out (full graphics): where each comes out of the snow, and a point of it that shows */
  details: SnowDetail[];
}

export interface SnowDetail {
  name: string;
  root: readonly [number, number, number];
  tip: readonly [number, number, number];
  /** sits on the snow's surface (a number plate peeking out of the end bank) rather than coming out of it */
  onSurface: boolean;
}

/** What a snowed-in car is to walk on and bump into, the same on every graphics tier (shell coordinates). */
export interface SnowFoot {
  /** highest point of the drawn snow (m above the ground) */
  top: number;
  /** half width and half length of the collision box, and its centre along the car (m) */
  hw: number;
  hd: number;
  zc: number;
  /** standing heights over the box, in the frame of the box turned half a turn as the parked props are */
  grid: TopGrid;
}

/**
 * Snow look 0..SNOW_LOOKS-1 of a car: from the takeable prop id it stands on when it has one, so neighbouring
 * snowed-in cars of the same paint differ, else from the paint. An FNV hash, unrelated to carVariant's style pick.
 */
export function snowLook(color: string, propId = -1): number {
  let h = 2166136261;
  const c = propId >= 0 ? `#${propId}` : (color || "").toLowerCase();
  for (let i = 0; i < c.length; i++) h = Math.imul(h ^ c.charCodeAt(i), 16777619) >>> 0;
  return h % SNOW_LOOKS;
}

const cache = new Map<string, SnowShell>();
/**
 * The snow shell of a car-like kind; null for kinds without a car body. keep: cached and shared (clone before
 * changing), for the few drivable cars that get buried; otherwise built afresh for the caller to use and drop.
 */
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

/** The standing heights and collision box of a snowed-in car, from the full-detail shell on every tier. */
export function snowFoot(kind: ShapeKind, variant: number, look: number): SnowFoot | null {
  const sh = snowShell(kind, variant, look, false, false);
  if (!sh) return null;
  // the box: wherever the drawn snow stands higher than a step, found on a fine raster first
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

/**
 * The highest point of a mesh straight above each node of a grid over shell x -gx..gx and z zc-gz..zc+gz (about
 * `sx` and `sz` apart), laid out as the parked props are turned: half a turn, so box-local (lx, lz) = (-x, zc - z).
 */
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

/** Highest y where the closed outline crosses z, or -1 where it does not. */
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

/**
 * A stretch along the car where the snow has slid off one side: 0 outside, 1 inside, soft edges. Its upper and
 * lower edges start and stop at different places, so the bare patch is ragged rather than a clean rectangle.
 */
interface Bare {
  side: number;
  z0: number;
  z1: number;
  /** how far in the upper edge starts and stops, then the lower edge (m) */
  ragged: readonly [number, number, number, number];
}
const bareAt = (b: Bare | null, side: number, z: number, lower: boolean): number => {
  if (!b || b.side !== side) return 0;
  const z0 = b.z0 + b.ragged[lower ? 2 : 0],
    z1 = b.z1 - b.ragged[lower ? 3 : 1];
  return sstep(z0 - 0.12, z0 + 0.08, z) * (1 - sstep(z1 - 0.08, z1 + 0.12, z));
};

/** car: a passenger car or taxi (rear side windows, a roof aerial); otherwise a van or pickup cab */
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
  // half the body's own corner rounding: lamps and bumpers wrap the corners a little proud of it
  const planAt = (z: number) => 1 - 0.5 * b.plan * Math.min(1, Math.abs(z - zMid) / halfLen) ** 6;

  // ---- the look: which side the wind came from, what shows through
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
    // the door under the bare window, one patch with it (a separate patch under a window read as a face)
    door = { side: lee, z0: win.z0 - 0.05 - 0.1 * r(), z1: win.z1 + 0.1 + 0.2 * r(), ragged: ragged() };
  }
  const aerial = car && r() < 0.35;
  const wipers = r() < 0.45;
  const capWobble = 0.02 + 0.02 * r();

  // ---- the snow's top along the car: the body's top + a cap, falling away past every edge, then smoothed
  const g0 = zf - 1.2;
  const n = Math.ceil((zr - zf + 2.4) / STEP) + 1;
  const carTop = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const z = g0 + i * STEP;
    if (z >= zf && z <= zr) carTop[i] = Math.max(yAt(b.top, z), yAt(b.cabin, z), 0);
  }
  // snow fills a hollow (a pickup's load bed) up to its walls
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
      // falling towards the front (i before j) uses the front's steepness
      const v = base[j] - (i < j ? kF : kR) * d * d;
      if (v > best) best = v;
    }
    dil[i] = best;
  }
  const top = blur(blur(dil, 3), 3);
  // each end bank comes down to the ground by the end of the bay: a rounded shoulder over the bumper, then a face as
  // steep as the room left past the bumper makes it (a long body: close to the bumper's own face)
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
  // the end banks are cut short where they would reach out of the parking bay
  const za = Math.max(-reachF, g0 + Math.max(0, i0 - 1) * STEP),
    zb = Math.min(reachR, g0 + Math.min(n - 1, i1 + 1) * STEP);
  // a ski box makes a hump of its own in the cap, over its width only
  const rb = b.roofBox;
  const humpAt = (z: number, S: number): number =>
    rb
      ? Math.max(0, rb.top + CAP_BOX - S) *
        sstep(rb.z - rb.len / 2 - 0.3, rb.z - rb.len / 2 + 0.05, z) *
        (1 - sstep(rb.z + rb.len / 2 - 0.05, rb.z + rb.len / 2 + 0.3, z))
      : 0;
  const humpX = (x: number): number => (rb ? 1 - sstep(rb.w / 2 + 0.05, rb.w / 2 + 0.45, Math.abs(x - rb.x)) : 0);
  // ---- one half cross-section, roof centre to the foot of the drift on side s (+1 = +x). Every section has the same
  // points in the same roles (cap, lip, window, sill, door, drift), so the lines they make run cleanly along the car.
  const half = (z: number, s: number, S0: number): [number, number][] => {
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
      // past the bumpers: a rounded bank, flattening out to the ground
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
    const hump = humpAt(z, S);
    pts.push(
      [0, S + hump * humpX(0)],
      [topHalf * 0.5, S - 0.01 + hump * humpX(s * topHalf * 0.5)],
      [topHalf - 0.03, S - cap * 0.3 + hump * humpX(s * (topHalf - 0.03))],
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
    // keep the outline running downwards (low noses, high drifts): squash rather than fold back up
    for (let i = 1; i < pts.length; i++) if (pts[i][1] > pts[i - 1][1] - 0.004) pts[i][1] = pts[i - 1][1] - 0.004;
    return pts;
  };

  // ---- the mesh: sections along z, each a ring from the left foot over the top to the right foot
  const pick = low ? LOW_POINTS : null;
  const M = pick ? pick.length : HALF_POINTS;
  const N = low ? SECTIONS.low : SECTIONS.full;
  const R = 2 * M - 1;
  const pos = new Float32Array(N * R * 3);
  const col = new Float32Array(N * R * 3);
  let maxY = 0;
  // a few sections over each end bank, the rest evenly over the body, with one just past each bumper
  const nEnd = low ? 2 : 3;
  const zBody0 = Math.max(za + 0.05, zf - marginF),
    zBody1 = Math.min(zb - 0.05, zr + marginR);
  // the drawn snow's centre line, section by section: what the details are placed against
  const midZ = new Float32Array(N),
    midY = new Float32Array(N);
  const zAt = (k: number): number => {
    if (k < nEnd) return za + ((zBody0 - za) * k) / (nEnd - 1);
    if (k >= N - nEnd) return zBody1 + ((zb - zBody1) * (k - (N - nEnd))) / (nEnd - 1);
    return zBody0 + ((zBody1 - zBody0) * (k - nEnd + 1)) / (N - 2 * nEnd + 1);
  };
  // over each end bank the snow comes down in one even face, from where the sides end to the foot of the bank
  const sF = sample(top, zBody0),
    sR = sample(top, zBody1);
  for (let k = 0; k < N; k++) {
    const z = zAt(k);
    let S = Math.max(0.02, sample(top, z));
    if (z > zBody1 + 1e-6) S = Math.max(0.02, sR + ((FOOT_Y - sR) * (z - zBody1)) / Math.max(1e-6, zb - zBody1));
    else if (z < zBody0 - 1e-6) S = Math.max(0.02, sF + ((FOOT_Y - sF) * (zBody0 - z)) / Math.max(1e-6, zBody0 - za));
    for (const s of [-1, 1]) {
      const full = half(z, s, S);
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
  const midAt = (z: number): number => {
    if (z <= midZ[0]) return midY[0];
    for (let k = 1; k < N; k++) if (z <= midZ[k]) return midY[k - 1] + ((z - midZ[k - 1]) / Math.max(1e-6, midZ[k] - midZ[k - 1])) * (midY[k] - midY[k - 1]);
    return midY[N - 1];
  };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  // ---- what shows through: always something big enough to see from the road; small bits on full graphics only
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
    // wing mirrors stick out of the side snow, each with its own little cap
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
    if (plateEnd !== 0) {
      const py = plateEnd < 0 ? b.bumperY : b.plateR[0];
      // walk out from the bumper along the drawn snow until its face is down at the plate: the top half shows
      const zEnd = plateEnd < 0 ? zf : zr;
      const zOut = plateEnd < 0 ? midZ[0] : midZ[N - 1];
      let pz = zEnd;
      for (let d = 0; d <= 1; d += 0.01) {
        const z = zEnd + plateEnd * d;
        if (plateEnd * (z - zOut) >= 0) break;
        if (midAt(z) <= py + 0.005) {
          // the face is steep: halve back to where it crosses the plate's middle
          let a = pz,
            c = z;
          for (let i = 0; i < 12; i++) {
            const m = (a + c) / 2;
            if (midAt(m) > py + 0.005) a = m;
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
  }
  return { geo, hints, top: maxY, details };
}

/** A fixed pseudo-random value in -1..1 for one vertex of one look. */
function lump(k: number, j: number, s: number, look: number): number {
  const v = Math.sin(k * 12.9898 + j * 78.233 + s * 37.719 + look * 3.137) * 43758.5453;
  return 2 * (v - Math.floor(v)) - 1;
}

/** An end bank's height over the bumper (1) down to the ground at the end of the bay (0): rounded over the top, then
 *  an even slope, so the room there is goes to the face rather than to a shoulder. */
function shoulder(t: number): number {
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  return t < 0.25 ? 1 - 2 * t * t : (1 - t) * (0.875 / 0.75);
}

/** Box blur over r cells either side. */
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

/** A side window showing where the snow slid off: a thin pane on the cabin's side, belt to roof. */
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
    // bottom, top, next bottom faces +x; mirrored for the -x side
    if (w.side > 0) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A thin four-sided rod from a to b. */
function stick(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): THREE.BufferGeometry {
  const a = new THREE.Vector3(ax, ay, az),
    d = new THREE.Vector3(bx - ax, by - ay, bz - az);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, 4, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate(a.x + (bx - ax) / 2, a.y + (by - ay) / 2, a.z + (bz - az) / 2);
}
