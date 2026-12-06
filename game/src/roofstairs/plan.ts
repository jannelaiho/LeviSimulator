/**
 * Where roof stairs and wall ladders go: plain placement from the map data, the drawn roofs and a few probes of
 * what already stands there. The pick is a hash of the building id, so every player gets the same ones.
 * No three.js and no DOM (tests/roofstairs-unit.mjs runs it on the real world); it builds nothing itself.
 *
 * Frame of a placement: (ox, oz) on the wall line, u along the wall, n its outward normal; s is metres along u,
 * d metres out along n. A stair tower stands d ∈ [gap, gap + 2·lane] out from the wall, s ∈ [0, 2·land + run]:
 * a landing at each end, flights back and forth between them in two lanes (outer lane A first, from the ground at
 * the s = 0 end), the last landing at the eaves with a short bridge onto the roof.
 */
import { buildingClimb } from "../sim/climbShape";
import type { BuildingData, BuildingKind, VenueData } from "../types";

/** Share of buildings (percent, by id hash) that get a way up, room permitting. */
export const SHARE = 40;

/** Stair tower sizes (m). */
export const STAIR = {
  /** clear width of one flight */
  lane: 1.1,
  /** landing depth along the wall */
  land: 1.1,
  /** rise per metre along a flight (about 37°) */
  slope: 0.75,
  /** the rise a flight aims for; the real one divides the height evenly */
  flightRise: 1.6,
  /** from the roof's overhanging edge to the tower */
  clear: 0.25,
  /** handrail height above the treads */
  rail: 1.05,
  /** the most flights a tower has: a taller building gets a wall ladder instead */
  maxFlights: 4,
} as const;

/** Wall ladder sizes (m). */
export const LADDER = {
  /** from the eave's edge (with its snow cornice) to the ladder */
  clear: 0.2,
  /** half the width between its rails */
  half: 0.22,
  /** handholds above the eave */
  above: 1.0,
} as const;

/** Kinds that get a steel stair; small homes and cabins get a ladder (and any building a plain one when no stair fits). */
const STAIR_KINDS: ReadonlySet<BuildingKind> = new Set(["hotel", "commercial", "apartments", "industrial", "other"]);
/** Landmarks left alone: the chapel, the gondola stations and the glazed fronts. */
const SKIP_LANDMARKS: ReadonlySet<string> = new Set(["chapel", "station", "glass"]);
/** a building smaller than this (m²) is a shed */
const MIN_AREA = 30;
/** another building's wall at least this far from what is built (m) */
const OTHER_CLEAR = 0.8;
/** most the ground may vary under a stair tower / at a ladder's foot (m) */
const MAX_GROUND_STEP = 0.8;
const LADDER_GROUND_STEP = 0.5;
/** a door (venue entrances, home doors) at least this far from a stair tower (m) */
const DOOR_CLEAR = 3;
const LADDER_DOOR_CLEAR = 1.5;
/** a ladder's spots along a wall are tried this far apart (m), and stay this far to the side of a window (m) */
const LADDER_STEP = 0.5;
const WINDOW_CLEAR = 0.2;
/** the tallest climb for a ladder with a roof ladder above it, and for a plain one (m) */
const LADDER_RIDGE_MAX = 9;
const LADDER_PLAIN_MAX = 20;

export interface Frame {
  ox: number;
  oz: number;
  ux: number;
  uz: number;
  nx: number;
  nz: number;
}

export interface StairPlan extends Frame {
  kind: "stairs";
  building: string;
  /** wall line to the tower */
  gap: number;
  lane: number;
  land: number;
  /** horizontal length of a flight */
  run: number;
  /** ground y at the foot of the first flight */
  foot: number;
  /** the roof's edge at the wall (the building's wall top) y: the top landing */
  top: number;
  flights: number;
  /** rise of each flight */
  rise: number;
}

export interface LadderPlan extends Frame {
  kind: "ladder";
  building: string;
  /** wall line to the ladder's rails */
  off: number;
  /** wall line to the eave's edge */
  eave: number;
  /** ground y at the ladder's foot */
  foot: number;
  /** snow surface y at the eave's edge: where you step off the ladder */
  step: number;
  /** wall line to the ridge, inwards (m); 0 for a plain ladder with no roof ladder above it */
  ridge: number;
  /** snow surface y at the ridge */
  ridgeY: number;
}

