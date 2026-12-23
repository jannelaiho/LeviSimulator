import type { Pt } from "../types";

export interface Spot {
  x: number;
  y: number;
  z: number;
}

export class Track {
  readonly total: number;
  private readonly cum: number[] = [0];

  constructor(readonly pts: readonly Pt[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.total = this.cum[this.cum.length - 1];
  }

  at(s: number, out: { x: number; z: number; yaw: number }): void {
    const d = Math.min(this.total, Math.max(0, s));
    // yaw follows a chord across `d`, not the piece under it, or short road pieces jolt the camera at every corner
    this.point(Math.max(0, d - HEAD_CHORD_M), out);
    const ax = out.x;
    const az = out.z;
    this.point(Math.min(this.total, d + HEAD_CHORD_M), out);
    const bx = out.x;
    const bz = out.z;
    this.point(d, out);
    out.yaw = ax === bx && az === bz ? 0 : Math.atan2(ax - bx, az - bz);
  }

  private point(d: number, out: { x: number; z: number }): void {
    const n = this.pts.length;
    if (n < 2) {
      out.x = this.pts[0]?.[0] ?? 0;
      out.z = this.pts[0]?.[1] ?? 0;
      return;
    }
    let i = 1;
    while (i < n - 1 && this.cum[i] < d) i++;
    const [ax, az] = this.pts[i - 1];
    const [bx, bz] = this.pts[i];
    const len = this.cum[i] - this.cum[i - 1] || 1;
    const k = (d - this.cum[i - 1]) / len;
    out.x = ax + (bx - ax) * k;
    out.z = az + (bz - az) * k;
  }
}

const HEAD_CHORD_M = 2;

export function rounded(pts: readonly Pt[], radius: number): Pt[] {
  if (pts.length < 3) return pts.slice();
  const even = new Track(pts);
  const n = Math.max(2, Math.round(even.total) + 1);
  const at = { x: 0, z: 0, yaw: 0 };
  const xs: number[] = [];
  const zs: number[] = [];
  for (let i = 0; i < n; i++) {
    even.at((even.total * i) / (n - 1), at);
    xs.push(at.x);
    zs.push(at.z);
  }
  const step = even.total / (n - 1);
  const w = Math.max(0, Math.round(radius / (step || 1)));
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    // the window shrinks towards the ends so that they do not move
    const k = Math.min(w, i, n - 1 - i);
    let x = 0;
    let z = 0;
    for (let j = i - k; j <= i + k; j++) {
      x += xs[j];
      z += zs[j];
    }
    out.push([x / (2 * k + 1), z / (2 * k + 1)]);
  }
  return out;
}

export function approach(pts: readonly Pt[], stop: Pt, meters: number): Pt[] {
  if (pts.length < 2) return pts.slice();
  let best = 0;
  let bd = Infinity;
  let at: Pt = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const k = Math.min(1, Math.max(0, ((stop[0] - ax) * dx + (stop[1] - az) * dz) / l2));
    const x = ax + dx * k;
    const z = az + dz * k;
    const d = Math.hypot(stop[0] - x, stop[1] - z);
    if (d < bd) {
      bd = d;
      best = i;
      at = [x, z];
    }
  }
  const out: Pt[] = [at];
  let left = meters;
  let cur = at;
  for (let i = best - 1; i >= 0 && left > 0; i--) {
    const p = pts[i];
    const l = Math.hypot(cur[0] - p[0], cur[1] - p[1]);
    if (l >= left) {
      const k = left / l;
      out.push([cur[0] + (p[0] - cur[0]) * k, cur[1] + (p[1] - cur[1]) * k]);
      left = 0;
    } else {
      out.push(p);
      left -= l;
      cur = p;
    }
  }
  return out.reverse();
}

/** The ride drives this far right of the middle of the road. */
export const LANE_M = 1.6;
/** a parked car is passed with this much air */
const AIR_M = 0.4;
/** metres in which the ride moves over, and back again: at full speed, and where it has slowed down for the stop */
const SWERVE_M = [40, 18] as const;
/** farther from the middle than this is the snowbank */
const VERGE_M = 3;
const ON_ROAD_M = 8;

