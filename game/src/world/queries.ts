// Fast spatial queries: piste lookup, road test, building collision.
import type * as THREE from "three";
import type { BuildingData, PisteData, Pt, RoadData, WorldFeatures } from "../types";
import { distSqToSegment, pointInPolygon } from "./util";
import { buildingClimb, profileTop, type ClimbShape, type TopGrid } from "../sim/climbShape"; // (climb)

const CELL = 50;
/** (climb) step height: an obstacle whose top is at most this far above your feet is stepped onto, not a wall */
const CLIMB_STEP = 0.45;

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
    const cx0 = this.ci(x0),
      cx1 = this.ci(x1),
      cz0 = this.ci(z0),
      cz1 = this.ci(z1);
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
  ax: number;
  az: number;
  bx: number;
  bz: number;
  owner: number; // index of road / piste
  r2: number; // squared accept radius
}

/** Static obstacle used by collide(): circle (hw = radius, hd = 0) or oriented box. */
interface Obstacle {
  x: number;
  z: number;
  hw: number;
  hd: number; // half extents (box) or radius in hw (circle)
  hw0?: number;
  hd0?: number;
  c: number;
  s: number; // cos/sin of yaw (box local x axis = (c, -s))
  circle: boolean;
  /** (climb) height of its top above the ground (undefined = unknown: not climbable, always solid), climb kind (sim/climbShape.ts CK), ground y (lazy) */
  h?: number;
  ck?: number;
  base?: number;
  /** a top that follows a drawn shape (sim/climbShape.ts TopGrid); h is then its highest point */
  grid?: TopGrid;
}

export interface RoadHit {
  /** distance from the road EDGE (negative = on the road) */
  edge: number;
  owner: number;
  dx: number;
  dz: number; // unit direction of the road segment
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
  obstacleAt(index: number): Obstacle | undefined {
    return this.obstacles[index];
  }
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
        let x0 = Infinity,
          z0 = Infinity,
          x1 = -Infinity,
          z1 = -Infinity;
        for (const [x, z] of p.points) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          z0 = Math.min(z0, z);
          z1 = Math.max(z1, z);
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
    let best = -1,
      bestD = Infinity;
    if (segs)
      for (const id of segs) {
        const s = this.pisteSegs[id];
        const d = distSqToSegment(x, z, s.ax, s.az, s.bx, s.bz);
        if (d < s.r2 && d < bestD) {
          bestD = d;
          best = s.owner;
        }
      }
    if (best >= 0) return this.pistes[best];
    const areas = this.areaGrid.at(x, z);
    if (areas) for (const i of areas) if (pointInPolygon(x, z, this.pistes[i].points)) return this.pistes[i];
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

  /** (pathski) on a footway / pedestrian path or forest track (packed snow, skiable) and on no road that carries cars
   *  (those are gritted). OSM footway / path / pedestrian / cycleway / steps come in as kind "path", highway=track as
   *  kind "track" (tools/build_world.py). */
  isOnPath(x: number, z: number): boolean {
    const segs = this.roadGrid.at(x, z);
    if (!segs) return false;
    let path = false;
    for (const id of segs) {
      const s = this.roadSegs[id];
      if (distSqToSegment(x, z, s.ax, s.az, s.bx, s.bz) >= s.r2) continue;
      const k = this.roads[s.owner].kind;
      if (k !== "path" && k !== "track") return false; // (pathski) forest tracks (OSM highway=track) are packed snow too
      path = true;
    }
    return path;
  }

