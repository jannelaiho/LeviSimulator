// (yards) Find the empty open areas of the villages: courtyards between buildings, squares, yards in front of
// hotels / bars, wide gaps beside roads. A 2 m grid per building cluster; a cell is "open" when it is near
// buildings (inside the built-up area) but not a building, road, piste, lake, steep or forest, and "empty" when
// nothing placed so far (props occupancy, solid obstacles) is within EMPTY_R. Empty cells are flood-filled into
// areas. Pure and deterministic: the same world data gives the same areas on every client (and in Node:
// scratch analysis scripts run this over the real world builders).
import type { BuildingData, LakeData, Pt, RoadData } from "../../types";
import { pointInPolygon } from "../util";

export const CELL = 2;
/** how far from a building the built-up area reaches (m) */
export const REGION_R = 34;
/** a cell is empty when nothing placed is within this (m) */
export const EMPTY_R = 5;
/** smallest area worth reporting / dressing (m²) */
export const MIN_AREA = 120;

export interface FindQueries {
  nearBuilding(x: number, z: number, margin: number): boolean;
  isOnRoad(x: number, z: number): boolean;
  pisteAt(x: number, z: number): unknown;
  obstacleNear(x: number, z: number, r: number): boolean;
  nearestRoad(x: number, z: number): { edge: number; owner: number } | null;
}

export interface FindInput {
  buildings: BuildingData[];
  roads: RoadData[];
  lakes?: LakeData[];
  heightAt(x: number, z: number): number;
  q: FindQueries;
  /** anything placed within r of (x, z)? (props occupancy) */
  occHit(x: number, z: number, r: number): boolean;
  /** 0..1 forest density (cells above 0.45 are woodland, not yards) */
  forest?(x: number, z: number): number;
  /** extra keep-out circles (x, z, r triples): the square, event sites, sled hill, tour yards */
  keepOut?: number[];
}

/** One cluster grid. Cell flags: bit0 inside region, bit1 open (placeable ground), bit2 occupied, bit3 empty. */
export interface Grid {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  flags: Uint8Array;
  /** distance to the nearest building cell (m, chamfer) */
  dB: Float32Array;
  /** distance to the nearest occupied cell (m, chamfer) */
  dO: Float32Array;
  /** distance to the nearest road (edge, m), capped at 15 */
  dR: Float32Array;
  /** nearest road owner index (-1 none) */
  road: Int32Array;
}

export interface Area {
  id: number;
  grid: Grid;
  cells: number[];
  /** m² */
  area: number;
  cx: number;
  cz: number;
  /** principal axis (unit) and half extents along / across it (m) */
  ax: number;
  az: number;
  halfL: number;
  halfW: number;
  /** cell distance from the area's edge (m), parallel to cells */
  dEdge: Float32Array;
  /** largest dEdge: the radius of the biggest disc that fits */
  inR: number;
  /** centre of that disc */
  inX: number;
  inZ: number;
}

const BIG = 1e9;

/** Spatial hash of keep-out circles (flat x, z, r triples). */
export class CircleSet {
  private cells = new Map<number, number[]>();
  constructor(
    c: number[],
    private size = 16,
  ) {
    for (let t = 0; t + 2 < c.length; t += 3) {
      const x = c[t],
        z = c[t + 1],
        r = c[t + 2];
      for (let j = Math.floor((z - r) / size); j <= Math.floor((z + r) / size); j++)
        for (let i = Math.floor((x - r) / size); i <= Math.floor((x + r) / size); i++) {
          const k = j * 100003 + i;
          const l = this.cells.get(k);
          if (l) l.push(x, z, r);
          else this.cells.set(k, [x, z, r]);
        }
    }
  }
  hit(x: number, z: number, r = 0): boolean {
    const s = this.size;
    for (let j = Math.floor((z - r) / s); j <= Math.floor((z + r) / s); j++)
      for (let i = Math.floor((x - r) / s); i <= Math.floor((x + r) / s); i++) {
        const l = this.cells.get(j * 100003 + i);
        if (l) for (let t = 0; t < l.length; t += 3) if ((l[t] - x) ** 2 + (l[t + 1] - z) ** 2 < (l[t + 2] + r) ** 2) return true;
      }
    return false;
  }
}

/** Group buildings into clusters whose regions touch, so each grid stays small. */
function clusters(bs: BuildingData[]): { x0: number; z0: number; x1: number; z1: number }[] {
  const boxes = bs
    .filter((b) => b.points.length >= 3)
    .map((b) => {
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
      return { x0: x0 - REGION_R - 4, z0: z0 - REGION_R - 4, x1: x1 + REGION_R + 4, z1: z1 + REGION_R + 4 };
    });
  // merge overlapping boxes until stable (a few hundred buildings: quadratic is fine)
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < boxes.length && !merged; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i],
          b = boxes[j];
        if (a.x0 > b.x1 || b.x0 > a.x1 || a.z0 > b.z1 || b.z0 > a.z1) continue;
        a.x0 = Math.min(a.x0, b.x0);
        a.z0 = Math.min(a.z0, b.z0);
        a.x1 = Math.max(a.x1, b.x1);
        a.z1 = Math.max(a.z1, b.z1);
        boxes.splice(j, 1);
        merged = true;
        break;
      }
  }
  return boxes;
}

