import type * as THREE from "three";
import type { BuiltInterior } from "./buildTypes";
import type { InteriorLayout } from "./layoutTypes";

const CELL = 0.15;
/** Closer together than the cubes, or air leaks in between. */
const STEP = 0.09;
const LOW = 0.5;
const HIGH = 3.5;
/** Nothing is nearer to the camera than this, in metres: less than a cube, or it looks past one. */
const LENS_R = 0.14;
const DOOR_TOP = 1.95;
const AIR = 1;
const THING = 2;

/** The furniture of a room as small cubes, to keep the camera out of it. */
export class CameraRoom {
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly ny = Math.ceil((HIGH - LOW) / CELL);
  private readonly cells: Uint8Array;

  constructor(
    private readonly lay: InteriorLayout,
    { solid, thingsFrom }: Pick<BuiltInterior, "solid" | "thingsFrom">,
  ) {
    const rooms = lay.rooms.filter((r) => !r.closed);
    this.x0 = Math.min(...rooms.map((r) => r.x0)) - CELL * 2;
    this.z0 = Math.min(...rooms.map((r) => r.z0)) - CELL * 2;
    this.nx = Math.ceil((Math.max(...rooms.map((r) => r.x1)) - this.x0) / CELL) + 2;
    this.nz = Math.ceil((Math.max(...rooms.map((r) => r.z1)) - this.z0) / CELL) + 2;
    this.cells = new Uint8Array(this.nx * this.ny * this.nz);
    if (solid) this.fill(solid, thingsFrom);
    this.airFromOutside();
  }

  /** Whether a camera here is inside something or touches it. */
  taken(x: number, y: number, z: number): boolean {
    const R = LENS_R;
    return (
      this.solid(x, y, z) ||
      this.solid(x - R, y, z) ||
      this.solid(x + R, y, z) ||
      this.solid(x, y - R, z) ||
      this.solid(x, y + R, z) ||
      this.solid(x, y, z - R) ||
      this.solid(x, y, z + R) ||
      this.overDoor(x, y, z)
    );
  }

  /** How far a camera may go back from `x`, `y`, `z` before the wall round a doorway comes in between. */
  sightTo(x: number, y: number, z: number, sx: number, sy: number, sz: number, dist: number): number {
    for (const o of this.lay.openings) {
      if (!o.walk || o.exit) continue;
      const alongX = o.axis === "x";
      const d = alongX ? (o.z - z) / sz : (o.x - x) / sx;
      if (!(d > 0.1 && d < dist)) continue;
      const along = Math.abs(alongX ? x + sx * d - o.x : z + sz * d - o.z);
      if (along < o.w / 2 + 0.6 && (along > o.w / 2 - 0.1 || y + sy * d > DOOR_TOP)) dist = Math.max(0.35, d - 0.25);
    }
    return dist;
  }

  private overDoor(x: number, y: number, z: number): boolean {
    if (y < DOOR_TOP) return false;
    for (const o of this.lay.openings) {
      if (!o.walk) continue;
      const along = o.axis === "x" ? x - o.x : z - o.z,
        through = o.axis === "x" ? z - o.z : x - o.x;
      if (Math.abs(through) < 0.3 && Math.abs(along) < o.w / 2 + 0.3) return true;
    }
    return false;
  }

  private solid(x: number, y: number, z: number): boolean {
    const i = Math.floor((x - this.x0) / CELL),
      j = Math.floor((y - LOW) / CELL),
      k = Math.floor((z - this.z0) / CELL);
    if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) return false;
    return this.cells[(j * this.nz + k) * this.nx + i] !== AIR;
  }

  private mark(x: number, y: number, z: number): void {
    const i = Math.floor((x - this.x0) / CELL),
      j = Math.floor((y - LOW) / CELL),
      k = Math.floor((z - this.z0) / CELL);
    if (i < 1 || j < 0 || k < 1 || i >= this.nx - 1 || j >= this.ny || k >= this.nz - 1) return;
    this.cells[(j * this.nz + k) * this.nx + i] = THING;
  }

  private fill(solid: THREE.BufferGeometry, from: number): void {
    const at = solid.getAttribute("position").array,
      index = solid.getIndex()!.array;
    for (let t = from; t < index.length; t += 3) {
      const a = index[t] * 3,
        b = index[t + 1] * 3,
        c = index[t + 2] * 3;
      const ax = at[a],
        ay = at[a + 1],
        az = at[a + 2];
      const ux = at[b] - ax,
        uy = at[b + 1] - ay,
        uz = at[b + 2] - az,
        vx = at[c] - ax,
        vy = at[c + 1] - ay,
        vz = at[c + 2] - az;
      if (Math.max(ay, ay + uy, ay + vy) < LOW || Math.min(ay, ay + uy, ay + vy) > HIGH) continue;
      const nu = Math.max(1, Math.ceil(Math.hypot(ux, uy, uz) / STEP)),
        nv = Math.max(1, Math.ceil(Math.hypot(vx, vy, vz) / STEP));
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        for (let j = 0; j <= nv; j++) {
          const v = (j / nv) * (1 - u);
          this.mark(ax + ux * u + vx * v, ay + uy * u + vy * v, az + uz * u + vz * v);
        }
      }
    }
  }

  /** What air from outside does not reach is the inside of something. */
  private airFromOutside(): void {
    const { cells, nx, ny, nz } = this;
    const layer = nx * nz;
    const edge = new Int32Array(cells.length);
    let n = 0;
    const visit = (c: number): void => {
      if (cells[c]) return;
      cells[c] = AIR;
      edge[n++] = c;
    };
    for (let j = 0; j < ny; j++) visit(j * layer);
    while (n) {
      const c = edge[--n];
      const at = c % layer,
        i = at % nx;
      if (i > 0) visit(c - 1);
      if (i < nx - 1) visit(c + 1);
      if (at >= nx) visit(c - nx);
      if (at < layer - nx) visit(c + nx);
      if (c >= layer) visit(c - layer);
      if (c < cells.length - layer) visit(c + layer);
    }
  }
}
