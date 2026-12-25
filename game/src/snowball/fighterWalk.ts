import type { Ctx } from "../npc/common";
import { nearestSpot } from "../events/watchers";
import { type Mover, setOff, stepClear } from "../events/steer";
import { touchesSolid } from "../world/standingRoom";
import { BD, BW, COLS, FORT_D, type FortSite, PILE_U, PILE_W, POLE_U, WALL_U } from "./forts";

const ROOM_M = 0.3;
const FRONT_W = (COLS / 2) * BW;
const SIDE_W = FRONT_W + BD / 2 - 0.05;
const SIDE_BACK_U = WALL_U - BD / 2 - 2 * BW;
/** Nearer than this to the blocks nobody ever is. */
const CLOSE_M = 0.24;
const PILE_R = 0.85;
const POLE_R = 0.1;
const STEP_M = 0.2;

/** Whether somebody at u (metres from the middle of a fort towards the enemy) and w (to the side) would touch it. */
function touchesFort(u: number, w: number, room: number): boolean {
  if (Math.abs(u - WALL_U) < BD / 2 + room && Math.abs(w) < FRONT_W + room) return true;
  if (Math.abs(Math.abs(w) - SIDE_W) < BD / 2 + room && u > SIDE_BACK_U - room && u < WALL_U) return true;
  return Math.hypot(u - PILE_U, w - PILE_W) < PILE_R || Math.hypot(u - POLE_U, w) < POLE_R + room;
}

/** Corners somebody can go round a fort by, as u and w. */
const CORNERS = [
  [2.6, 3.9],
  [2.6, -3.9],
  [-0.8, 4],
  [-0.8, -4],
  [-0.8, -2.2],
  [-1.9, -1.2],
  [-1.9, 1.2],
  [-1.9, 2.9],
  [0.4, 1],
] as const;

export function inFort(s: FortSite, x: number, z: number, room: number): boolean {
  const dx = x - s.x,
    dz = z - s.z;
  const along = dx * s.ax + dz * s.az,
    aside = dz * s.ax - dx * s.az;
  return touchesFort(FORT_D + along, aside, room) || touchesFort(FORT_D - along, -aside, room);
}

/** The front wall and the two side walls: from and to along u, then along w. */
const WALLS = [
  [WALL_U - BD / 2, WALL_U + BD / 2, -FRONT_W, FRONT_W],
  [SIDE_BACK_U, WALL_U - BD / 2, -SIDE_W - BD / 2, -SIDE_W + BD / 2],
  [SIDE_BACK_U, WALL_U - BD / 2, SIDE_W - BD / 2, SIDE_W + BD / 2],
] as const;

/** Puts somebody who has come too near a wall back beside it. */
function keepOut(a: { x: number; z: number }, s: FortSite): void {
  const dx = a.x - s.x,
    dz = a.z - s.z;
  const along = dx * s.ax + dz * s.az,
    aside = dz * s.ax - dx * s.az;
  const dir = along < 0 ? 1 : -1;
  let u = FORT_D + along * dir,
    w = aside * dir;
  let moved = false;
  for (let k = 0; k < 2; k++)
    for (const [u0, u1, w0, w1] of WALLS) {
      const back = u - u0 + CLOSE_M,
        front = u1 + CLOSE_M - u,
        left = w - w0 + CLOSE_M,
        right = w1 + CLOSE_M - w;
      const least = Math.min(back, front, left, right);
      if (least <= 0) continue;
      moved = true;
      if (least === back) u -= back;
      else if (least === front) u += front;
      else if (least === left) w -= left;
      else w += right;
    }
  if (!moved) return;
  const l = (u - FORT_D) * dir,
    m = w * dir;
  a.x = s.x + l * s.ax - m * s.az;
  a.z = s.z + l * s.az + m * s.ax;
}

function lineIsClear(s: FortSite, x0: number, z0: number, x1: number, z1: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / STEP_M));
  for (let i = 1; i <= n; i++) if (inFort(s, x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, CLOSE_M - 0.02)) return false;
  return true;
}

export type Way = [number, number][];

