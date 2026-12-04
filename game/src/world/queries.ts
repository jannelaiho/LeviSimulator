// Fast spatial queries: piste lookup, road test, building collision.
import type * as THREE from "three";
import type { BuildingData, PisteData, Pt, RoadData, WorldFeatures } from "../types";
import { distSqToSegment, pointInPolygon } from "./util";

const CELL = 50;

/** Uniform grid hash over the play area. Each cell holds a list of item indices. */
class Grid {
  readonly cells: (number[] | undefined)[];
  readonly dim: number;
  constructor(private half: number) {
    this.dim = Math.ceil((half * 2) / CELL);
    this.cells = new Array(this.dim * this.dim);
  }
  private ci(v: number): number {
    const c = Math.floor((v + this.half) / CELL);
    return c < 0 ? 0 : c >= this.dim ? this.dim - 1 : c;
  }
  insertBox(id: number, x0: number, z0: number, x1: number, z1: number): void {
    const cx0 = this.ci(x0), cx1 = this.ci(x1), cz0 = this.ci(z0), cz1 = this.ci(z1);
    for (let cz = cz0; cz <= cz1; cz++)
      for (let cx = cx0; cx <= cx1; cx++) {
        const k = cz * this.dim + cx;
        const list = this.cells[k];
        if (!list) this.cells[k] = [id];
        else if (list[list.length - 1] !== id) list.push(id);
      }
  }
  at(x: number, z: number): number[] | undefined {
    return this.cells[this.ci(z) * this.dim + this.ci(x)];
  }
}

interface Seg {
  ax: number; az: number; bx: number; bz: number;
  owner: number;   // index of road / piste
  r2: number;      // squared accept radius
}

function segmentsOf(points: Pt[], owner: number, r: number, out: Seg[], grid: Grid): void {
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const id = out.length;
    out.push({ ax, az, bx, bz, owner, r2: r * r });
    grid.insertBox(id, Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r);
  }
}

export class WorldQueries {
  private buildingGrid: Grid;
  private roadGrid: Grid;
  private pisteGrid: Grid;
  private areaGrid: Grid;
  private roadSegs: Seg[] = [];
  private pisteSegs: Seg[] = [];
  private buildings: BuildingData[];
  private pistes: PisteData[];
  private areas: number[] = [];

  private edge: number;

  constructor(f: WorldFeatures, half: number) {
    this.edge = half - 25; // invisible wall just inside the map edge
    this.buildings = f.buildings;
    this.pistes = f.pistes;
    this.buildingGrid = new Grid(half);
    this.roadGrid = new Grid(half);
    this.pisteGrid = new Grid(half);
    this.areaGrid = new Grid(half);

    f.buildings.forEach((b, i) => {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const [x, z] of b.points) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      this.buildingGrid.insertBox(i, x0 - 3, z0 - 3, x1 + 3, z1 + 3);
    });
    f.roads.forEach((r: RoadData, i) => segmentsOf(r.points, i, r.width / 2 + 1, this.roadSegs, this.roadGrid));
    f.pistes.forEach((p, i) => {
      if (p.type !== "downhill" && p.type !== "snow_park") return; // skip nordic, sled, MTB etc.
      if (p.area) {
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (const [x, z] of p.points) {
          x0 = Math.min(x0, x); x1 = Math.max(x1, x);
          z0 = Math.min(z0, z); z1 = Math.max(z1, z);
        }
        this.areaGrid.insertBox(i, x0, z0, x1, z1);
        this.areas.push(i);
      } else {
        segmentsOf(p.points, i, 25, this.pisteSegs, this.pisteGrid);
      }
    });
  }

  pisteAt(x: number, z: number): PisteData | null {
    const segs = this.pisteGrid.at(x, z);
    let best = -1, bestD = Infinity;
    if (segs)
      for (const id of segs) {
        const s = this.pisteSegs[id];
        const d = distSqToSegment(x, z, s.ax, s.az, s.bx, s.bz);
        if (d < s.r2 && d < bestD) { bestD = d; best = s.owner; }
      }
    if (best >= 0) return this.pistes[best];
    const areas = this.areaGrid.at(x, z);
    if (areas)
      for (const i of areas) if (pointInPolygon(x, z, this.pistes[i].points)) return this.pistes[i];
    return null;
  }

  isOnRoad(x: number, z: number): boolean {
    const segs = this.roadGrid.at(x, z);
    if (!segs) return false;
    for (const id of segs) {
      const s = this.roadSegs[id];
      if (distSqToSegment(x, z, s.ax, s.az, s.bx, s.bz) < s.r2) return true;
    }
    return false;
  }

  /** Is there a building within `margin` metres of the point (or is the point inside one)? */
  nearBuilding(x: number, z: number, margin: number): boolean {
    const list = this.buildingGrid.at(x, z);
    if (!list) return false;
    const m2 = margin * margin;
    for (const i of list) {
      const pts = this.buildings[i].points;
      if (pointInPolygon(x, z, pts)) return true;
      for (let k = 0, j = pts.length - 1; k < pts.length; j = k++)
        if (distSqToSegment(x, z, pts[j][0], pts[j][1], pts[k][0], pts[k][1]) < m2) return true;
    }
    return false;
  }

  collide(pos: THREE.Vector3, radius: number): boolean {
    let hit = false;
    const e = this.edge;
    if (pos.x < -e || pos.x > e || pos.z < -e || pos.z > e) {
      pos.x = Math.max(-e, Math.min(e, pos.x));
      pos.z = Math.max(-e, Math.min(e, pos.z));
      hit = true;
    }
    const list = this.buildingGrid.at(pos.x, pos.z);
    if (!list) return hit;
    for (const i of list) {
      const pts = this.buildings[i].points;
      const px = pos.x, pz = pos.z;
      // nearest point on the outline
      let bestD = Infinity, nx = 0, nz = 0;
      for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) {
        const ax = pts[j][0], az = pts[j][1], bx = pts[k][0], bz = pts[k][1];
        const dx = bx - ax, dz = bz - az;
        const len2 = dx * dx + dz * dz;
        let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const cx = ax + dx * t, cz = az + dz * t;
        const d = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
        if (d < bestD) { bestD = d; nx = cx; nz = cz; }
      }
      const inside = pointInPolygon(px, pz, pts);
      const dist = Math.sqrt(bestD);
      if (!inside && dist >= radius) continue;
      // direction from the outline point to the player (flip when inside)
      let ox = px - nx, oz = pz - nz;
      const ol = Math.hypot(ox, oz) || 1;
      ox /= ol; oz /= ol;
      if (inside) { ox = -ox; oz = -oz; }
      pos.x = nx + ox * radius;
      pos.z = nz + oz * radius;
      hit = true;
    }
    return hit;
  }
}
