import type { Collider } from "./layout";
import { chairsOf, type Chair } from "./furniture";
import type { InteriorLayout, Rect } from "./layoutTypes";

const CELL = 0.2;
/** Room a walking guest needs to either side. */
const BODY_R = 0.22;
/** From a seat to the first free floor people squeeze past the table. */
const SQUEEZE_R = 0.1;
const OFF_SEAT_M = 1.3;
/** The chair they get up from does not stand in their way. */
const OWN_CHAIR_M = 0.4;
const LOOK_M = 0.1;
const LEVEL_M = 0.1;
const FAR = 0xffff;

export interface WayPoint {
  x: number;
  z: number;
  /** metres from the start */
  at: number;
}
export type Way = readonly WayPoint[];

/** The ways round the furniture to the door, from anywhere in the room. */
export class WaysOut {
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly steps: Uint16Array;
  private readonly chairs: Chair[];
  private readonly at = { x: 0, z: 0 };

  constructor(
    lay: InteriorLayout,
    private readonly col: Collider,
  ) {
    this.chairs = chairsOf(lay);
    const doors = lay.points.filter((p) => p.kind === "exit");
    const rooms: Rect[] = lay.rooms.filter((r) => !r.closed && doors.some((d) => d.x >= r.x0 && d.x <= r.x1 && d.z >= r.z0 && d.z <= r.z1));
    this.x0 = Math.min(...rooms.map((r) => r.x0));
    this.z0 = Math.min(...rooms.map((r) => r.z0));
    this.nx = rooms.length ? Math.ceil((Math.max(...rooms.map((r) => r.x1)) - this.x0) / CELL) : 0;
    this.nz = rooms.length ? Math.ceil((Math.max(...rooms.map((r) => r.z1)) - this.z0) / CELL) : 0;
    this.steps = new Uint16Array(this.nx * this.nz).fill(FAR);
    let edge: number[] = [];
    for (const d of doors) {
      const c = this.nearestFree(d.x, d.z);
      if (c >= 0) (this.steps[c] = 0), edge.push(c);
    }
    for (let far = 1; edge.length; far++) {
      const next: number[] = [];
      for (const c of edge)
        for (const n of this.beside(c)) {
          if (this.steps[n] !== FAR || !this.free(this.cx(n), this.cz(n), BODY_R)) continue;
          this.steps[n] = far;
          next.push(n);
        }
      edge = next;
    }
  }

  /** The way from a place to the door, or null when there is none. */
  from(x: number, z: number): Way | null {
    let c = -1,
      best = OFF_SEAT_M;
    this.around(x, z, OFF_SEAT_M, (n, d) => {
      if (d < best && this.steps[n] !== FAR && this.clear(x, z, this.cx(n), this.cz(n), SQUEEZE_R, OWN_CHAIR_M)) (best = d), (c = n);
    });
    if (c < 0) return null;
    const cells = [c];
    while (this.steps[c] > 0) {
      const down: number = this.beside(c).find((n) => this.steps[n] < this.steps[c]) ?? -1;
      if (down < 0) return null;
      cells.push((c = down));
    }
    const way: WayPoint[] = [{ x, z, at: 0 }];
    const add = (n: number): void => {
      const last = way[way.length - 1],
        px = this.cx(n),
        pz = this.cz(n);
      way.push({ x: px, z: pz, at: last.at + Math.hypot(px - last.x, pz - last.z) });
    };
    add(cells[0]);
    for (let i = 0; i < cells.length - 1; ) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.clear(this.cx(cells[i]), this.cz(cells[i]), this.cx(cells[j]), this.cz(cells[j]), BODY_R)) j--;
      add(cells[j]);
      i = j;
    }
    return way;
  }

  private cx = (c: number): number => this.x0 + ((c % this.nx) + 0.5) * CELL;
  private cz = (c: number): number => this.z0 + (Math.floor(c / this.nx) + 0.5) * CELL;

  private beside(c: number): number[] {
    const i = c % this.nx;
    return [i > 0 ? c - 1 : -1, i < this.nx - 1 ? c + 1 : -1, c - this.nx, c + this.nx].filter((n) => n >= 0 && n < this.steps.length);
  }

  private around(x: number, z: number, r: number, see: (cell: number, d: number) => void): void {
    const i0 = Math.max(0, Math.floor((x - r - this.x0) / CELL)),
      i1 = Math.min(this.nx - 1, Math.floor((x + r - this.x0) / CELL));
    const j0 = Math.max(0, Math.floor((z - r - this.z0) / CELL)),
      j1 = Math.min(this.nz - 1, Math.floor((z + r - this.z0) / CELL));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c = j * this.nx + i;
        see(c, Math.hypot(this.cx(c) - x, this.cz(c) - z));
      }
  }

  private nearestFree(x: number, z: number): number {
    let c = -1,
      best = OFF_SEAT_M;
    this.around(x, z, OFF_SEAT_M, (n, d) => {
      if (d < best && this.free(this.cx(n), this.cz(n), BODY_R)) (best = d), (c = n);
    });
    return c;
  }

  private free(x: number, z: number, r: number): boolean {
    this.at.x = x;
    this.at.z = z;
    if (this.chairs.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + r)) return false;
    return this.col.open(x, z, 0.1) && !this.col.collide(this.at, r) && this.col.floorAt(x, z) < LEVEL_M;
  }

  private clear(x0: number, z0: number, x1: number, z1: number, r: number, from = 0): boolean {
    const far = Math.hypot(x1 - x0, z1 - z0),
      n = Math.ceil(far / LOOK_M);
    for (let i = 1; i <= n; i++) if ((far * i) / n >= from) if (!this.free(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, r)) return false;
    return true;
  }
}

/** The part of a way already walked, turned round. */
export function wayBack(way: Way, gone: number): Way {
  const here = alongWay(way, gone, { x: 0, z: 0 });
  const back: WayPoint[] = [{ ...here, at: 0 }];
  for (let i = way.length - 1; i >= 0; i--) if (way[i].at < gone) back.push({ x: way[i].x, z: way[i].z, at: gone - way[i].at });
  return back;
}

export function alongWay<P extends { x: number; z: number }>(way: Way, gone: number, out: P): P {
  let i = 1;
  while (i < way.length - 1 && way[i].at < gone) i++;
  const a = way[i - 1],
    b = way[i] ?? a;
  const k = b.at > a.at ? Math.min(1, Math.max(0, (gone - a.at) / (b.at - a.at))) : 1;
  out.x = a.x + (b.x - a.x) * k;
  out.z = a.z + (b.z - a.z) * k;
  return out;
}