/** The corners of a shortest way round both forts, `to` included. */
export function wayRound(s: FortSite, x: number, z: number, to: [number, number]): Way {
  if (lineIsClear(s, x, z, to[0], to[1])) return [to];
  const at: [number, number][] = [[x, z], to];
  for (const dir of [1, -1])
    for (const [u, w] of CORNERS) {
      const ux = s.ax * dir,
        uz = s.az * dir;
      at.push([s.x - ux * FORT_D + ux * u - uz * w, s.z - uz * FORT_D + uz * u + ux * w]);
    }
  const far = at.map(() => Number.POSITIVE_INFINITY);
  const from = at.map(() => -1);
  const done = at.map(() => false);
  far[0] = 0;
  for (;;) {
    let k = -1;
    for (let i = 0; i < at.length; i++) if (!done[i] && far[i] < Number.POSITIVE_INFINITY && (k < 0 || far[i] < far[k])) k = i;
    if (k < 0) return [to];
    if (k === 1) break;
    done[k] = true;
    for (let i = 1; i < at.length; i++) {
      if (done[i]) continue;
      const d = far[k] + Math.hypot(at[i][0] - at[k][0], at[i][1] - at[k][1]);
      if (d < far[i] && lineIsClear(s, at[k][0], at[k][1], at[i][0], at[i][1])) {
        far[i] = d;
        from[i] = k;
      }
    }
  }
  const way: Way = [];
  for (let i = 1; i > 0; i = from[i]) way.unshift(at[i]);
  return way;
}

/** Somebody of a fight as they are drawn: they follow the plan of the match, but on foot. */
export interface Walker extends Mover {
  toX: number;
  toZ: number;
  way: Way;
  next: number;
  seenAt: number;
  arriving: boolean;
  there: boolean;
  /** seconds they have got nowhere on their way */
  stuck: number;
  /** how far on in their steps */
  stride: number;
}

export const newWalker = (): Walker => ({
  x: Number.NaN,
  z: Number.NaN,
  yaw: 0,
  r: 0.34,
  speed: 0,
  toX: Number.NaN,
  toZ: Number.NaN,
  way: [],
  next: 0,
  seenAt: Number.NEGATIVE_INFINITY,
  arriving: false,
  there: false,
  stuck: 0,
  stride: 0,
});

const APART_M = 0.62;
const AHEAD_M = 1.4;
const THERE_M = 0.12;
const CORNER_M = 0.35;

const NEAR_ENOUGH_M = 1;
const SLOW_MPS = 1;
const STUCK_S = 0.3;
/** The ground of an arena is clear; further out there are trees and benches to go round. */
const ARENA_U = 16;
const ARENA_W = 7;
const BESIDE_M = 1.5;

/** They have walked in once only open ground is before them, or when they are almost where they wait. */
const isIn = (a: Walker, s: FortSite): boolean => {
  const [x, z] = a.way[a.way.length - 1];
  return (inArena(s, a.x, a.z) && inArena(s, x, z)) || Math.hypot(x - a.x, z - a.z) < BESIDE_M;
};

const inArena = (s: FortSite, x: number, z: number): boolean => {
  const dx = x - s.x,
    dz = z - s.z;
  return Math.abs(dx * s.ax + dz * s.az) < ARENA_U && Math.abs(dz * s.ax - dx * s.az) < ARENA_W;
};

/** Takes a new goal: the nearest spot to it with room. */
export function sendTo(c: Ctx, a: Walker, s: FortSite, x: number, z: number): void {
  if (a.toX === x && a.toZ === z) return;
  a.toX = x;
  a.toZ = z;
  const to = nearestSpot(x, z, (px, pz) => !inFort(s, px, pz, ROOM_M) && (inArena(s, px, pz) || !touchesSolid(c.world, px, pz, ROOM_M)));
  a.way = Number.isNaN(a.x) ? [to] : wayRound(s, a.x, a.z, to);
  a.next = 0;
  a.there = false;
}

/** Takes them out of the picture, to be put where the plan has them. */
export function forget(a: Walker): void {
  a.x = a.toX = Number.NaN;
  a.arriving = false;
}

export function putAt(a: Walker, x: number, z: number): void {
  a.x = x;
  a.z = z;
  a.speed = 0;
}

