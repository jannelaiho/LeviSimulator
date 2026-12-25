// Fast spatial queries: piste lookup, road test, building collision.
import type * as THREE from "three";
import type { BuildingData, PisteData, Pt, RoadData, WorldFeatures } from "../types";
import { distSqToSegment, pointInPolygon } from "./util";
import { xcNet, type XcHit, type XcNet } from "../sim/xcTrack";
import { bareGableTop, buildingClimb, profileTop, type ClimbShape, type GableTop, type TopGrid } from "../sim/climbShape";

const CELL = 50;
const FINE = 12.5;
const MARGIN = 2;
const ROUNDING_M = 0.001;
const FINE_BODY = 0.6;
const CLIMB_STEP = 0.45;
const WALL_TOP_M = 0.15;
const THROWN_SINK_M = 0.3;
/** The ends stand out 0.3 m, and the picture's near edge reaches half a metre from the camera. */
const LOG_END_ROOM_M = 0.85;
const LOG_WALL_LEAST_M = 1.5;
const EAVE_ROOM_M = 0.35;
/** Less than a walker leaves who slides along the wall below, or the camera behind them would count as in the roof. */
const EAVE_SIDE_M = 0.1;
/** The corner of the picture's near edge is this far from the camera. */
const NEAR_EDGE_M = 0.4;

const hasLogEnds = (b: BuildingData): boolean => b.logs ?? b.kind === "cabin";

function outerCorner(pts: Pt[], k: number): boolean {
  const n = pts.length;
  const [x, z] = pts[k];
  let i = (k + n - 1) % n,
    j = (k + 1) % n;
  while (i !== k && pts[i][0] === x && pts[i][1] === z) i = (i + n - 1) % n;
  while (j !== k && pts[j][0] === x && pts[j][1] === z) j = (j + 1) % n;
  const [px, pz] = pts[i],
    [qx, qz] = pts[j];
  const a = Math.hypot(x - px, z - pz),
    b = Math.hypot(qx - x, qz - z);
  if (Math.max(a, b) <= LOG_WALL_LEAST_M) return false;
  const inX = (px - x) / (a || 1) + (qx - x) / (b || 1),
    inZ = (pz - z) / (a || 1) + (qz - z) / (b || 1);
  const l = Math.hypot(inX, inZ);
  return l > 0.3 && pointInPolygon(x + (inX / l) * 0.05, z + (inZ / l) * 0.05, pts);
}

class Grid {
  readonly cells: (number[] | undefined)[];
  readonly dim: number;
  constructor(
    private half: number,
    private cell = CELL,
  ) {
    this.dim = Math.ceil((half * 2) / cell);
    this.cells = new Array(this.dim * this.dim);
  }
  private ci(v: number): number {
    const c = Math.floor((v + this.half) / this.cell);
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
  owner: number;
  r2: number;
}

interface Obstacle {
  /** Moved only by `moveObstacle`, which keeps `reaches` true. */
  readonly x: number;
  readonly z: number;
  hw: number;
  hd: number;
  hw0?: number;
  hd0?: number;
  c: number;
  s: number;
  circle: boolean;
  h?: number;
  /** So low that it stops nobody who is in the air above it, whoever asks. */
  low?: boolean;
  ck?: number;
  base?: number;
  grid?: TopGrid;
}

export interface RoadHit {
  edge: number;
  owner: number;
  dx: number;
  dz: number;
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
  private eaveGrid: Grid;
  private roadSegs: Seg[] = [];
  private pisteSegs: Seg[] = [];
  private buildings: BuildingData[];
  /** x0, z0, x1, z1 of each building. */
  private boxes: number[] = [];
  private pistes: PisteData[];
  private areas: number[] = [];

  private edge: number;
  private obstacles: Obstacle[] = [];
  /** x, z and reach of every obstacle, side by side: looking up the objects themselves is what makes a crowded cell slow. */
  private reaches: number[] = [];
  private obstacleGrid: Grid;
  private obstacleFine: Grid;
  private nearRoadGrid: Grid;
  private roads: RoadData[];
  private xc: XcNet | null = null;
  private f: WorldFeatures;
  private xcHit: XcHit = { trail: 0, seg: 0, u: 0, s: 0, tx: 0, tz: 0, hw: 0, uc: 0, wide: false, lit: false, lane: 0, curv: 0 };