export type RoofAccess = StairPlan | LadderPlan;

/** What of a drawn roof the placement reads (src/world/roofs.ts RoofInfo). */
export interface RoofLines {
  eaves: number[][];
  ridge?: number[];
  ridgeY: number;
}

export interface PlanProbes {
  /** bare terrain y (a building's floor stands on it: sim/climbShape.ts buildingClimb) */
  terrain(x: number, z: number): number;
  /** walkable ground y (World.heightAt) */
  ground(x: number, z: number): number;
  /** something already stands here or the ground is kept clear: props, roads, parking, doors, counters */
  taken(x: number, z: number, r: number): boolean;
  /** within r of a door's kept-clear ground */
  nearDoor(x: number, z: number, r: number): boolean;
  /** distance to the nearest road's edge (walls away from the street are tried first) */
  roadEdge(x: number, z: number): number;
}

export interface PlanResult {
  list: RoofAccess[];
  /** picked buildings with no wall that fits */
  skipped: string[];
  /** the player's hotel building id, when there is one */
  hotel: string | null;
}

/** FNV-1a of the id: the same pick on every client. */
export function idHash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Is this building one of the share that gets a way up (before checking for room)? */
export function picked(id: string): boolean {
  return idHash(id) % 100 < SHARE;
}

/** Snow depth on a drawn pitched roof (src/world/roofs.ts buildRoof). */
export function roofSnow(pitchDeg: number): number {
  return pitchDeg > 38 ? 0.22 : pitchDeg > 20 ? 0.3 : 0.4;
}

/** Roof pitch the town draws (src/world/town.ts addBuilding). */
export function roofPitch(b: BuildingData, area: number): number {
  return b.pitch ?? (b.kind === "industrial" ? 12 : b.kind === "cabin" || b.kind === "house" || area < 160 ? 36 : 20);
}

export function toWorld(f: Frame, s: number, d: number): [number, number] {
  return [f.ox + f.ux * s + f.nx * d, f.oz + f.uz * s + f.nz * d];
}

/** Flights, rise and run for a tower climbing h metres. */
export function stairSteps(h: number): { flights: number; rise: number; run: number } {
  const flights = Math.max(1, Math.round(h / STAIR.flightRise));
  const rise = h / flights;
  return { flights, rise, run: rise / STAIR.slope };
}

/** Length of a tower along the wall. */
export function towerLength(p: Pick<StairPlan, "land" | "run">): number {
  return 2 * p.land + p.run;
}

function pip(x: number, z: number, pts: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0],
      zi = pts[i][1],
      xj = pts[j][0],
      zj = pts[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax,
    dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

function outlineDist(x: number, z: number, pts: readonly (readonly number[])[]): number {
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) best = Math.min(best, segDist(x, z, pts[j][0], pts[j][1], pts[i][0], pts[i][1]));
  return best;
}

interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Buildings near a point other than `self`: a coarse bounding-box list, built once per plan. */
class Neighbours {
  private boxes: Box[];
  constructor(private buildings: readonly BuildingData[]) {
    this.boxes = buildings.map((b) => {
      let x0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        z1 = -Infinity;
      for (const [x, z] of b.points) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      return { x0, z0, x1, z1 };
    });
  }
  /** indices of the buildings whose box comes within m of the box around a point set */
  around(xs: number[], zs: number[], m: number, self: number): number[] {
    const x0 = Math.min(...xs) - m,
      x1 = Math.max(...xs) + m,
      z0 = Math.min(...zs) - m,
      z1 = Math.max(...zs) + m;
    const out: number[] = [];
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (i !== self && b.x1 >= x0 && b.x0 <= x1 && b.z1 >= z0 && b.z0 <= z1) out.push(i);
    }
    return out;
  }
  clear(x: number, z: number, near: number[], m: number): boolean {
    for (const i of near) {
      const pts = this.buildings[i].points;
      if (pip(x, z, pts) || outlineDist(x, z, pts) < m) return false;
    }
    return true;
  }
}

interface Edge {
  i: number;
  ax: number;
  az: number;
  len: number;
  ux: number;
  uz: number;
  nx: number;
  nz: number;
}