/** A free spot near `x`, `z` for somebody who comes to a fight. */
export const arrivalSpot = (c: Ctx, x: number, z: number): [number, number] => nearestSpot(x, z, (px, pz) => !touchesSolid(c.world, px, pz, ROOM_M));

function push(a: Walker, x: number, z: number, share: number): boolean {
  const dx = a.x - x,
    dz = a.z - z,
    d = Math.hypot(dx, dz);
  if (!(d < APART_M)) return false;
  const k = ((APART_M - d) * share) / (d || 1);
  const nx = a.x + (d ? dx * k : k),
    nz = a.z + dz * k;
  a.x = nx;
  a.z = nz;
  return true;
}

function turnPast(x: number, z: number, a: Walker, dx: number, dz: number): number {
  const ox = x - a.x,
    oz = z - a.z,
    ahead = ox * dx + oz * dz,
    side = oz * dx - ox * dz;
  if (ahead <= 0 || ahead >= AHEAD_M || Math.abs(side) > APART_M) return 0;
  return (side >= 0 ? 1 : -1) * (1.2 - (0.8 * ahead) / AHEAD_M);
}

/** How far to turn from the way `dx`, `dz` to pass whoever stands or comes on it. */
function past(a: Walker, all: readonly Walker[], dx: number, dz: number, px: number, pz: number): number {
  let turn = turnPast(px, pz, a, dx, dz);
  for (const o of all) {
    if (o === a) continue;
    const t = turnPast(o.x, o.z, a, dx, dz);
    if (Math.abs(t) > Math.abs(turn)) turn = t;
  }
  return turn;
}

function walkIn(c: Ctx, a: Walker, s: FortSite, mps: number): void {
  const to = a.way[a.way.length - 1];
  const wants = Math.atan2(a.x - to[0], a.z - to[1]);
  if (a.goes === undefined) setOff(a, wants);
  a.wants = wants;
  stepClear(c, a, mps, 0.9);
  if (!isIn(a, s)) return;
  a.way = wayRound(s, a.x, a.z, to);
  a.next = 0;
}

function stepOn(c: Ctx, a: Walker, all: readonly Walker[], s: FortSite, mps: number): void {
  const [tx, tz] = a.way[a.next];
  const dx = tx - a.x,
    dz = tz - a.z,
    d = Math.hypot(dx, dz);
  const last = a.next === a.way.length - 1;
  if (d < (last ? THERE_M : CORNER_M)) {
    if (last) a.there = true;
    else a.next++;
    return;
  }
  const step = Math.min(d, mps * c.dt);
  const yaw = Math.atan2(-dx, -dz);
  const turned = yaw + past(a, all, dx / d, dz / d, c.px, c.pz);
  const goes = inFort(s, a.x - Math.sin(turned) * step, a.z - Math.cos(turned) * step, CLOSE_M) ? yaw : turned;
  a.x -= Math.sin(goes) * step;
  a.z -= Math.cos(goes) * step;
}

/** One step towards the goal. Whoever `lies` stays there, and others go round them. */
export function stepWalker(c: Ctx, a: Walker, all: readonly Walker[], s: FortSite, mps: number, lies: boolean): void {
  if (c.dt === 0) return;
  if (lies) {
    a.speed = 0;
    return;
  }
  if (a.arriving) {
    if (!isIn(a, s)) return walkIn(c, a, s, mps);
    a.arriving = false;
  }
  const x = a.x,
    z = a.z;
  if (!a.there) stepOn(c, a, all, s, mps);
  let met = push(a, c.px, c.pz, 1);
  for (const o of all) if (o !== a && push(a, o.x, o.z, 0.5)) met = true;
  keepOut(a, s);
  const [gx, gz] = a.way[a.way.length - 1];
  const left = Math.hypot(gx - a.x, gz - a.z);
  if (left > NEAR_ENOUGH_M) a.there = false;
  else if (met) a.there = true;
  a.speed = Math.hypot(a.x - x, a.z - z) / c.dt;
  a.stuck = a.there || a.speed > SLOW_MPS ? 0 : a.stuck + c.dt;
  if (a.stuck < STUCK_S) return;
  a.stuck = 0;
  a.way = wayRound(s, a.x, a.z, a.way[a.way.length - 1]);
  a.next = 0;
}