  constructor(f: WorldFeatures, half: number) {
    this.f = f;
    this.obstacleGrid = new Grid(half);
    this.obstacleFine = new Grid(half, FINE);
    this.nearRoadGrid = new Grid(half);
    this.roads = f.roads;
    this.edge = half - 25;
    this.buildings = f.buildings;
    this.pistes = f.pistes;
    this.buildingGrid = new Grid(half);
    this.roadGrid = new Grid(half);
    this.pisteGrid = new Grid(half);
    this.areaGrid = new Grid(half);
    this.eaveGrid = new Grid(half, FINE);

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
      this.boxes.push(x0, z0, x1, z1);
      this.buildingGrid.insertBox(i, x0 - 3, z0 - 3, x1 + 3, z1 + 3);
    });
    f.roads.forEach((r: RoadData, i) => segmentsOf(r.points, i, r.width / 2 + 1, this.roadSegs, this.roadGrid));
    this.roadSegs.forEach((sg, id) => {
      const m = this.roads[sg.owner].width / 2 + 14;
      this.nearRoadGrid.insertBox(id, Math.min(sg.ax, sg.bx) - m, Math.min(sg.az, sg.bz) - m, Math.max(sg.ax, sg.bx) + m, Math.max(sg.az, sg.bz) + m);
    });
    f.pistes.forEach((p, i) => {
      if (p.type !== "downhill" && p.type !== "snow_park") return;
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

  onXc(x: number, z: number, margin = 0): boolean {
    return (this.xc ??= xcNet(this.f)).at(x, z, this.xcHit, margin) !== null;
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

  isOnPath(x: number, z: number): boolean {
    const segs = this.roadGrid.at(x, z);
    if (!segs) return false;
    let path = false;
    for (const id of segs) {
      const s = this.roadSegs[id];
      if (distSqToSegment(x, z, s.ax, s.az, s.bx, s.bz) >= s.r2) continue;
      const k = this.roads[s.owner].kind;
      if (k !== "path" && k !== "track") return false;
      path = true;
    }
    return path;
  }

  nearBuilding(x: number, z: number, margin: number): boolean {
    const list = this.buildingGrid.at(x, z);
    if (!list) return false;
    const m2 = margin * margin,
      reach = margin + ROUNDING_M,
      box = this.boxes;
    for (const i of list) {
      const o = i * 4;
      if (x < box[o] - reach || z < box[o + 1] - reach || x > box[o + 2] + reach || z > box[o + 3] + reach) continue;
      const pts = this.buildings[i].points;
      if (pointInPolygon(x, z, pts)) return true;
      for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) if (distSqToSegment(x, z, pts[j][0], pts[j][1], pts[k][0], pts[k][1]) < m2) return true;
    }
    return false;
  }

  nearestRoad(x: number, z: number, skipOwner = -1, kinds?: ReadonlySet<string>): RoadHit | null {
    const list = this.nearRoadGrid.at(x, z);
    if (!list) return null;
    let best = -1,
      edge = Infinity;
    for (const id of list) {
      const sg = this.roadSegs[id];
      if (sg.owner === skipOwner) continue;
      const rd = this.roads[sg.owner];
      if (kinds && !kinds.has(rd.kind)) continue;
      const e = Math.sqrt(distSqToSegment(x, z, sg.ax, sg.az, sg.bx, sg.bz)) - rd.width / 2;
      if (e < edge) {
        edge = e;
        best = id;
      }
    }
    if (best < 0) return null;
    const { ax, az, bx, bz, owner } = this.roadSegs[best];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    return { edge, owner, dx: (bx - ax) / l, dz: (bz - az) / l, width: this.roads[owner].width };
  }

  onCarriageway(x: number, z: number): boolean {
    const road = this.nearestRoad(x, z);
    return road !== null && road.edge < 0;
  }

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

  addCircle(x: number, z: number, r: number, h?: number, ck = 0): void {
    const id = this.obstacles.length;
    this.obstacles.push({ x, z, hw: r, hd: 0, c: 1, s: 0, circle: true, h, ck });
    this.reaches.push(x, z, r + ROUNDING_M);
    this.obstacleGrid.insertBox(id, x - r - MARGIN, z - r - MARGIN, x + r + MARGIN, z + r + MARGIN);
    this.obstacleFine.insertBox(id, x - r - MARGIN, z - r - MARGIN, x + r + MARGIN, z + r + MARGIN);
  }

  addBox(x: number, z: number, hw: number, hd: number, yaw: number, h?: number, ck = 0, grid?: TopGrid): void {
    const id = this.obstacles.length;
    this.obstacles.push({ x, z, hw, hd, c: Math.cos(yaw), s: Math.sin(yaw), circle: false, h, ck, grid });
    this.reaches.push(x, z, hw + hd + ROUNDING_M);
    const r = Math.hypot(hw, hd) + MARGIN;
    this.obstacleGrid.insertBox(id, x - r, z - r, x + r, z + r);
    this.obstacleFine.insertBox(id, x - r, z - r, x + r, z + r);
  }

  /** The thing put up last lies on the ground, and a skier in the air passes over it. */
  lastIsLow(): void {
    this.obstacles[this.obstacles.length - 1].low = true;
  }

  moveObstacle(id: number, x: number, z: number): void {
    const o: { -readonly [K in keyof Obstacle]: Obstacle[K] } = this.obstacles[id];
    o.x = x;
    o.z = z;
    this.reaches[id * 3] = x;
    this.reaches[id * 3 + 1] = z;
    const r = (o.circle ? o.hw : Math.hypot(o.hw, o.hd)) + MARGIN;
    this.obstacleGrid.insertBox(id, x - r, z - r, x + r, z + r);
    this.obstacleFine.insertBox(id, x - r, z - r, x + r, z + r);
  }

  lengthenBox(id: number, hd: number): void {
    const o = this.obstacles[id];
    o.hd = Math.max(o.hd, hd);
    this.moveObstacle(id, o.x, o.z);
    this.reaches[id * 3 + 2] = o.hw + o.hd + ROUNDING_M;
  }

  dropObstacle(id: number): void {
    this.obstacles[id].hw = -1;
  }

  obstacleNear(x: number, z: number, r: number): boolean {
    // up to MARGIN both grids hold every obstacle in reach, and the fine one has far fewer others
    const list = (r <= MARGIN ? this.obstacleFine : this.obstacleGrid).at(x, z);
    if (!list) return false;
    for (const id of list) {
      const o = this.obstacles[id];
      if (o.hw < 0) continue;
      const ext = o.circle ? o.hw : Math.hypot(o.hw, o.hd);
      if ((o.x - x) ** 2 + (o.z - z) ** 2 < (ext + r) ** 2) return true;
    }
    return false;
  }

  get obstacleCount(): number {
    return this.obstacles.length;
  }

  groundAt: ((x: number, z: number) => number) | null = null;
  private bClimbs: (ReturnType<typeof buildingClimb> | undefined)[] = [];
  private bClimb(i: number): ReturnType<typeof buildingClimb> {
    return (this.bClimbs[i] ??= buildingClimb(this.buildings[i], this.groundAt!));
  }
  private wallTop(i: number, pos: THREE.Vector3, thrown: boolean): number {
    const { base, h } = this.bClimb(i);
    const gable = this.gables.get(i);
    if (!gable) return base + h - WALL_TOP_M;
    if (thrown) return Math.max(gable.eaveY - WALL_TOP_M, bareGableTop(gable, pos.x, pos.z) - THROWN_SINK_M);
    return Math.min(base + h, gable.eaveY) - WALL_TOP_M;
  }
  private gables = new Map<number, GableTop>();
  private eaves: { x: number; z: number; c: number; s: number; hw: number; hd: number; lo: number; hi: number; open: boolean }[] = [];
  shapeRoof(building: string, gable: GableTop): void {
    const i = this.buildings.findIndex((b) => b.id === building);
    if (i >= 0) this.gables.set(i, gable);
  }
  private isOver(o: Obstacle, pos: THREE.Vector3): boolean {
    return pos.y > Math.max(this.obsBase(o), this.groundAt?.(pos.x, pos.z) ?? 0) + o.h!;
  }

  private obsBase(o: Obstacle): number {
    return (o.base ??= this.groundAt ? this.groundAt(o.x, o.z) : 0);
  }
  private tops: Obstacle[] = [];
  private topGrid: Grid | null = null;
  addTop(x: number, z: number, hw: number, hd: number, yaw: number, h: number, ck = 0): void {
    const id = this.tops.length;
    this.tops.push({ x, z, hw, hd, c: Math.cos(yaw), s: Math.sin(yaw), circle: false, h, ck });
    const r = Math.hypot(hw, hd) + 2;
    (this.topGrid ??= new Grid(this.edge + 25)).insertBox(id, x - r, z - r, x + r, z + r);
  }
  private putShape(o: Obstacle, x: number, z: number, r: number, out: ClimbShape[], n: number): number {
    if (o.hw <= 0) return n;
    const wall = o.h === undefined;
    if (wall && o.circle && o.hw > 0.5) return n;
    const ext = (o.circle ? o.hw : Math.hypot(o.hw, o.hd)) + r;
    if (Math.abs(o.x - x) > ext || Math.abs(o.z - z) > ext) return n;
    const sh = (out[n] ??= { id: -1, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, base: 0, h: 0, ck: 0 });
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
    sh.gable = null;
    return n + 1;
  }
  climbShapes(x: number, z: number, r: number, out: ClimbShape[]): number {
    let n = 0;
    if (!this.groundAt) return 0;
    const ol = this.obstacleGrid.at(x, z);
    const near = this.reaches;
    if (ol)
      for (let k = 0; k < ol.length; k++) {
        const at = ol[k] * 3;
        const far = near[at + 2] + r;
        if (Math.abs(near[at] - x) > far || Math.abs(near[at + 1] - z) > far) continue;
        n = this.putShape(this.obstacles[ol[k]], x, z, r, out, n);
      }
    const tl = this.topGrid?.at(x, z);
    if (tl) for (const id of tl) n = this.putShape(this.tops[id], x, z, r, out, n);
    const bl = this.buildingGrid.at(x, z);
    if (bl)
      for (const i of bl) {
        if (this.pastBox(i, x, z, r) || !this.nearBuildingI(i, x, z, r)) continue;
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
        sh.gable = this.gables.get(i) ?? null;
      }
    return n;
  }
  private pastBox(i: number, x: number, z: number, room: number): boolean {
    const b = this.boxes,
      k = i * 4,
      m = room + ROUNDING_M;
    return x < b[k] - m || x > b[k + 2] + m || z < b[k + 1] - m || z > b[k + 3] + m;
  }
  private nearBuildingI(i: number, x: number, z: number, m: number): boolean {
    const pts = this.buildings[i].points;
    if (pointInPolygon(x, z, pts)) return true;
    for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) if (distSqToSegment(x, z, pts[j][0], pts[j][1], pts[k][0], pts[k][1]) < m * m) return true;
    return false;
  }

  /** Moves a camera away from the crossed log ends that stand out at a log house's corners, which the walls' own outline leaves out. */
  clearLogEnds(pos: THREE.Vector3): void {
    const list = this.buildingGrid.at(pos.x, pos.z);
    if (!list || !this.groundAt) return;
    for (const i of list) {
      const b = this.buildings[i];
      if (!hasLogEnds(b)) continue;
      const pts = b.points;
      const n = pts.length;
      for (let k = 0; k < n; k++) {
        const [x, z] = pts[k];
        const dx = pos.x - x,
          dz = pos.z - z;
        const d = Math.hypot(dx, dz);
        if (d >= LOG_END_ROOM_M || d < 1e-3 || !outerCorner(pts, k)) continue;
        const { base, h } = this.bClimb(i);
        const under = Math.min(1, Math.max(0, base + h + LOG_END_ROOM_M - pos.y));
        const push = ((LOG_END_ROOM_M - d) / d) * under;
        pos.x += dx * push;
        pos.z += dz * push;
      }
    }
  }

  /** A small roof that stands out where nothing solid is, from `lo` to `hi` in world height. */
  addEave(x: number, z: number, yaw: number, hw: number, hd: number, lo: number, hi: number, open = false): void {
    this.eaves.push({ x, z, c: Math.cos(yaw), s: Math.sin(yaw), hw, hd, lo, hi, open });
    const reach = Math.hypot(hw, hd) + NEAR_EDGE_M;
    this.eaveGrid.insertBox(this.eaves.length - 1, x - reach, z - reach, x + reach, z + reach);
  }

  /** The edge of a house's roof with its icicles: a camera keeps its near edge off them, and may well look out from under them. */
  addRoofEdge(ax: number, az: number, bx: number, bz: number, lo: number, hi: number): void {
    this.addEave((ax + bx) / 2, (az + bz) / 2, Math.atan2(az - bz, bx - ax), Math.hypot(bx - ax, bz - az) / 2, 0, lo, hi, true);
  }

  /** Moves a camera so far from what stands out over it that none of it is cut open by the picture's near edge. */
  clearEaves(pos: THREE.Vector3): void {
    const near = this.eaveGrid.at(pos.x, pos.z);
    if (!near) return;
    for (const i of near) {
      const e = this.eaves[i];
      const dx = pos.x - e.x,
        dz = pos.z - e.z;
      const u = dx * e.c - dz * e.s,
        v = dx * e.s + dz * e.c;
      const outU = u - Math.max(-e.hw, Math.min(e.hw, u)),
        outV = v - Math.max(-e.hd, Math.min(e.hd, v)),
        outY = pos.y - Math.max(e.lo, Math.min(e.hi, pos.y));
      const d = Math.hypot(outU, outV, outY);
      if (d >= NEAR_EDGE_M || d < 1e-3) continue;
      const push = (NEAR_EDGE_M - d) / d;
      pos.x += (outU * e.c + outV * e.s) * push;
      pos.y += outY * push;
      pos.z += (outV * e.c - outU * e.s) * push;
    }
  }

  /** Whether a camera here would be in a door's canopy, a balcony or a shed's roof. */
  inEave(x: number, y: number, z: number): boolean {
    const near = this.eaveGrid.at(x, z);
    if (!near) return false;
    for (const i of near) {
      const e = this.eaves[i];
      if (e.open || y <= e.lo - EAVE_ROOM_M || y >= e.hi + EAVE_ROOM_M) continue;
      const dx = x - e.x,
        dz = z - e.z;
      if (Math.abs(dx * e.c - dz * e.s) < e.hw + EAVE_SIDE_M && Math.abs(dx * e.s + dz * e.c) < e.hd + EAVE_SIDE_M) return true;
    }
    return false;
  }

  shotBlocked(x: number, z: number, h: number): boolean {
    const list = this.obstacleGrid.at(x, z);
    if (list)
      for (const id of list) {
        const o = this.obstacles[id];
        if (o.hw < 0) continue;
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

  private collideObstacles(pos: THREE.Vector3, radius: number, feetY?: number, thrown = false): boolean {
    const list = (radius <= FINE_BODY ? this.obstacleFine : this.obstacleGrid).at(pos.x, pos.z);
    if (!list) return false;
    let hit = false;
    const near = this.reaches,
      wide = 2 * radius;
    for (let k = 0; k < list.length; k++) {
      const id = list[k],
        at = id * 3;
      const far = near[at + 2] + wide;
      if (Math.abs(pos.x - near[at]) >= far || Math.abs(pos.z - near[at + 1]) >= far) continue;
      const o = this.obstacles[id];
      if (o.hw < 0) continue;
      const rx = pos.x - o.x,
        rz = pos.z - o.z;
      const reach = o.circle ? o.hw + radius : o.hw + o.hd + 2 * radius;
      if (rx >= reach || rx <= -reach || rz >= reach || rz <= -reach) continue;
      if (o.low && feetY === undefined && this.isOver(o, pos)) continue;
      if (
        feetY !== undefined &&
        o.h !== undefined &&
        o.hw > 0 &&
        feetY >=
          this.obsBase(o) +
            (o.circle ? o.h : profileTop(o.h, o.ck ?? 0, o.hd, (pos.x - o.x) * o.s + (pos.z - o.z) * o.c, (pos.x - o.x) * o.c - (pos.z - o.z) * o.s, o.grid)) -
            (thrown ? 0 : CLIMB_STEP)
      )
        continue;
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
      pos.x = o.x + nx * o.c + nz * o.s;
      pos.z = o.z - nx * o.s + nz * o.c;
      hit = true;
    }
    return hit;
  }

  collide(pos: THREE.Vector3, radius: number, feetY?: number, thrown = false): boolean {
    let hit = false;
    for (let pass = 0; pass < 4; pass++) {
      const x0 = pos.x,
        z0 = pos.z;
      if (!this.collideOnce(pos, radius, feetY, thrown)) break;
      hit = true;
      if (Math.abs(pos.x - x0) + Math.abs(pos.z - z0) < 1e-4) break;
    }
    return hit;
  }

  private collideOnce(pos: THREE.Vector3, radius: number, feetY?: number, thrown = false): boolean {
    let hit = false;
    const e = this.edge;
    if (pos.x < -e || pos.x > e || pos.z < -e || pos.z > e) {
      pos.x = Math.max(-e, Math.min(e, pos.x));
      pos.z = Math.max(-e, Math.min(e, pos.z));
      hit = true;
    }
    if (this.collideObstacles(pos, radius, feetY, thrown)) hit = true;
    return this.collideBuildings(pos, radius, feetY, thrown) || hit;
  }

  collideBuildings(pos: THREE.Vector3, radius: number, feetY?: number, thrown = false): boolean {
    let hit = false;
    const list = this.buildingGrid.at(pos.x, pos.z);
    if (!list) return hit;
    for (const i of list) {
      if (this.pastBox(i, pos.x, pos.z, radius)) continue;
      if (feetY !== undefined && this.groundAt && feetY >= this.wallTop(i, pos, thrown)) continue;
      const pts = this.buildings[i].points;
      const px = pos.x,
        pz = pos.z;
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