function edgesOf(pts: readonly (readonly number[])[]): Edge[] {
  const out: Edge[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.5) continue;
    const ux = (bx - ax) / len,
      uz = (bz - az) / len;
    let nx = -uz,
      nz = ux;
    const mx = (ax + bx) / 2,
      mz = (az + bz) / 2;
    if (pip(mx + nx * 0.05, mz + nz * 0.05, pts)) {
      nx = -nx;
      nz = -nz;
    }
    out.push({ i, ax, az, len, ux, uz, nx, nz });
  }
  return out;
}

/** The drawn eave along an edge: how far out it is, its y and the stretch of the wall it runs along. */
function eaveOf(e: Edge, roof: RoofLines): { off: number; y: number; s0: number; s1: number } | null {
  let best: { off: number; y: number; s0: number; s1: number } | null = null;
  for (const l of roof.eaves) {
    const dx = l[3] - l[0],
      dz = l[5] - l[2];
    const ll = Math.hypot(dx, dz);
    if (ll < 0.5 || Math.abs((dx * e.uz - dz * e.ux) / ll) > 0.03) continue;
    const off = (l[0] - e.ax) * e.nx + (l[2] - e.az) * e.nz;
    if (off < -0.05 || off > 1.8) continue;
    const sa = (l[0] - e.ax) * e.ux + (l[2] - e.az) * e.uz,
      sb = (l[3] - e.ax) * e.ux + (l[5] - e.az) * e.uz;
    const s0 = Math.max(0, Math.min(sa, sb)),
      s1 = Math.min(e.len, Math.max(sa, sb));
    if (s1 - s0 < 1 || (best && s1 - s0 <= best.s1 - best.s0)) continue;
    best = { off: Math.max(0, off), y: Math.min(l[1], l[4]), s0, s1 };
  }
  return best;
}

/** Both ways round an edge: the tower's entrance at either end. */
function frames(e: Edge): Frame[] {
  return [
    { ox: e.ax, oz: e.az, ux: e.ux, uz: e.uz, nx: e.nx, nz: e.nz },
    { ox: e.ax + e.ux * e.len, oz: e.az + e.uz * e.len, ux: -e.ux, uz: -e.uz, nx: e.nx, nz: e.nz },
  ];
}

/** Try a stair tower on one edge; null when nothing fits. */
function fitStairs(
  b: BuildingData,
  bi: number,
  e: Edge,
  roof: RoofLines | undefined,
  flat: boolean,
  top: number,
  pr: PlanProbes,
  nb: Neighbours,
): StairPlan | null {
  const eave = roof ? eaveOf(e, roof) : null;
  if (!eave && !flat) return null;
  const gap = (eave?.off ?? 0) + STAIR.clear;
  const W = STAIR.lane,
    D = STAIR.land;
  for (const f of frames(e)) {
    // the eave stretch in this frame's s
    const reversed = f.ux !== e.ux || f.uz !== e.uz;
    const es0 = eave ? (reversed ? e.len - eave.s1 : eave.s0) : 0,
      es1 = eave ? (reversed ? e.len - eave.s0 : eave.s1) : e.len;
    for (let tries = 0; tries < 12; tries++) {
      // nearest the corner first, then along the wall
      const s0 = 0.5 + tries;
      const [fx, fz] = toWorld(f, s0 + D + 0.2, gap + 1.5 * W);
      const foot = pr.ground(fx, fz);
      const h = top - foot;
      if (h < 2 || h > 25) return null;
      const st = stairSteps(h);
      if (st.flights > STAIR.maxFlights) return null;
      const TL = 2 * D + st.run;
      if (s0 + TL > e.len - 0.5) break;
      // the top landing (and its bridge) under the drawn eave
      const topAtE0 = st.flights % 2 === 0;
      const ta = s0 + (topAtE0 ? 0 : D + st.run),
        tb = ta + D;
      if (ta < es0 + 0.2 || tb > es1 - 0.2) continue;
      const [bx, bz] = toWorld(f, (ta + tb) / 2, -0.5);
      if (!pip(bx, bz, b.points)) continue;
      if (fitsGround(f, s0 - 1.6, s0 + TL + 0.3, gap - 0.1, gap + 2 * W + 0.4, s0, gap + W, gap + 2 * W, foot, b, bi, pr, nb, MAX_GROUND_STEP, DOOR_CLEAR)) {
        return {
          kind: "stairs",
          building: b.id,
          ...f,
          ox: f.ox + f.ux * s0,
          oz: f.oz + f.uz * s0,
          gap,
          lane: W,
          land: D,
          run: st.run,
          foot,
          top,
          flights: st.flights,
          rise: st.rise,
        };
      }
    }
  }
  return null;
}