export interface Parked {
  x: number;
  z: number;
  yaw: number;
  /** half width, length ahead and length behind */
  foot: readonly [number, number, number];
}

interface Block {
  from: number;
  to: number;
  left: number;
  right: number;
}

interface Knot {
  m: number;
  lane: number;
}

/** Which side of the road the ride keeps to, metre by metre, so that it goes round what is parked there. */
export class Lanes {
  private readonly knots: Knot[] = [];

  constructor(track: Track, ride: Parked["foot"], parked: readonly Parked[]) {
    const blocks: Block[] = [];
    for (const p of parked) {
      const b = blockOf(track, ride, p);
      if (b) blocks.push(b);
    }
    blocks.sort((a, b) => a.from - b.from);
    const swerve = (m: number) => SWERVE_M[0] + (SWERVE_M[1] - SWERVE_M[0]) * Math.min(1, Math.max(0, m / track.total));
    // cars too near each other to go back to the lane in between are passed in one go, or else from side to side
    let last = -Infinity;
    for (let i = 0; i < blocks.length; ) {
      const group = [blocks[i]];
      const from = blocks[i].from;
      let to = blocks[i].to;
      let lane = freeLane(group);
      for (i++; i < blocks.length; i++) {
        const gap = blocks[i].from - to;
        if (gap >= swerve(to) * 2) break;
        const both = lane === null ? null : freeLane([...group, blocks[i]]);
        if (both === null && gap >= swerve(to) / 2) break;
        lane = both;
        group.push(blocks[i]);
        to = Math.max(to, blocks[i].to);
      }
      if (from - last >= swerve(last) + swerve(from)) {
        if (this.knots.length) this.knots.push({ m: last + swerve(last), lane: LANE_M });
        this.knots.push({ m: from - swerve(from), lane: LANE_M });
      }
      this.knots.push({ m: from, lane: lane ?? LANE_M }, { m: to, lane: lane ?? LANE_M });
      last = to;
    }
    if (this.knots.length) this.knots.push({ m: last + swerve(last), lane: LANE_M });
  }

  get straight(): boolean {
    return this.knots.every((k) => k.lane === LANE_M);
  }

  /** metres right of the middle */
  at(m: number): number {
    for (let i = 1; i < this.knots.length; i++) {
      const a = this.knots[i - 1];
      const b = this.knots[i];
      if (m < a.m || m >= b.m) continue;
      const u = (m - a.m) / (b.m - a.m);
      return a.lane + (b.lane - a.lane) * u * u * (3 - 2 * u);
    }
    return LANE_M;
  }
}

function blockOf(track: Track, ride: Parked["foot"], p: Parked): Block | null {
  const at = { x: 0, z: 0, yaw: 0 };
  const mid = (p.foot[1] - p.foot[2]) / 2;
  const x = p.x - Math.sin(p.yaw) * mid;
  const z = p.z - Math.cos(p.yaw) * mid;
  let m = 0;
  let near = Infinity;
  for (let s = 0; s <= track.total; s++) {
    track.at(s, at);
    const d = Math.hypot(at.x - x, at.z - z);
    if (d < near) {
      near = d;
      m = s;
    }
  }
  track.at(m, at);
  // how far past the end of the road it stands
  if (m + 1 > track.total) m += Math.max(0, (z - at.z) * -Math.cos(at.yaw) - (x - at.x) * Math.sin(at.yaw));
  const side = (x - at.x) * Math.cos(at.yaw) - (z - at.z) * Math.sin(at.yaw);
  if (Math.abs(side) > ON_ROAD_M || near > ON_ROAD_M + ride[1]) return null;
  const sin = Math.abs(Math.sin(p.yaw - at.yaw));
  const cos = Math.abs(Math.cos(p.yaw - at.yaw));
  const half = (p.foot[1] + p.foot[2]) / 2;
  const across = p.foot[0] * cos + half * sin + ride[0] + AIR_M;
  const lengthways = half * cos + p.foot[0] * sin;
  return { from: m - lengthways - ride[1], to: m + lengthways + ride[2], left: side - across, right: side + across };
}

