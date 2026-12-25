import type { VehicleState } from "../sim/driveTypes";

export type SolidCar = Pick<VehicleState, "kind" | "x" | "z" | "yaw"> & { y: number };

/** Friends' vehicles as drawn, for whatever flies or walks into them. */
export const friendCars: SolidCar[] = [];

const pool: SolidCar[] = [];

export function setFriendCar(i: number, c: Readonly<SolidCar> & { seatUp?: number }): void {
  pool[i] ??= { kind: c.kind, x: 0, y: 0, z: 0, yaw: 0 };
  const car = pool[i];
  car.kind = c.kind;
  car.x = c.x;
  car.y = c.y - (c.seatUp ?? 0);
  car.z = c.z;
  car.yaw = c.yaw;
  friendCars[i] = car;
}

/** Number `i` of my own world's vehicles followed by the friends'. */
export const anyCar = (mine: readonly SolidCar[], i: number): SolidCar => (i < mine.length ? mine[i] : friendCars[i - mine.length]);

export interface Mover {
  x: number;
  z: number;
}

/** centre to centre */
export const BODY_GAP_M = 0.72;
export const ROOM_GAP_M = 0.58;
export const SEATED_GAP_M = 0.45;
export const SAME_LEVEL_M = 1.2;
/** feet this far over a friend's come down on their head: whoever is in the air is turned aside before that */
export const OVER_HEAD_M = 1.9;
/** seconds of pushing on the spot after which a friend, or their vehicle, lets the pusher through, so that nobody can shut anybody in */
export const LET_THROUGH_S = 2;
export const CAR_LETS_THROUGH_S = 5;
const ON_THE_SPOT_M = 0.5;
/** seconds without touching before a push counts as over */
const LET_GO_S = 0.3;
/** a little over the running speed: a deep overlap opens at a walk instead of in one jump */
const MOST_MPS = 9;
/** above this a skier is turned aside, not braked: the friend is drawn a moment late */
const GLIDE_MPS = 3;

const near = (a: number, b: number, gap: number): boolean => a - b < gap && b - a < gap;

/** Moves `p` out of a friend's body and takes the speed towards it away. Returns whether they touched. */
export function pushFromBody(p: Mover, v: { vx: number; vz: number }, x: number, z: number, gap: number, skiing: boolean, dt: number): boolean {
  if (!near(p.x, x, gap) || !near(p.z, z, gap)) return false;
  let nx = p.x - x;
  let nz = p.z - z;
  const d = Math.hypot(nx, nz);
  if (d >= gap) return false;
  const speed = Math.hypot(v.vx, v.vz);
  if (d > 1e-3) {
    nx /= d;
    nz /= d;
  } else {
    nx = speed > 0.1 ? -v.vx / speed : 1;
    nz = speed > 0.1 ? -v.vz / speed : 0;
  }
  const step = Math.min(gap - d, MOST_MPS * dt);
  if (skiing && speed > GLIDE_MPS) {
    const sx = -v.vz / speed;
    const sz = v.vx / speed;
    const side = nx * sx + nz * sz < 0 ? -1 : 1;
    p.x += sx * side * step;
    p.z += sz * side * step;
    return true;
  }
  p.x += nx * step;
  p.z += nz * step;
  const into = v.vx * nx + v.vz * nz;
  if (into < 0) {
    v.vx -= nx * into;
    v.vz -= nz * into;
  }
  return true;
}

/** Remembers how long the player has pushed on the spot, and which friends let them through until the two are apart. */
export class LetThrough {
  private readonly open = new Set<number>();
  private pushed = 0;
  private apart = 0;
  private x = 0;
  private z = 0;

  lets(id: number): boolean {
    return this.open.has(id);
  }

  /** called for a friend who is not touched any more */
  clear(id: number): void {
    this.open.delete(id);
  }

  reset(): void {
    this.open.clear();
    this.pushed = this.apart = 0;
  }

  /** `touching`: the friends in the way, of whom the first `n` count; `after`: the seconds it takes them to give way */
  step(touching: readonly number[], n: number, p: Mover, dt: number, after: number): void {
    if (!n) {
      this.apart += dt;
      if (this.apart > LET_GO_S) this.pushed = 0;
      return;
    }
    this.apart = 0;
    if (this.pushed === 0 || Math.hypot(p.x - this.x, p.z - this.z) > ON_THE_SPOT_M) {
      this.x = p.x;
      this.z = p.z;
      this.pushed = 0;
    }
    this.pushed += dt;
    if (this.pushed < after) return;
    for (let i = 0; i < n; i++) this.open.add(touching[i]);
    this.pushed = 0;
  }
}