/**
 * Is the patch s ∈ [sa, sb] × d ∈ [da, db] free (nothing taken, no other building, no door near, ground even)?
 * The approach s < s0 only needs the lane d ∈ [la, lb] (the way in) free.
 */
function fitsGround(
  f: Frame,
  sa: number,
  sb: number,
  da: number,
  db: number,
  s0: number,
  la: number,
  lb: number,
  foot: number,
  b: BuildingData,
  bi: number,
  pr: PlanProbes,
  nb: Neighbours,
  maxStep: number,
  doorClear: number,
): boolean {
  const xs: number[] = [],
    zs: number[] = [];
  // samples at most 0.7 m apart, edges included
  const ns = Math.max(1, Math.ceil((sb - sa) / 0.7)),
    nd = Math.max(1, Math.ceil((db - da) / 0.7));
  for (let i = 0; i <= ns; i++) {
    const s = sa + ((sb - sa) * i) / ns;
    for (let j = 0; j <= nd; j++) {
      const d = da + ((db - da) * j) / nd;
      if (s < s0 - 0.35 && (d < la - 0.05 || d > lb + 0.05)) continue;
      const [x, z] = toWorld(f, s, d);
      xs.push(x);
      zs.push(z);
    }
  }
  const near = nb.around(xs, zs, OTHER_CLEAR + 1, bi);
  let lo = foot,
    hi = foot;
  for (let k = 0; k < xs.length; k++) {
    const x = xs[k],
      z = zs[k];
    if (pr.taken(x, z, 0.35) || pr.nearDoor(x, z, doorClear)) return false;
    if (!nb.clear(x, z, near, OTHER_CLEAR)) return false;
    // inside or right against its own walls (a wing of the same building)
    if (pip(x, z, b.points)) return false;
    const g = pr.ground(x, z);
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
    if (hi - lo > maxStep) return false;
  }
  return true;
}

/** Try a wall ladder and a roof walkway on one edge; null when nothing fits. */
function fitLadder(
  b: BuildingData,
  bi: number,
  e: Edge,
  roof: RoofLines | undefined,
  pitchDeg: number,
  pr: PlanProbes,
  nb: Neighbours,
  wins: readonly number[] | undefined,
): LadderPlan | null {
  if (!roof?.ridge) return null;
  const eave = eaveOf(e, roof);
  if (!eave || eave.off < 0.1) return null;
  const r = roof.ridge;
  const rdx = r[3] - r[0],
    rdz = r[5] - r[2];
  const rl = Math.hypot(rdx, rdz);
  if (rl < 1 || Math.abs((rdx * e.uz - rdz * e.ux) / rl) > 0.03) return null;
  // the ridge, inwards from the wall line, and the stretch of the wall it spans
  const ridge = -((r[0] - e.ax) * e.nx + (r[2] - e.az) * e.nz);
  if (ridge < 0.8) return null;
  const ra = (r[0] - e.ax) * e.ux + (r[2] - e.az) * e.uz,
    rb = (r[3] - e.ax) * e.ux + (r[5] - e.az) * e.uz;
  const lo = Math.max(eave.s0, Math.min(ra, rb)) + 0.5,
    hi = Math.min(eave.s1, Math.max(ra, rb)) - 0.5;
  if (hi < lo) return null;
  const T = roofSnow(pitchDeg);
  // the roof plane runs from the eave's edge (its fascia line is 0.2 m under it) to the ridge
  const eaveY = eave.y + 0.2;
  const slope = (r[1] - eaveY) / (ridge + eave.off);
  if (slope <= 0.05 || slope > 1.05 || Math.abs(slope - Math.tan((pitchDeg * Math.PI) / 180)) > 0.2) return null;
  return ladderAt(b, bi, e, eave.off, eaveY + T, lo, hi, LADDER_RIDGE_MAX, pr, nb, wins, ridge, r[1] + T);
}

/**
 * A plain wall ladder with a short flat walkway over the eave: the way up wherever the stairs or a roof ladder do
 * not fit. Under a drawn eave line it steps off at the eave; on a flat roof, at the roof's edge.
 */