/** Two-pass chamfer distance (m) from seed cells (dist 0) over an nx x nz grid. */
function chamfer(d: Float32Array, nx: number, nz: number): void {
  const a = CELL,
    b = CELL * Math.SQRT2;
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + a);
      if (j > 0) {
        v = Math.min(v, d[k - nx] + a);
        if (i > 0) v = Math.min(v, d[k - nx - 1] + b);
        if (i < nx - 1) v = Math.min(v, d[k - nx + 1] + b);
      }
      d[k] = v;
    }
  for (let j = nz - 1; j >= 0; j--)
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      let v = d[k];
      if (i < nx - 1) v = Math.min(v, d[k + 1] + a);
      if (j < nz - 1) {
        v = Math.min(v, d[k + nx] + a);
        if (i < nx - 1) v = Math.min(v, d[k + nx + 1] + b);
        if (i > 0) v = Math.min(v, d[k + nx - 1] + b);
      }
      d[k] = v;
    }
}

export function buildGrids(inp: FindInput): Grid[] {
  const out: Grid[] = [];
  const lakes = (inp.lakes ?? []).map((l) => {
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    for (const [x, z] of l.outline) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    return { l, x0, z0, x1, z1 };
  });
  const ko = new CircleSet(inp.keepOut ?? []);
  for (const c of clusters(inp.buildings)) {
    const nx = Math.ceil((c.x1 - c.x0) / CELL),
      nz = Math.ceil((c.z1 - c.z0) / CELL);
    const n = nx * nz;
    const g: Grid = {
      x0: c.x0,
      z0: c.z0,
      nx,
      nz,
      flags: new Uint8Array(n),
      dB: new Float32Array(n).fill(BIG),
      dO: new Float32Array(n).fill(BIG),
      dR: new Float32Array(n).fill(15),
      road: new Int32Array(n).fill(-1),
    };
    // building cells: rasterise each footprint inside this cluster
    for (const b of inp.buildings) {
      if (b.points.length < 3) continue;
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
      if (x1 < c.x0 || x0 > c.x1 || z1 < c.z0 || z0 > c.z1) continue;
      const i0 = Math.max(0, Math.floor((x0 - c.x0) / CELL)),
        i1 = Math.min(nx - 1, Math.floor((x1 - c.x0) / CELL));
      const j0 = Math.max(0, Math.floor((z0 - c.z0) / CELL)),
        j1 = Math.min(nz - 1, Math.floor((z1 - c.z0) / CELL));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const x = c.x0 + (i + 0.5) * CELL,
            z = c.z0 + (j + 0.5) * CELL;
          if (pointInPolygon(x, z, b.points)) g.dB[j * nx + i] = 0;
        }
    }
    chamfer(g.dB, nx, nz);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (g.dB[k] > REGION_R) continue;
        g.flags[k] |= 1;
        const x = c.x0 + (i + 0.5) * CELL,
          z = c.z0 + (j + 0.5) * CELL;
        if (g.dB[k] < 1.5) continue; // (chamfer distance: walls are within a cell of it)
        const rd = inp.q.nearestRoad(x, z);
        if (rd) {
          g.dR[k] = Math.max(-5, Math.min(15, rd.edge));
          g.road[k] = rd.owner;
        }
        if (rd && rd.edge < 0.8) continue;
        if (inp.q.pisteAt(x, z)) continue;
        if (inp.forest && inp.forest(x, z) > 0.45) continue;
        const h = inp.heightAt(x, z);
        const sl = Math.max(Math.abs(inp.heightAt(x + 1.5, z) - inp.heightAt(x - 1.5, z)), Math.abs(inp.heightAt(x, z + 1.5) - inp.heightAt(x, z - 1.5))) / 3;
        if (sl > 0.22) continue;
        let wet = false;
        for (const L of lakes)
          if (x >= L.x0 && x <= L.x1 && z >= L.z0 && z <= L.z1 && h < L.l.level + 1.5 && pointInPolygon(x, z, L.l.outline)) {
            wet = true;
            break;
          }
        if (wet) continue;
        if (ko.hit(x, z)) continue;
        g.flags[k] |= 2;
      }
    out.push(g);
  }
  return out;
}

/** (Re)compute what is occupied right now, the distance to it and the empty flag. */
export function markEmpty(g: Grid, inp: Pick<FindInput, "occHit" | "q">, emptyR = EMPTY_R, only?: Uint8Array): void {
  const { nx, nz } = g;
  g.dO.fill(BIG);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      g.flags[k] &= ~(4 | 8);
      if (!(g.flags[k] & 1)) continue;
      if (only && !only[k]) {
        g.dO[k] = 0;
        continue;
      } // outside the cells of interest: counts as occupied
      const x = g.x0 + (i + 0.5) * CELL,
        z = g.z0 + (j + 0.5) * CELL;
      if (inp.occHit(x, z, CELL * 0.5) || inp.q.obstacleNear(x, z, CELL * 0.5)) {
        g.flags[k] |= 4;
        g.dO[k] = 0;
      }
    }
  chamfer(g.dO, nx, nz);
  for (let k = 0; k < g.flags.length; k++) if (g.flags[k] & 2 && g.dO[k] >= emptyR) g.flags[k] |= 8;
}