  /** Is there a building within `margin` metres of the point (or is the point inside one)? */
  nearBuilding(x: number, z: number, margin: number): boolean {
    const list = this.buildingGrid.at(x, z);
    if (!list) return false;
    const m2 = margin * margin;
    for (const i of list) {
      const pts = this.buildings[i].points;
      if (pointInPolygon(x, z, pts)) return true;
      for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) if (distSqToSegment(x, z, pts[j][0], pts[j][1], pts[k][0], pts[k][1]) < m2) return true;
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
  addCircle(x: number, z: number, r: number, h?: number, ck = 0): void {
    // (climb) h: top above the ground (climbable), ck: climb kind
    const id = this.obstacles.length;
    this.obstacles.push({ x, z, hw: r, hd: 0, c: 1, s: 0, circle: true, h, ck });
    this.obstacleGrid.insertBox(id, x - r - 2, z - r - 2, x + r + 2, z + r + 2);
  }

  /** Register a solid oriented box (half extents along its local x / z, yaw like Object3D.rotation.y). */
  addBox(x: number, z: number, hw: number, hd: number, yaw: number, h?: number, ck = 0, grid?: TopGrid): void {
    // (climb) h: top above the ground (climbable), ck: climb kind, grid: a top that is not flat
    const id = this.obstacles.length;
    this.obstacles.push({ x, z, hw, hd, c: Math.cos(yaw), s: Math.sin(yaw), circle: false, h, ck, grid });
    const r = Math.hypot(hw, hd) + 2;
    this.obstacleGrid.insertBox(id, x - r, z - r, x + r, z + r);
  }

  /** Is there a registered obstacle overlapping the circle? (used for placing props) */
  obstacleNear(x: number, z: number, r: number): boolean {
    const list = this.obstacleGrid.at(x, z);
    if (!list) return false;
    for (const id of list) {
      const o = this.obstacles[id];
      if (o.hw < 0) continue; // (freeze) switched off (a knocked-over prop: hw = -100, world/props.ts)
      const ext = o.circle ? o.hw : Math.hypot(o.hw, o.hd);
      if ((o.x - x) ** 2 + (o.z - z) ** 2 < (ext + r) ** 2) return true;
    }
    return false;
  }

  get obstacleCount(): number {
    return this.obstacles.length;
  }

  // ---------------------------------------------------------------- (climb) climbable tops (src/sim/climb.ts)
  /** terrain height (set by world/index.ts); without it nothing is climbable */
  groundAt: ((x: number, z: number) => number) | null = null;
  private bClimbs: (ReturnType<typeof buildingClimb> | undefined)[] = [];
  private bClimb(i: number): ReturnType<typeof buildingClimb> {
    return (this.bClimbs[i] ??= buildingClimb(this.buildings[i], this.groundAt!));
  }
  private obsBase(o: Obstacle): number {
    return (o.base ??= this.groundAt ? this.groundAt(o.x, o.z) : 0);
  }
  /** walk-on tops with no walls of their own (bus shelter roofs): [x, z, hw, hd, yaw, h] obstacles */
  private tops: Obstacle[] = [];
  private topGrid: Grid | null = null;
  /** (climb) a top you can stand on / grab whose sides are not solid (or are solid as separate boxes) */
  addTop(x: number, z: number, hw: number, hd: number, yaw: number, h: number, ck = 0): void {
    const id = this.tops.length;
    this.tops.push({ x, z, hw, hd, c: Math.cos(yaw), s: Math.sin(yaw), circle: false, h, ck });
    const r = Math.hypot(hw, hd) + 2;
    (this.topGrid ??= new Grid(this.edge + 25)).insertBox(id, x - r, z - r, x + r, z + r);
  }
  /** (climb) Climbable things near (x, z): obstacles with a height, wall-less tops, buildings. Fills `out` (reuses its objects), returns the count. */
  climbShapes(x: number, z: number, r: number, out: ClimbShape[]): number {
    let n = 0;
    if (!this.groundAt) return 0;
    const put = (o: Obstacle): void => {
      if (o.hw <= 0) return;
      const wall = o.h === undefined; // (climb) no height: solid, not climbable (a slap); trees' big canopy circles are left out
      if (wall && o.circle && o.hw > 0.5) return;
      const ext = (o.circle ? o.hw : Math.hypot(o.hw, o.hd)) + r;
      if (Math.abs(o.x - x) > ext || Math.abs(o.z - z) > ext) return;
      const sh = (out[n] ??= { id: -1, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, base: 0, h: 0, ck: 0 });
      n++;
      sh.id = -1;
      sh.x = o.x;
      sh.z = o.z;
      sh.c = o.c;
      sh.s = o.s;
      sh.hw = o.hw;
      sh.hd = o.hd;
      sh.circle = o.circle;
      sh.base = this.obsBase(o);
      sh.h = wall ? 2.5 : o.h!;
      sh.ck = wall ? 7 : (o.ck ?? 0);
      sh.poly = null;
      sh.pitch = 0;
      sh.rise = 0;
      sh.slick = o.ck === 5 ? 0.7 : 0;
      sh.cop = false;
      sh.grid = o.grid ?? null;
    };
    const ol = this.obstacleGrid.at(x, z);
    if (ol) for (const id of ol) put(this.obstacles[id]);
    const tl = this.topGrid?.at(x, z);
    if (tl) for (const id of tl) put(this.tops[id]);
    const bl = this.buildingGrid.at(x, z);
    if (bl)
      for (const i of bl) {
        if (!this.nearBuildingI(i, x, z, r)) continue;
        const b = this.bClimb(i);
        const sh = (out[n] ??= { id: -1, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, base: 0, h: 0, ck: 0 });
        n++;
        sh.id = -1;
        sh.x = b.poly[0];
        sh.z = b.poly[1];
        sh.c = 1;
        sh.s = 0;
        sh.hw = 0;
        sh.hd = 0;
        sh.circle = false;
        sh.base = b.base;
        sh.h = b.h;
        sh.ck = 6;
        sh.poly = b.poly;
        sh.pitch = b.pitch;
        sh.rise = b.rise;
        sh.slick = b.slick;
        sh.cop = false;
        sh.grid = null;
      }
    return n;
  }
  private nearBuildingI(i: number, x: number, z: number, m: number): boolean {
    const pts = this.buildings[i].points;
    if (pointInPolygon(x, z, pts)) return true;
    for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) if (distSqToSegment(x, z, pts[j][0], pts[j][1], pts[k][0], pts[k][1]) < m * m) return true;
    return false;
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
        if (o.hw < 0) continue; // (freeze) knocked over: switched off
        const rx = x - o.x,
          rz = z - o.z;
        if (o.circle) {
          const r = o.hw > 1 ? 0.3 : o.hw;
          if ((o.hw > 1 ? h < 8 : h < 2.2) && rx * rx + rz * rz < r * r) return true;
        } else if (h < 2.2) {
          const lx = rx * o.c - rz * o.s,
            lz = rx * o.s + rz * o.c;
          if (Math.abs(lx) < o.hw && Math.abs(lz) < o.hd) return true;
        }
      }
    if (h > 12) return false;
    const bl = this.buildingGrid.at(x, z);
    if (bl) for (const i of bl) if (pointInPolygon(x, z, this.buildings[i].points)) return true;
    return false;
  }

  private collideObstacles(pos: THREE.Vector3, radius: number, feetY?: number): boolean {
    const list = this.obstacleGrid.at(pos.x, pos.z);
    if (!list) return false;
    let hit = false;
    for (const id of list) {
      const o = this.obstacles[id];
      if (o.hw < 0) continue; // (freeze) knocked over (hw = -100): a circle's "radius" -100 pushed walkers ~100 m away
      if (
        feetY !== undefined &&
        o.h !== undefined &&
        o.hw > 0 &&
        feetY >=
          this.obsBase(o) +
            (o.circle ? o.h : profileTop(o.h, o.ck ?? 0, o.hd, (pos.x - o.x) * o.s + (pos.z - o.z) * o.c, (pos.x - o.x) * o.c - (pos.z - o.z) * o.s, o.grid)) -
            CLIMB_STEP
      )
        continue; // (climb) feet above its top here (a car's bonnet is lower than its roof): you stand / step on it
      const rx = pos.x - o.x,
        rz = pos.z - o.z;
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
      let ox = lx - cx,
        oz = lz - cz;
      const d = Math.hypot(ox, oz);
      let nx: number, nz: number;
      if (d > 1e-6) {
        if (d >= radius) continue;
        ox /= d;
        oz /= d;
        nx = cx + ox * radius;
        nz = cz + oz * radius;
      } else {
        // centre inside the box: push out through the nearest face
        const px = o.hw - Math.abs(lx),
          pz = o.hd - Math.abs(lz);
        if (px < pz) {
          nx = Math.sign(lx || 1) * (o.hw + radius);
          nz = lz;
        } else {
          nx = lx;
          nz = Math.sign(lz || 1) * (o.hd + radius);
        }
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
  collide(pos: THREE.Vector3, radius: number, feetY?: number): boolean {
    // (climb) feetY: skip what you stand above (on foot only)
    let hit = false;
    for (let pass = 0; pass < 4; pass++) {
      const x0 = pos.x,
        z0 = pos.z;
      if (!this.collideOnce(pos, radius, feetY)) break;
      hit = true;
      if (Math.abs(pos.x - x0) + Math.abs(pos.z - z0) < 1e-4) break;
    }
    return hit;
  }

  private collideOnce(pos: THREE.Vector3, radius: number, feetY?: number): boolean {
    let hit = false;
    const e = this.edge;
    if (pos.x < -e || pos.x > e || pos.z < -e || pos.z > e) {
      pos.x = Math.max(-e, Math.min(e, pos.x));
      pos.z = Math.max(-e, Math.min(e, pos.z));
      hit = true;
    }
    if (this.collideObstacles(pos, radius, feetY)) hit = true;
    const list = this.buildingGrid.at(pos.x, pos.z);
    if (!list) return hit;
    for (const i of list) {
      if (feetY !== undefined && this.groundAt && feetY >= this.bClimb(i).base + this.bClimb(i).h - 0.15) continue; // (climb) up on its roof
      const pts = this.buildings[i].points;
      const px = pos.x,
        pz = pos.z;
      // nearest point on the outline
      let bestD = Infinity,
        nx = 0,
        nz = 0,
        ex = 0,
        ez = 0;
      for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) {
        const ax = pts[j][0],
          az = pts[j][1],
          bx = pts[k][0],
          bz = pts[k][1];
        const dx = bx - ax,
          dz = bz - az;
        const len2 = dx * dx + dz * dz;
        let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const cx = ax + dx * t,
          cz = az + dz * t;
        const d = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
        if (d < bestD) {
          bestD = d;
          nx = cx;
          nz = cz;
          ex = dx;
          ez = dz;
        }
      }
      const inside = pointInPolygon(px, pz, pts);
      const dist = Math.sqrt(bestD);
      if (!inside && dist >= radius) continue;
      // direction from the outline point to the player (flip when inside)
      let ox = px - nx,
        oz = pz - nz;
      const ol = Math.hypot(ox, oz);
      if (ol > 1e-6) {
        ox /= ol;
        oz /= ol;
        if (inside) {
          ox = -ox;
          oz = -oz;
        }
      } else {
        // exactly on the outline: use the edge's normal, pointing away from the polygon
        const el = Math.hypot(ex, ez) || 1;
        ox = ez / el;
        oz = -ex / el;
        if (pointInPolygon(nx + ox * 0.05, nz + oz * 0.05, pts)) {
          ox = -ox;
          oz = -oz;
        }
      }
      pos.x = nx + ox * radius;
      pos.z = nz + oz * radius;
      hit = true;
    }
    return hit;
  }
}
