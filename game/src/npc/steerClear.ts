import type { Body } from "./common";

export const CELL_M = 2.5;
const BUCKETS = 1024;
const LOOK_M = 2.7;
const CAR_LOOK_M = 4;
const ELBOW_M = 0.12;
const MAX_ASIDE_M = 2.6;
const WIDEST_M = 0.9;
/** m/s below which someone going the same way is not being caught up with */
const CATCHING_UP = 0.15;
const MAX_GAPS = 48;

export interface Mover extends Body {
  moving: number;
}

export interface CarSpot {
  x: number;
  z: number;
  yaw: number;
  v: number;
}
export type CarFoot = readonly [number, number, number];

const roomier = (a: Int32Array): Int32Array<ArrayBuffer> => {
  const b = new Int32Array(a.length * 2);
  b.set(a);
  return b;
};
const slot = (ix: number, iz: number): number => ((ix * 73856093) ^ (iz * 19349663)) & (BUCKETS - 1);

/** Who and what stands near the player, for walkers who go round it. */
export class Surroundings {
  readonly bodies: Body[] = [];
  /** The first this many of `bodies` are walkers, who can be moved; the rest stay where they are. */
  movable = 0;
  readonly cars: CarSpot[] = [];
  readonly feet: CarFoot[] = [];
  private n = 0;
  private readonly heads = new Int32Array(BUCKETS);
  private next = new Int32Array(512);
  private cx = new Int32Array(512);
  private cz = new Int32Array(512);
  private readonly from = new Float64Array(MAX_GAPS);
  private readonly to = new Float64Array(MAX_GAPS);
  private gaps = 0;

  clear(): void {
    this.n = 0;
    this.movable = 0;
    this.heads.fill(-1);
  }

  add(b: Body, movable: boolean): void {
    const i = this.n++;
    if (i >= this.next.length) {
      this.next = roomier(this.next);
      this.cx = roomier(this.cx);
      this.cz = roomier(this.cz);
    }
    this.bodies[i] = b;
    if (movable) this.movable = this.n;
    const h = slot((this.cx[i] = Math.floor(b.x / CELL_M)), (this.cz[i] = Math.floor(b.z / CELL_M)));
    this.next[i] = this.heads[h];
    this.heads[h] = i;
  }

  done(): void {
    this.bodies.length = this.n;
  }

  first(ix: number, iz: number): number {
    return this.within(this.heads[slot(ix, iz)], ix, iz);
  }
  after(i: number, ix: number, iz: number): number {
    return this.within(this.next[i], ix, iz);
  }
  private within(i: number, ix: number, iz: number): number {
    while (i >= 0 && (this.cx[i] !== ix || this.cz[i] !== iz)) i = this.next[i];
    return i;
  }

  /**
   * How far to the right of the line through (lx, lz) along (fx, fz) `p` has to go to miss who is ahead: 0 when the line is free.
   * `wide` is the room they need besides their own, `now` how far aside they already are, `far` how much of the way is left.
   */
  aside(p: Mover, lx: number, lz: number, fx: number, fz: number, wide: number, now: number, far: number): number {
    this.gaps = 0;
    const look = Math.min(LOOK_M, far);
    const cx = Math.floor(p.x / CELL_M),
      cz = Math.floor(p.z / CELL_M);
    for (let ix = cx - 1; ix <= cx + 1; ix++)
      for (let iz = cz - 1; iz <= cz + 1; iz++)
        for (let i = this.first(ix, iz); i >= 0; i = this.after(i, ix, iz)) {
          const q = this.bodies[i];
          if (q === p) continue;
          if (p.friends && q.friends === p.friends) continue;
          const ahead = (q.x - p.x) * fx + (q.z - p.z) * fz;
          if (ahead < 0 || ahead > look || Math.abs(q.y - p.y) > 1.5) continue;
          const theirs = i < this.movable ? (q as Mover).moving * -(Math.sin(q.yaw) * fx + Math.cos(q.yaw) * fz) : 0;
          if (theirs > 0 && p.moving - theirs < CATCHING_UP) continue;
          const at = (q.z - lz) * fx - (q.x - lx) * fz;
          this.block(at, p.r + Math.min(q.r, WIDEST_M) + ELBOW_M + wide);
        }
    for (let i = 0; i < this.cars.length; i++) {
      const v = this.cars[i];
      const dx = v.x - p.x,
        dz = v.z - p.z;
      if (Math.abs(dx) > 12 || Math.abs(dz) > 12) continue;
      const f = this.feet[i];
      const along = Math.abs(Math.sin(v.yaw) * fx + Math.cos(v.yaw) * fz),
        across = Math.abs(Math.cos(v.yaw) * fx - Math.sin(v.yaw) * fz);
      const long = Math.max(f[1], f[2]);
      const reach = along * long + across * f[0],
        side = across * long + along * f[0];
      const ahead = dx * fx + dz * fz;
      if (ahead < -reach || ahead - reach > Math.min(CAR_LOOK_M, far)) continue;
      this.block((v.z - lz) * fx - (v.x - lx) * fz, side + p.r + wide);
    }
    return this.gaps ? this.nearestGap(now) : 0;
  }

  private block(at: number, half: number): void {
    if (this.gaps >= MAX_GAPS || Math.abs(at) - half > MAX_ASIDE_M) return;
    this.from[this.gaps] = at - half;
    this.to[this.gaps++] = at + half;
  }

  private open(o: number): boolean {
    for (let i = 0; i < this.gaps; i++) if (o > this.from[i] + 1e-6 && o < this.to[i] - 1e-6) return false;
    return true;
  }

  private nearestGap(now: number): number {
    if (this.open(0)) return 0;
    let best = NaN,
      least = Infinity;
    for (let i = 0; i < this.gaps * 2; i++) {
      const o = i & 1 ? this.from[i >> 1] : this.to[i >> 1];
      if (Math.abs(o) > MAX_ASIDE_M || !this.open(o)) continue;
      // meeting head on, both keep to the right
      const cost = Math.abs(o) + 0.4 * Math.abs(o - now) - (o > 0 ? 0.05 : 0);
      if (cost < least) {
        least = cost;
        best = o;
      }
    }
    return Number.isNaN(best) ? now : best;
  }
}
