import { buildingClimb } from "../sim/climbShape";
import { findTagged } from "../place/venues";
import type { BuildingData, BuildingKind, VenueData } from "../types";

export const SHARE = 40;

export const STAIR = {
  lane: 1.1,
  land: 1.1,
  /** rise per metre along a flight (about 37°) */
  slope: 0.75,
  flightRise: 1.6,
  clear: 0.25,
  rail: 1.05,
  maxFlights: 4,
} as const;

export const LADDER = {
  clear: 0.2,
  half: 0.22,
  above: 1.0,
} as const;

const STAIR_KINDS: ReadonlySet<BuildingKind> = new Set(["hotel", "commercial", "apartments", "industrial", "other"]);
const SKIP_LANDMARKS: ReadonlySet<string> = new Set(["chapel", "station", "glass"]);
const MIN_AREA = 30;
const OTHER_CLEAR = 0.8;
const MAX_GROUND_STEP = 0.8;
const LADDER_GROUND_STEP = 0.5;
const DOOR_CLEAR = 3;
const LADDER_DOOR_CLEAR = 1.5;
const LADDER_STEP = 0.5;
const WINDOW_CLEAR = 0.2;
const OWN_EAVES_M = 1;
/** A roof ladder lies this much above the eave, for the snow is thicker there than at the ridge. */
export const OVER_EAVE_SNOW_M = 0.12;
const CHIMNEY_CLEAR = 0.8;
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
  gap: number;
  lane: number;
  land: number;
  run: number;
  foot: number;
  top: number;
  flights: number;
  rise: number;
}

export interface LadderPlan extends Frame {
  kind: "ladder";
  building: string;
  off: number;
  eave: number;
  foot: number;
  step: number;
  ridge: number;
  ridgeY: number;
}

export type RoofAccess = StairPlan | LadderPlan;

export interface RoofLines {
  eaves: number[][];
  chimneys?: number[][];
  ridge?: number[];
  ridgeY: number;
}

export interface PlanProbes {
  terrain(x: number, z: number): number;
  ground(x: number, z: number): number;
  taken(x: number, z: number, r: number): boolean;
  nearDoor(x: number, z: number, r: number): boolean;
  roadEdge(x: number, z: number): number;
}

export interface PlanResult {
  list: RoofAccess[];
  skipped: string[];
  hotel: string | null;
}