/** The lane nearest to the usual one that is clear of all of them; null when there is no way past. */
function freeLane(group: readonly Block[]): number | null {
  let best: number | null = null;
  let shift = Infinity;
  const free = (lane: number) => group.every((b) => lane <= b.left || lane >= b.right);
  for (const lane of [LANE_M, ...group.flatMap((b) => [b.left, b.right])]) {
    const d = Math.abs(lane - LANE_M);
    if (d >= shift || Math.abs(lane) > VERGE_M || !free(lane)) continue;
    best = lane;
    shift = d;
  }
  return best;
}

/** no car may stand where the ride appears */
const CLEAR_M = 30;
/** and none may lead it down the road, or a slow one would hold the film up */
const LEAD_M = 20;
/** as far as a village car drives during the film, so that none meets the ride beside a parked car */
const ONCOMING_M = 350;

/** Where village cars may not be while the ride is on the road; with `bothWays`, not what comes towards it either. */
export function shutFor(track: Track, bothWays: boolean): (x: number, z: number, yaw: number) => boolean {
  const spots: { x: number; z: number; yaw: number }[] = [];
  for (let m = 0; m < track.total + LEAD_M; m += LEAD_M) {
    const at = { x: 0, z: 0, yaw: 0 };
    track.at(Math.min(m, track.total), at);
    spots.push(at);
  }
  const stop = spots[spots.length - 1];
  return (x, z, yaw) => {
    if (Math.hypot(x - spots[0].x, z - spots[0].z) < CLEAR_M) return true;
    if (bothWays && Math.hypot(x - stop.x, z - stop.z) < ONCOMING_M) return true;
    for (let i = 0; i < spots.length; i++) {
      const q = spots[i];
      if (Math.hypot(x - q.x, z - q.z) < LEAD_M && (bothWays || Math.cos(yaw - q.yaw) > 0)) return true;
    }
    return false;
  };
}

export type Kind = "bus" | "taxi";

/** both start after the tight bend some 170 m before the stop, in which there is no room to steer round a parked car */
export const FILM = { bus: { seconds: 20, meters: 160 }, taxi: { seconds: 13, meters: 165 } } as const;

/** the second picture starts with the ride some 17 m off, near enough to know it */
const SECOND_SHOT = 0.7;

export const along = (u: number, meters: number): number => meters * (1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 1.8));

const share = (m: number, meters: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, m / meters)), 1 / 1.8);

const GAP_M = 2.2;
const SPEED_UP = 5;

export interface Going {
  m: number;
  v: number;
}

/** One frame of the ride: the planned pace, but never into the car `room` metres ahead. Returns how far through it is, 0 to 1. */
export function advance(g: Going, meters: number, seconds: number, room: number, dt: number): number {
  const u = share(g.m, meters);
  if (dt <= 0) return u;
  const planned = along(u + dt / seconds, meters) - g.m;
  const limit = Math.max(0, (room - GAP_M) * 0.9) * dt;
  const step = Math.min(planned, limit, (g.v + SPEED_UP * dt) * dt);
  g.m += step;
  g.v = step / dt;
  return g.m >= meters - 0.01 ? 1 : share(g.m, meters);
}

export function watch(kind: Kind, u: number, p: { x: number; z: number; yaw: number }, cut: { x: number; z: number }, eye: Spot, look: Spot): void {
  const fx = -Math.sin(p.yaw);
  const fz = -Math.cos(p.yaw);
  const bus = kind === "bus";
  if (u < SECOND_SHOT) {
    // behind and a little to one side, so the road bends into view
    const back = bus ? 15 : 10;
    const side = bus ? 3.5 : 2.5;
    eye.x = p.x - fx * back - fz * side;
    eye.z = p.z - fz * back + fx * side;
    eye.y = bus ? 5.2 : 3.4;
    look.x = p.x + fx * 4;
    look.z = p.z + fz * 4;
    look.y = bus ? 2 : 1.2;
  } else {
    eye.x = cut.x;
    eye.z = cut.z;
    eye.y = 1.9;
    look.x = p.x;
    look.z = p.z;
    look.y = bus ? 1.8 : 1;
  }
}
