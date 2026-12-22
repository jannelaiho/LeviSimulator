import { passengerHostOf, towerOf } from "./wire";

export const ROPE_LEN = 4;
export const ROPE_SNAP = 11;
export const HOOK_BACK = 0.9;
export const SNOWCAT_HOOK_BACK = 3.8;
export const SNOWCAT_GRAB_MAX_SPEED = 4;
export const SNOWCAT_TOW_MAX_SPEED = 7;

export const towableKind = (kind: string): boolean => kind === "snowmobile" || kind === "snowcat";
export const hookBack = (kind: string): number => (kind === "snowcat" ? SNOWCAT_HOOK_BACK : HOOK_BACK);
export const grabMaxSpeed = (kind: string): number => (kind === "snowcat" ? SNOWCAT_GRAB_MAX_SPEED : GRAB_MAX_SPEED);
export const towMaxSpeed = (kind: string): number => (kind === "snowcat" ? SNOWCAT_TOW_MAX_SPEED : TOW_MAX_SPEED);
export const GRAB_R = 3.2;
export const GRAB_MAX_SPEED = 7;
export const TOW_MAX_SPEED = 20;
export const MAX_TOWED = 2;
const K = 14;
const DAMP = 5;
const ACCEL_MAX = 26;

export interface RopePull {
  ax: number;
  az: number;
  dist: number;
}

export function hookOf(x: number, z: number, yaw: number, out: { x: number; z: number }, back: number = HOOK_BACK): { x: number; z: number } {
  out.x = x + Math.sin(yaw) * back;
  out.z = z + Math.cos(yaw) * back;
  return out;
}

export function ropePull(px: number, pz: number, pvx: number, pvz: number, hx: number, hz: number, hvx: number, hvz: number, out: RopePull): RopePull {
  const dx = hx - px;
  const dz = hz - pz;
  const d = Math.hypot(dx, dz);
  out.dist = d;
  out.ax = out.az = 0;
  if (d <= ROPE_LEN || d < 1e-4) return out;
  const ux = dx / d;
  const uz = dz / d;
  const closing = (hvx - pvx) * ux + (hvz - pvz) * uz;
  let a = K * (d - ROPE_LEN) + DAMP * closing;
  a = Math.max(0, Math.min(ACCEL_MAX, a));
  out.ax = ux * a;
  out.az = uz * a;
  return out;
}

export const pullYaw = (pull: RopePull): number | null => (pull.ax || pull.az ? Math.atan2(-pull.ax, -pull.az) : null);

const MIN_HOOK_STEP = 0.005;
const REVERSE_MAX_SPEED = 8;

export interface Planar {
  x: number;
  z: number;
}

export function isReversing(prev: Planar, cur: Planar, yaw: number, speed: number, was: boolean): boolean {
  const along = -(cur.x - prev.x) * Math.sin(yaw) - (cur.z - prev.z) * Math.cos(yaw);
  if (Math.abs(along) < MIN_HOOK_STEP) return was;
  prev.x = cur.x;
  prev.z = cur.z;
  return along < 0 && speed <= REVERSE_MAX_SPEED;
}

export function canGrab(kind: string, speed: number, dist: number, behind: number, towed: number): boolean {
  return towableKind(kind) && speed <= grabMaxSpeed(kind) && dist < GRAB_R && behind <= -1 && towed < MAX_TOWED;
}

export function mustRelease(kind: string, speed: number, dist: number): boolean {
  return !towableKind(kind) || speed > towMaxSpeed(kind) || dist > ROPE_SNAP;
}

interface Seen {
  cur?: { mode: string; vcol: number } | null;
}

type Remotes = ReadonlyMap<number, Seen>;

const skiCodeOf = (r: Seen | undefined): number => (r?.cur?.mode === "ski" ? r.cur.vcol : 0);

function ropeOf(remotes: Remotes, code: number, selfId: number, selfTowing: number): number {
  const host = passengerHostOf(code);
  if (host < 0) return towerOf(code);
  return host === selfId ? selfTowing : towerOf(skiCodeOf(remotes.get(host)));
}

export function towedRiders(remotes: Remotes, driver: number, selfId: number, selfTowing: number): number {
  let n = selfTowing === driver ? 1 : 0;
  for (const r of remotes.values()) if (ropeOf(remotes, skiCodeOf(r), selfId, selfTowing) === driver) n++;
  return n;
}

export const hangsFrom = (remotes: Remotes, driver: number, id: number): boolean => ropeOf(remotes, skiCodeOf(remotes.get(id)), driver, -1) === driver;

export function ridesTogether(remotes: Remotes, selfId: number, selfHost: number, selfTowing: number, otherId: number): boolean {
  const other = skiCodeOf(remotes.get(otherId));
  if (selfHost === otherId || passengerHostOf(other) === selfId) return true;
  const rope = selfHost < 0 ? selfTowing : towerOf(skiCodeOf(remotes.get(selfHost)));
  return rope >= 0 && rope === ropeOf(remotes, other, selfId, selfTowing);
}

const MATE_SIDE = 1.3;
const MATE_ALONG = 4;
const MATE_ACCEL = 6;

export function mateSpread(side: number, along: number, tieRight: boolean): number {
  if (Math.abs(side) >= MATE_SIDE || Math.abs(along) >= MATE_ALONG) return 0;
  const right = Math.abs(side) < 0.05 ? tieRight : side < 0;
  return (right ? 1 : -1) * MATE_ACCEL * (1 - Math.abs(side) / MATE_SIDE);
}