export function idHash(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function picked(id: string): boolean {
  return idHash(id) % 100 < SHARE;
}

export function roofSnow(pitchDeg: number): number {
  return pitchDeg > 38 ? 0.22 : pitchDeg > 20 ? 0.3 : 0.4;
}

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

function underEaves(e: Edge, x: number, z: number): boolean {
  const s = (x - e.ax) * e.ux + (z - e.az) * e.uz,
    d = (x - e.ax) * e.nx + (z - e.az) * e.nz;
  return s > 0 && s < e.len && d > 0 && d < OWN_EAVES_M;
}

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

function frames(e: Edge): Frame[] {
  return [
    { ox: e.ax, oz: e.az, ux: e.ux, uz: e.uz, nx: e.nx, nz: e.nz },
    { ox: e.ax + e.ux * e.len, oz: e.az + e.uz * e.len, ux: -e.ux, uz: -e.uz, nx: e.nx, nz: e.nz },
  ];
}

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
    const reversed = f.ux !== e.ux || f.uz !== e.uz;
    const es0 = eave ? (reversed ? e.len - eave.s1 : eave.s0) : 0,
      es1 = eave ? (reversed ? e.len - eave.s0 : eave.s1) : e.len;
    for (let tries = 0; tries < 12; tries++) {
      const s0 = 0.5 + tries;
      const [fx, fz] = toWorld(f, s0 + D + 0.2, gap + 1.5 * W);
      const foot = pr.ground(fx, fz);
      const h = top - foot;
      if (h < 2 || h > 25) return null;
      const st = stairSteps(h);
      if (st.flights > STAIR.maxFlights) return null;
      const TL = 2 * D + st.run;
      if (s0 + TL > e.len - 0.5) break;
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
  const wings = doorClear === DOOR_CLEAR ? edgesOf(b.points).filter((w) => w.nx * f.nx + w.nz * f.nz < 0.99) : [];
  const near = nb.around(xs, zs, OTHER_CLEAR + 1, bi);
  let lo = foot,
    hi = foot;
  for (let k = 0; k < xs.length; k++) {
    const x = xs[k],
      z = zs[k];
    if (pr.taken(x, z, 0.35) || pr.nearDoor(x, z, doorClear)) return false;
    if (!nb.clear(x, z, near, OTHER_CLEAR)) return false;
    if (pip(x, z, b.points) || wings.some((w) => underEaves(w, x, z))) return false;
    const g = pr.ground(x, z);
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
    if (hi - lo > maxStep) return false;
  }
  return true;
}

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
  const ridge = -((r[0] - e.ax) * e.nx + (r[2] - e.az) * e.nz);
  if (ridge < 0.8) return null;
  const ra = (r[0] - e.ax) * e.ux + (r[2] - e.az) * e.uz,
    rb = (r[3] - e.ax) * e.ux + (r[5] - e.az) * e.uz;
  const lo = Math.max(eave.s0, Math.min(ra, rb)) + 0.5,
    hi = Math.min(eave.s1, Math.max(ra, rb)) - 0.5;
  if (hi < lo) return null;
  const T = roofSnow(pitchDeg);
  const eaveY = eave.y + 0.2;
  const slope = (r[1] - eaveY) / (ridge + eave.off);
  if (slope <= 0.05 || slope > 1.05 || Math.abs(slope - Math.tan((pitchDeg * Math.PI) / 180)) > 0.2) return null;
  return ladderAt(b, bi, e, eave.off, eaveY + T, lo, hi, LADDER_RIDGE_MAX, pr, nb, wins, ridge, r[1] + T, roof.chimneys);
}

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
  chimneys: readonly (readonly number[])[] = [],
): LadderPlan | null {
  if (hi < lo) return null;
  const off = eaveOff + LADDER.clear;
  const f = { ox: e.ax, oz: e.az, ux: e.ux, uz: e.uz, nx: e.nx, nz: e.nz };
  const mid = (lo + hi) / 2;
  const n = 2 * Math.ceil((hi - lo) / 2 / LADDER_STEP) + 1;
  for (let k = 0; k < n; k++) {
    const s = mid + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * LADDER_STEP;
    if (s < lo || s > hi) continue;
    if (
      chimneys.some(
        (c) => Math.abs((c[0] - e.ax) * e.ux + (c[2] - e.az) * e.uz - s) < CHIMNEY_CLEAR && (c[0] - e.ax) * e.nx + (c[2] - e.az) * e.nz > -ridge - 0.5,
      )
    )
      continue;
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

export function overWindow(e: Frame, s: number, foot: number, step: number, wins: readonly number[]): boolean {
  const ax = e.ox,
    az = e.oz;
  const half = LADDER.half + WINDOW_CLEAR;
  for (let i = 0; i < wins.length; i += 6) {
    const d0 = (wins[i] - ax) * e.nx + (wins[i + 1] - az) * e.nz,
      d1 = (wins[i + 2] - ax) * e.nx + (wins[i + 3] - az) * e.nz;
    if (Math.abs(d0) > 0.3 || Math.abs(d1) > 0.3) continue;
    const sa = (wins[i] - ax) * e.ux + (wins[i + 1] - az) * e.uz,
      sb = (wins[i + 2] - ax) * e.ux + (wins[i + 3] - az) * e.uz;
    if (s + half <= Math.min(sa, sb) || s - half >= Math.max(sa, sb)) continue;
    if (wins[i + 5] <= foot || wins[i + 4] >= step) continue;
    return true;
  }
  return false;
}

function balconyWall(b: BuildingData, len: number, longest: number): boolean {
  return (b.kind === "apartments" || b.kind === "hotel" || b.landmark === "levintori") && b.levels >= 2 && len >= 7 && len >= longest * 0.6;
}

export function hotelBuilding(buildings: readonly BuildingData[], venues: readonly VenueData[]): string | null {
  const hotelVenue = findTagged(venues, "playerHotel");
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
  return hotel;
}

export function planRoofAccess(
  buildings: readonly BuildingData[],
  venues: readonly VenueData[],
  roofs: ReadonlyMap<string, RoofLines>,
  pr: PlanProbes,
  windows: ReadonlyMap<string, readonly number[]> = new Map(),
): PlanResult {
  const nb = new Neighbours(buildings);
  const hotel = hotelBuilding(buildings, venues);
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
    const front = (e: Edge): boolean =>
      venues.some(
        (v) => segDist(v.door[0], v.door[1], e.ax, e.az, e.ax + e.ux * e.len, e.az + e.uz * e.len) < 2.5 && outlineDist(v.door[0], v.door[1], b.points) < 3,
      );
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
    for (let i = 0; !got && i < order.length; i++) got = fitPlainLadder(b, bi, order[i].e, roof, flat, top, pitch, pr, nb, wins);
    if (got) list.push(got);
    else skipped.push(b.id);
  });
  return { list, skipped, hotel };
}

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

export function worldProbes(w: ProbeWorld): PlanProbes {
  return {
    terrain: (x, z) => w.ground.hf.heightAt(x, z),
    ground: (x, z) => w.heightAt(x, z),
    taken: (x, z, r) => (w.roadDeckAt?.(x, z) ?? 0) > 0.02 || w.isOnRoad(x, z) || !!w.placement?.obstacleNear(x, z, r) || !!w.placement?.occHit(x, z, r),
    nearDoor: (x, z, r) => w.keepClear.hit(x, z, r),
    roadEdge: (x, z) => w.placement?.roadEdge(x, z) ?? 99,
  };
}
