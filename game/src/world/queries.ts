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

/** Static obstacle used by collide(): circle (hw = radius, hd = 0) or oriented box. */
interface Obstacle {
  x: number; z: number;
  hw: number; hd: number;   // half extents (box) or radius in hw (circle)
  c: number; s: number;     // cos/sin of yaw (box local x axis = (c, -s))
  circle: boolean;
}

export interface RoadHit {
  /** distance from the road EDGE (negative = on the road) */
  edge: number;
  owner: number;
  dx: number; dz: number;   // unit direction of the road segment
  width: number;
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
  private obstacles: Obstacle[] = [];
  private obstacleGrid: Grid;
  private nearRoadGrid: Grid;
  private roads: RoadData[];

  constructor(f: WorldFeatures, half: number) {
    this.obstacleGrid = new Grid(half);
    this.nearRoadGrid = new Grid(half);
    this.roads = f.roads;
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
    // same segments, inserted with a wide margin for "how far is the nearest road" queries
    this.roadSegs.forEach((sg, id) => {
      const m = this.roads[sg.owner].width / 2 + 14;
      this.nearRoadGrid.insertBox(id, Math.min(sg.ax, sg.bx) - m, Math.min(sg.az, sg.bz) - m, Math.max(sg.ax, sg.bx) + m, Math.max(sg.az, sg.bz) + m);
    });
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

  /** Nearest road (by edge distance) within ~14 m, optionally ignoring one road and/or kinds. */
  nearestRoad(x: number, z: number, skipOwner = -1, kinds?: Set<string>): RoadHit | null {
    const list = this.nearRoadGrid.at(x, z);
    if (!list) return null;
    let best: RoadHit | null = null;
    for (const id of list) {
      const sg = this.roadSegs[id];
      if (sg.owner === skipOwner) continue;
      const rd = this.roads[sg.owner];
      if (kinds && !kinds.has(rd.kind)) continue;
      const e = Math.sqrt(distSqToSegment(x, z, sg.ax, sg.az, sg.bx, sg.bz)) - rd.width / 2;
      if (!best || e < best.edge) {
        const l = Math.hypot(sg.bx - sg.ax, sg.bz - sg.az) || 1;
        best = { edge: e, owner: sg.owner, dx: (sg.bx - sg.ax) / l, dz: (sg.bz - sg.az) / l, width: rd.width };
      }
    }
    return best;
  }

  /** Is the point within `extra` m of the edge of a road that crosses direction (dx,dz) (not a collinear continuation)? */
  crossingRoad(x: number, z: number, dx: number, dz: number, skipOwner: number, extra: number, kinds?: Set<string>): boolean {
    const list = this.nearRoadGrid.at(x, z);
    if (!list) return false;
    for (const id of list) {
      const sg = this.roadSegs[id];
      if (sg.owner === skipOwner) continue;
      const rd = this.roads[sg.owner];
      if (kinds && !kinds.has(rd.kind)) continue;
      const lim = rd.width / 2 + extra;
      if (distSqToSegment(x, z, sg.ax, sg.az, sg.bx, sg.bz) > lim * lim) continue;
      const l = Math.hypot(sg.bx - sg.ax, sg.bz - sg.az) || 1;
      const dot = Math.abs(((sg.bx - sg.ax) * dx + (sg.bz - sg.az) * dz) / l);
      if (dot < 0.8) return true;
    }
    return false;
  }

  /** Register a solid circle the player cannot walk through. */
  addCircle(x: number, z: number, r: number): void {
    const id = this.obstacles.length;
    this.obstacles.push({ x, z, hw: r, hd: 0, c: 1, s: 0, circle: true });
    this.obstacleGrid.insertBox(id, x - r - 2, z - r - 2, x + r + 2, z + r + 2);
  }

  /** Register a solid oriented box (half extents along its local x / z, yaw like Object3D.rotation.y). */
  addBox(x: number, z: number, hw: number, hd: number, yaw: number): void {
    const id = this.obstacles.length;
    this.obstacles.push({ x, z, hw, hd, c: Math.cos(yaw), s: Math.sin(yaw), circle: false });
    const r = Math.hypot(hw, hd) + 2;
    this.obstacleGrid.insertBox(id, x - r, z - r, x + r, z + r);
  }

  /** Is there a registered obstacle overlapping the circle? (used for placing props) */
  obstacleNear(x: number, z: number, r: number): boolean {
    const list = this.obstacleGrid.at(x, z);
    if (!list) return false;
    for (const id of list) {
      const o = this.obstacles[id];
      const ext = o.circle ? o.hw : Math.hypot(o.hw, o.hd);
      if ((o.x - x) ** 2 + (o.z - z) ** 2 < (ext + r) ** 2) return true;
    }
    return false;
  }

  get obstacleCount(): number {
    return this.obstacles.length;
  }

  /**
   * Does a bullet at (x, z), h metres above the ground, hit something solid? Buildings are solid (up to roof
   * height-ish); big circles (trees, sculptures) only at their trunk; small props / fences only low down.
   * (Walking collision is much fatter: a tree's circle covers its whole canopy.)
   */
  shotBlocked(x: number, z: number, h: number): boolean {
    const list = this.obstacleGrid.at(x, z);
    if (list)
      for (const id of list) {
        const o = this.obstacles[id];
        const rx = x - o.x, rz = z - o.z;
        if (o.circle) {
          const r = o.hw > 1 ? 0.3 : o.hw;
          if ((o.hw > 1 ? h < 8 : h < 2.2) && rx * rx + rz * rz < r * r) return true;
        } else if (h < 2.2) {
          const lx = rx * o.c - rz * o.s, lz = rx * o.s + rz * o.c;
          if (Math.abs(lx) < o.hw && Math.abs(lz) < o.hd) return true;
        }
      }
    if (h > 12) return false;
    const bl = this.buildingGrid.at(x, z);
    if (bl) for (const i of bl) if (pointInPolygon(x, z, this.buildings[i].points)) return true;
    return false;
  }

  private collideObstacles(pos: THREE.Vector3, radius: number): boolean {
    const list = this.obstacleGrid.at(pos.x, pos.z);
    if (!list) return false;
    let hit = false;
    for (const id of list) {
      const o = this.obstacles[id];
      const rx = pos.x - o.x, rz = pos.z - o.z;
      if (o.circle) {
        const min = o.hw + radius;
        const d2 = rx * rx + rz * rz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 1e-3;
        pos.x = o.x + (rx / d) * min;
        pos.z = o.z + (rz / d) * min;
        hit = true;
        continue;
      }
      // box local coords: local x axis = (c, -s), local z axis = (s, c) (rotation.y = yaw)
      const lx = rx * o.c - rz * o.s;
      const lz = rx * o.s + rz * o.c;
      if (Math.abs(lx) >= o.hw + radius || Math.abs(lz) >= o.hd + radius) continue;
      const cx = Math.max(-o.hw, Math.min(o.hw, lx));
      const cz = Math.max(-o.hd, Math.min(o.hd, lz));
      let ox = lx - cx, oz = lz - cz;
      let d = Math.hypot(ox, oz);
      let nx: number, nz: number;
      if (d > 1e-6) {
        if (d >= radius) continue;
        ox /= d; oz /= d;
        nx = cx + ox * radius; nz = cz + oz * radius;
      } else {
        // centre inside the box: push out through the nearest face
        const px = o.hw - Math.abs(lx), pz = o.hd - Math.abs(lz);
        if (px < pz) { nx = Math.sign(lx || 1) * (o.hw + radius); nz = lz; }
        else { nx = lx; nz = Math.sign(lz || 1) * (o.hd + radius); }
      }
      // back to world
      pos.x = o.x + nx * o.c + nz * o.s;
      pos.z = o.z - nx * o.s + nz * o.c;
      hit = true;
    }
    return hit;
  }

  /**
   * Push a circle of `radius` out of every solid (map edge, obstacles, building outlines). Resolves in a
   * few passes: in a concave corner (or between two close solids) one push-out can shove you into the
   * other wall, which used to jitter back and forth every frame; iterating settles it in the corner.
   */
  collide(pos: THREE.Vector3, radius: number): boolean {
    let hit = false;
    for (let pass = 0; pass < 4; pass++) {
      const x0 = pos.x, z0 = pos.z;
      if (!this.collideOnce(pos, radius)) break;
      hit = true;
      if (Math.abs(pos.x - x0) + Math.abs(pos.z - z0) < 1e-4) break;
    }
    return hit;
  }

  private collideOnce(pos: THREE.Vector3, radius: number): boolean {
    let hit = false;
    const e = this.edge;
    if (pos.x < -e || pos.x > e || pos.z < -e || pos.z > e) {
      pos.x = Math.max(-e, Math.min(e, pos.x));
      pos.z = Math.max(-e, Math.min(e, pos.z));
      hit = true;
    }
    if (this.collideObstacles(pos, radius)) hit = true;
    const list = this.buildingGrid.at(pos.x, pos.z);
    if (!list) return hit;
    for (const i of list) {
      const pts = this.buildings[i].points;
      const px = pos.x, pz = pos.z;
      // nearest point on the outline
      let bestD = Infinity, nx = 0, nz = 0, ex = 0, ez = 0;
      for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) {
        const ax = pts[j][0], az = pts[j][1], bx = pts[k][0], bz = pts[k][1];
        const dx = bx - ax, dz = bz - az;
        const len2 = dx * dx + dz * dz;
        let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const cx = ax + dx * t, cz = az + dz * t;
        const d = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
        if (d < bestD) { bestD = d; nx = cx; nz = cz; ex = dx; ez = dz; }
      }
      const inside = pointInPolygon(px, pz, pts);
      const dist = Math.sqrt(bestD);
      if (!inside && dist >= radius) continue;
      // direction from the outline point to the player (flip when inside)
      let ox = px - nx, oz = pz - nz;
      const ol = Math.hypot(ox, oz);
      if (ol > 1e-6) {
        ox /= ol; oz /= ol;
        if (inside) { ox = -ox; oz = -oz; }
      } else {
        // exactly on the outline: use the edge's normal, pointing away from the polygon
        const el = Math.hypot(ex, ez) || 1;
        ox = ez / el; oz = -ex / el;
        if (pointInPolygon(nx + ox * 0.05, nz + oz * 0.05, pts)) { ox = -ox; oz = -oz; }
      }
      pos.x = nx + ox * radius;
      pos.z = nz + oz * radius;
      hit = true;
    }
    return hit;
  }
}
