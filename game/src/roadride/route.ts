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

export type Kind = "bus" | "taxi";

export const FILM = { bus: { seconds: 20, meters: 180 }, taxi: { seconds: 16, meters: 210 } } as const;

/** the second picture starts with the ride 20 to 25 m off, near enough to know it */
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
