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
/** a fallen body cannot steer, so it is led round a friend from this many seconds away */
const LEAD_S = 0.25;
/** hips to chest, or to knees, of somebody who lies */
const LYING_HALF_M = 0.55;
/** a fall that brushes a friend by no more than this slides on */
const BRUSH_M = 0.1;
/** height a slope gains or loses per metre on the way to a friend */
const SLOPE = 0.5;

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

/** Keeps a falling player, who lies along `yaw`, out of a friend's body: led round them at speed, stopped against them when slow. */
export function pushFallen(p: Mover, v: { vx: number; vz: number }, yaw: number, x: number, z: number, dt: number): boolean {
  const dx = x - p.x;
  const dz = z - p.z;
  const speed = Math.hypot(v.vx, v.vz);
  if (speed <= GLIDE_MPS) {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const along = Math.max(-LYING_HALF_M, Math.min(LYING_HALF_M, dx * fx + dz * fz));
    return pushFromBody(p, v, x - fx * along, z - fz * along, BODY_GAP_M, false, dt);
  }
  const ux = v.vx / speed;
  const uz = v.vz / speed;
  const ahead = dx * ux + dz * uz;
  if (ahead < -BODY_GAP_M || ahead > speed * LEAD_S + BODY_GAP_M) return false;
  const aside = dx * uz - dz * ux;
  const short = BODY_GAP_M - Math.abs(aside);
  if (short <= 0) return false;
  const left = Math.max(dt, (ahead - LYING_HALF_M) / speed);
  const step = Math.min((short * dt) / left, MOST_MPS * dt) * (aside < 0 ? -1 : 1);
  p.x -= uz * step;
  p.z += ux * step;
  return true;
}

/** Slows a falling player whom a wall keeps from getting round a friend at `x`, `z`, so that they stop against them. */
export function brakeFall(p: Mover, v: { vx: number; vz: number }, x: number, z: number, dt: number): void {
  const speed = Math.hypot(v.vx, v.vz);
  const dx = x - p.x;
  const dz = z - p.z;
  if (speed <= GLIDE_MPS || Math.hypot(dx, dz) > BODY_GAP_M + LYING_HALF_M + speed * dt) return;
  if (Math.abs(dx * v.vz - dz * v.vx) / speed > BODY_GAP_M - BRUSH_M) return;
  v.vx *= GLIDE_MPS / speed;
  v.vz *= GLIDE_MPS / speed;
}

/** How much higher or lower than level ground a friend may stand and still be in the way of somebody sliding towards them. */
export const slopeRoom = (p: Mover, x: number, z: number): number => SLOPE * Math.hypot(x - p.x, z - p.z);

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