function fitPlainLadder(
  b: BuildingData,
  bi: number,
  e: Edge,
  roof: RoofLines | undefined,
  flat: boolean,
  top: number,
  pitchDeg: number,
  pr: PlanProbes,
  nb: Neighbours,
  wins: readonly number[] | undefined,
): LadderPlan | null {
  const eave = roof ? eaveOf(e, roof) : null;
  if (!eave && !flat) return null;
  const step = eave ? eave.y + 0.2 + roofSnow(pitchDeg) : top;
  return ladderAt(b, bi, e, eave?.off ?? 0, step, (eave?.s0 ?? 0) + 0.5, (eave?.s1 ?? e.len) - 0.5, LADDER_PLAIN_MAX, pr, nb, wins, 0, step);
}

/** The first spot along a wall, from the middle of lo..hi outwards, with room for a ladder and no window behind it. */
function ladderAt(
  b: BuildingData,
  bi: number,
  e: Edge,
  eaveOff: number,
  step: number,
  lo: number,
  hi: number,
  maxClimb: number,
  pr: PlanProbes,
  nb: Neighbours,
  wins: readonly number[] | undefined,
  ridge: number,
  ridgeY: number,
): LadderPlan | null {
  if (hi < lo) return null;
  const off = eaveOff + LADDER.clear;
  const f = { ox: e.ax, oz: e.az, ux: e.ux, uz: e.uz, nx: e.nx, nz: e.nz };
  const mid = (lo + hi) / 2;
  const n = 2 * Math.ceil((hi - lo) / 2 / LADDER_STEP) + 1;
  for (let k = 0; k < n; k++) {
    const s = mid + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * LADDER_STEP;
    if (s < lo || s > hi) continue;
    const [fx, fz] = toWorld(f, s, off + 0.45);
    const foot = pr.ground(fx, fz);
    if (step - foot < 1.8 || step - foot > maxClimb) continue;
    if (wins && overWindow(f, s, foot, step, wins)) continue;
    if (!fitsGround(f, s - 0.7, s + 0.7, 0.3, off + 1.3, -Infinity, 0, 0, foot, b, bi, pr, nb, LADDER_GROUND_STEP, LADDER_DOOR_CLEAR)) continue;
    const [ox, oz] = toWorld(f, s, 0);
    return { kind: "ladder", building: b.id, ox, oz, ux: e.ux, uz: e.uz, nx: e.nx, nz: e.nz, off, eave: eaveOff, foot, step, ridge, ridgeY };
  }
  return null;
}

/** Would a ladder at s along the wall, from foot to step, run over one of its windows (x0, z0, x1, z1, y0, y1 each)? */
export function overWindow(e: Frame, s: number, foot: number, step: number, wins: readonly number[]): boolean {
  const ax = e.ox,
    az = e.oz;
  const half = LADDER.half + WINDOW_CLEAR;
  for (let i = 0; i < wins.length; i += 6) {
    const d0 = (wins[i] - ax) * e.nx + (wins[i + 1] - az) * e.nz,
      d1 = (wins[i + 2] - ax) * e.nx + (wins[i + 3] - az) * e.nz;
    if (Math.abs(d0) > 0.3 || Math.abs(d1) > 0.3) continue; // another wall's
    const sa = (wins[i] - ax) * e.ux + (wins[i + 1] - az) * e.uz,
      sb = (wins[i + 2] - ax) * e.ux + (wins[i + 3] - az) * e.uz;
    if (s + half <= Math.min(sa, sb) || s - half >= Math.max(sa, sb)) continue;
    if (wins[i + 5] <= foot || wins[i + 4] >= step) continue;
    return true;
  }
  return false;
}

/** Is a wall one the town hangs balconies on (src/world/town.ts: apartments and hotels, the long walls)? */
function balconyWall(b: BuildingData, len: number, longest: number): boolean {
  return (b.kind === "apartments" || b.kind === "hotel" || b.landmark === "levintori") && b.levels >= 2 && len >= 7 && len >= longest * 0.6;
}

/**
 * Every building that gets a way up: stairs (up to four flights) on the larger and flat-roofed ones, a ladder and
 * roof walkway on small pitched ones, and a plain wall ladder where neither fits (taller buildings, tight walls).
 * Ladders keep off the windows (windows: Town.windows). The player's hotel (the venue named "… (your hotel)")
 * always gets a way up when any wall has room.
 */
