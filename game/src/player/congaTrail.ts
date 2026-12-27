export const TRAIL_STEP = 0.35;
export const GAP_P = 0.85;
export const GAP_NPC = 0.72;
/** Room for a full line behind a leader who has not walked yet. */
export const LAID_MAX = 48;

const BODY_R = 0.3;
const CLEAR_M = 0.6;
const TURN = Math.PI / 12;
const TURNS = 8;
/** steps: with less behind the leader the line starts off another way */
const SHORT = 12;
const START_TURN = Math.PI / 4;
const START_TURNS = 7;

export type Collide = (pos: { x: number; y: number; z: number }, r: number) => boolean;

const probe = { x: 0, y: 0, z: 0 };

/** Lays a path backwards from somebody who stands still, bending along walls. `out` holds x and z of every step from the nearest on; returns how many fitted. */
export function layBehind(x: number, z: number, yaw: number, max: number, collide: Collide, out: Float32Array): number {
  let most = layFrom(x, z, yaw, max, collide, out);
  let best = yaw;
  for (let k = 1; k <= START_TURNS && most < Math.min(max, SHORT); k++) {
    const way = yaw + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * START_TURN;
    const n = layFrom(x, z, way, max, collide, out);
    if (n > most) (most = n), (best = way);
  }
  return layFrom(x, z, best, max, collide, out);
}

function layFrom(x: number, z: number, yaw: number, max: number, collide: Collide, out: Float32Array): number {
  let heading = yaw + Math.PI;
  let px = x;
  let pz = z;
  const clear = (cx: number, cz: number): boolean => {
    probe.x = cx;
    probe.y = 0;
    probe.z = cz;
    return !collide(probe, BODY_R);
  };
  const fits = (h: number, n: number): boolean => {
    const qx = px - Math.sin(h) * TRAIL_STEP;
    const qz = pz - Math.cos(h) * TRAIL_STEP;
    for (let i = -1; i < n - 2; i++) {
      const dx = qx - (i < 0 ? x : out[i * 2]);
      const dz = qz - (i < 0 ? z : out[i * 2 + 1]);
      if (dx * dx + dz * dz < CLEAR_M * CLEAR_M) return false;
    }
    return clear((px + qx) / 2, (pz + qz) / 2) && clear(qx, qz);
  };
  for (let n = 0; n < max; n++) {
    let found = false;
    for (let k = 0; k <= TURNS * 2 && !found; k++) {
      const h = heading + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * TURN;
      if (!fits(h, n)) continue;
      found = true;
      heading = h;
    }
    if (!found) return n;
    px -= Math.sin(heading) * TRAIL_STEP;
    pz -= Math.cos(heading) * TRAIL_STEP;
    out[n * 2] = px;
    out[n * 2 + 1] = pz;
  }
  return max;
}

const TRAIL_N = 128;
const NUDGE_M = 0.1;
const WALKED_OFF_M = 1;

export interface Ground {
  collide: Collide;
  heightAt(x: number, z: number): number;
}

export interface Trail {
  a: Float32Array;
  n: number;
  c: number;
  hx: number;
  hy: number;
  hz: number;
  room: string;
  yaw: number;
  /** where the line was laid out, until the leader has walked off from there */
  from: { x: number; z: number } | null;
  /** the room was not loaded here yet, so nothing is laid behind the leader */
  bare: boolean;
}
export const newTrail = (): Trail => ({ a: new Float32Array(TRAIL_N * 3), n: 0, c: 0, hx: 0, hy: 0, hz: 0, room: "", yaw: 0, from: null, bare: false });

const laid = new Float32Array(LAID_MAX * 2);

export function trailReset(t: Trail, x: number, y: number, z: number, room: string, yaw: number, ground: Ground | null): void {
  t.n = 0;
  t.a[0] = t.hx = x;
  t.a[1] = t.hy = y;
  t.a[2] = t.hz = z;
  t.room = room;
  t.yaw = yaw;
  t.from = { x, z };
  t.bare = true;
  t.c = 1;
  if (ground) layOn(t, ground);
}

/** Lays the path on from the far end of what the leader has walked. */
function layOn(t: Trail, ground: Ground): void {
  t.bare = false;
  const end = t.n - t.c + 1 + TRAIL_N;
  const e = (end % TRAIL_N) * 3;
  const n = layBehind(t.a[e], t.a[e + 2], t.yaw, Math.min(LAID_MAX, TRAIL_N - t.c), ground.collide, laid);
  for (let k = 0; k < n; k++) {
    const i = ((end - 1 - k) % TRAIL_N) * 3;
    t.a[i] = laid[k * 2];
    t.a[i + 1] = ground.heightAt(laid[k * 2], laid[k * 2 + 1]);
    t.a[i + 2] = laid[k * 2 + 1];
  }
  t.c += n;
}

/** Follows the leader. Until they have walked off, a small step (a friend brushing past) moves the whole line along, or it would be left with a kink. */
export function trailFollow(t: Trail, x: number, y: number, z: number, room: string, yaw: number, world: { ground(room: string): Ground | null }): void {
  if (t.c === 0 || room !== t.room || Math.abs(x - t.hx) + Math.abs(z - t.hz) > 6) return trailReset(t, x, y, z, room, yaw, world.ground(room));
  if (t.bare) {
    const ground = world.ground(room);
    if (ground) layOn(t, ground);
  }
  const { from } = t;
  if (from) {
    if (Math.hypot(x - from.x, z - from.z) > WALKED_OFF_M) t.from = null;
    else if (Math.hypot(x - t.a[t.n * 3], z - t.a[t.n * 3 + 2]) < NUDGE_M) return;
    else {
      trailReset(t, x, y, z, room, t.yaw, world.ground(room));
      t.from = from;
      return;
    }
  }
  t.hx = x;
  t.hy = y;
  t.hz = z;
  for (let guard = 0; guard < 8; guard++) {
    const i = t.n * 3;
    const lx = t.a[i],
      lz = t.a[i + 2];
    const d = Math.hypot(x - lx, z - lz);
    if (d < TRAIL_STEP) return;
    const k = TRAIL_STEP / d;
    t.n = (t.n + 1) % TRAIL_N;
    const j = t.n * 3;
    t.a[j] = lx + (x - lx) * k;
    t.a[j + 1] = t.a[i + 1] + (y - t.a[i + 1]) * k;
    t.a[j + 2] = lz + (z - lz) * k;
    if (t.c < TRAIL_N) t.c++;
  }
}

/** Puts the place `d` metres back in `out` (x, y, z and the way to face); false when the trail is shorter than that. */
export function trailAt(t: Trail, d: number, out: number[]): boolean {
  let px = t.hx,
    py = t.hy,
    pz = t.hz,
    left = d;
  out[3] = NaN;
  for (let k = 0; k < t.c; k++) {
    const i = ((t.n - k + TRAIL_N) % TRAIL_N) * 3;
    const qx = t.a[i],
      qy = t.a[i + 1],
      qz = t.a[i + 2];
    const seg = Math.hypot(qx - px, qz - pz);
    if (seg > 1e-4) {
      out[3] = Math.atan2(-(px - qx), -(pz - qz));
      if (seg >= left) {
        const u = left / seg;
        out[0] = px + (qx - px) * u;
        out[1] = py + (qy - py) * u;
        out[2] = pz + (qz - pz) * u;
        return true;
      }
      left -= seg;
    }
    px = qx;
    py = qy;
    pz = qz;
  }
  out[0] = px;
  out[1] = py;
  out[2] = pz;
  return false;
}