/** Flood-fill the cells with `bit` set into areas of at least minArea m². */
export function areasOf(g: Grid, bit = 8, minArea = MIN_AREA, idBase = 0): Area[] {
  const { nx, nz } = g;
  const seen = new Uint8Array(nx * nz);
  const out: Area[] = [];
  const stack: number[] = [];
  for (let k0 = 0; k0 < seen.length; k0++) {
    if (seen[k0] || !(g.flags[k0] & bit)) continue;
    const cells: number[] = [];
    stack.push(k0);
    seen[k0] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      cells.push(k);
      const i = k % nx,
        j = (k - i) / nx;
      const nb = [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < nz - 1 ? k + nx : -1];
      for (const m of nb)
        if (m >= 0 && !seen[m] && g.flags[m] & bit) {
          seen[m] = 1;
          stack.push(m);
        }
    }
    const area = cells.length * CELL * CELL;
    if (area < minArea) continue;
    out.push(shape(g, cells, idBase + out.length, bit));
  }
  return out;
}

function shape(g: Grid, cells: number[], id: number, bit: number): Area {
  const { nx } = g;
  let sx = 0,
    sz = 0;
  for (const k of cells) {
    const i = k % nx;
    sx += g.x0 + (i + 0.5) * CELL;
    sz += g.z0 + ((k - i) / nx + 0.5) * CELL;
  }
  const cx = sx / cells.length,
    cz = sz / cells.length;
  let xx = 0,
    xz = 0,
    zz = 0;
  for (const k of cells) {
    const i = k % nx;
    const dx = g.x0 + (i + 0.5) * CELL - cx,
      dz = g.z0 + ((k - i) / nx + 0.5) * CELL - cz;
    xx += dx * dx;
    xz += dx * dz;
    zz += dz * dz;
  }
  const th = 0.5 * Math.atan2(2 * xz, xx - zz);
  const ax = Math.cos(th),
    az = Math.sin(th);
  let l0 = Infinity,
    l1 = -Infinity,
    w0 = Infinity,
    w1 = -Infinity;
  for (const k of cells) {
    const i = k % nx;
    const dx = g.x0 + (i + 0.5) * CELL - cx,
      dz = g.z0 + ((k - i) / nx + 0.5) * CELL - cz;
    const u = dx * ax + dz * az,
      v = -dx * az + dz * ax;
    l0 = Math.min(l0, u);
    l1 = Math.max(l1, u);
    w0 = Math.min(w0, v);
    w1 = Math.max(w1, v);
  }
  // distance from the area's edge (chamfer over a local box)
  let i0 = Infinity,
    i1 = -1,
    j0 = Infinity,
    j1 = -1;
  for (const k of cells) {
    const i = k % nx,
      j = (k - i) / nx;
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
  }
  const lw = i1 - i0 + 3,
    lh = j1 - j0 + 3;
  const d = new Float32Array(lw * lh).fill(0);
  for (const k of cells) {
    const i = k % nx,
      j = (k - i) / nx;
    d[(j - j0 + 1) * lw + (i - i0 + 1)] = BIG;
  }
  chamfer(d, lw, lh);
  const dEdge = new Float32Array(cells.length);
  let inR = 0,
    inX = cx,
    inZ = cz;
  cells.forEach((k, n) => {
    const i = k % nx,
      j = (k - i) / nx;
    const v = d[(j - j0 + 1) * lw + (i - i0 + 1)];
    dEdge[n] = v;
    if (v > inR) {
      inR = v;
      inX = g.x0 + (i + 0.5) * CELL;
      inZ = g.z0 + (j + 0.5) * CELL;
    }
  });
  void bit;
  return {
    id,
    grid: g,
    cells,
    area: cells.length * CELL * CELL,
    cx,
    cz,
    ax,
    az,
    halfL: (l1 - l0) / 2 + CELL / 2,
    halfW: (w1 - w0) / 2 + CELL / 2,
    dEdge,
    inR,
    inX,
    inZ,
  };
}

/** All empty areas, biggest first. */
export function findEmptyAreas(inp: FindInput, grids = buildGrids(inp), emptyR = EMPTY_R, minArea = MIN_AREA): { grids: Grid[]; areas: Area[] } {
  const areas: Area[] = [];
  for (const g of grids) {
    markEmpty(g, inp, emptyR);
    areas.push(...areasOf(g, 8, minArea, areas.length));
  }
  areas.sort((a, b) => b.area - a.area || a.cx - b.cx);
  return { grids, areas };
}

export const cellXZ = (g: Grid, k: number): Pt => {
  const i = k % g.nx;
  return [g.x0 + (i + 0.5) * CELL, g.z0 + ((k - i) / g.nx + 0.5) * CELL];
};