export function planRoofAccess(
  buildings: readonly BuildingData[],
  venues: readonly VenueData[],
  roofs: ReadonlyMap<string, RoofLines>,
  pr: PlanProbes,
  windows: ReadonlyMap<string, readonly number[]> = new Map(),
): PlanResult {
  const nb = new Neighbours(buildings);
  const hotelVenue = venues.find((v) => /\(your hotel\)/i.test(v.name));
  let hotel: string | null = null;
  if (hotelVenue) {
    let bd = 30;
    for (const b of buildings) {
      const d = outlineDist(hotelVenue.door[0], hotelVenue.door[1], b.points);
      if (d < bd) {
        bd = d;
        hotel = b.id;
      }
    }
  }
  const list: RoofAccess[] = [];
  const skipped: string[] = [];
  buildings.forEach((b, bi) => {
    const isHotel = b.id === hotel;
    if (!isHotel && !picked(b.id)) return;
    if (b.points.length < 3 || (b.landmark && SKIP_LANDMARKS.has(b.landmark) && !isHotel)) return;
    let area2 = 0;
    for (let i = 0; i < b.points.length; i++) {
      const p = b.points[i],
        q = b.points[(i + 1) % b.points.length];
      area2 += p[0] * q[1] - q[0] * p[1];
    }
    const area = Math.abs(area2) / 2;
    if (area < MIN_AREA) return;
    const roof = roofs.get(b.id);
    const flat = b.roof === "flat";
    const stairs = isHotel || flat || STAIR_KINDS.has(b.kind) || area >= 250;
    const climb = buildingClimb(b, (x, z) => pr.terrain(x, z));
    const top = climb.base + climb.h;
    const edges = edgesOf(b.points);
    const longest = edges.reduce((m, e) => Math.max(m, e.len), 0);
    // the walls a venue's storefront is on stay as they are
    const front = (e: Edge): boolean =>
      venues.some(
        (v) => segDist(v.door[0], v.door[1], e.ax, e.az, e.ax + e.ux * e.len, e.az + e.uz * e.len) < 2.5 && outlineDist(v.door[0], v.door[1], b.points) < 3,
      );
    // back walls first: the side furthest from a road
    const order = edges
      .filter((e) => !front(e) && !(stairs && balconyWall(b, e.len, longest)))
      .map((e) => ({ e, score: -pr.roadEdge(e.ax + e.ux * e.len * 0.5 + e.nx * 3, e.az + e.uz * e.len * 0.5 + e.nz * 3) }))
      .sort((a, c) => a.score - c.score || a.e.i - c.e.i);
    const pitch = roofPitch(b, area);
    const wins = windows.get(b.id);
    let got: RoofAccess | null = null;
    for (const { e } of order) {
      got = stairs ? fitStairs(b, bi, e, roof, flat, top, pr, nb) : fitLadder(b, bi, e, roof, pitch, pr, nb, wins);
      if (got) break;
    }
    // no wall with room for that: a plain ladder flat on the wall
    for (let i = 0; !got && i < order.length; i++) got = fitPlainLadder(b, bi, order[i].e, roof, flat, top, pitch, pr, nb, wins);
    if (got) list.push(got);
    else skipped.push(b.id);
  });
  return { list, skipped, hotel };
}

/** The parts of the loaded world (src/world/index.ts) the probes read. */
export interface ProbeWorld {
  heightAt(x: number, z: number): number;
  roadDeckAt?(x: number, z: number): number;
  isOnRoad(x: number, z: number): boolean;
  ground: { hf: { heightAt(x: number, z: number): number } };
  placement?: {
    occHit(x: number, z: number, r: number): boolean;
    obstacleNear(x: number, z: number, r: number): boolean;
    roadEdge(x: number, z: number): number;
  };
  keepClear: { hit(x: number, z: number, r: number): boolean };
}

/** The probes as the game asks them: drawn road / path / parking decks and the roads, props and solids, doors and counters. */
export function worldProbes(w: ProbeWorld): PlanProbes {
  return {
    terrain: (x, z) => w.ground.hf.heightAt(x, z),
    ground: (x, z) => w.heightAt(x, z),
    taken: (x, z, r) => (w.roadDeckAt?.(x, z) ?? 0) > 0.02 || w.isOnRoad(x, z) || !!w.placement?.obstacleNear(x, z, r) || !!w.placement?.occHit(x, z, r),
    nearDoor: (x, z, r) => w.keepClear.hit(x, z, r),
    roadEdge: (x, z) => w.placement?.roadEdge(x, z) ?? 99,
  };
}
