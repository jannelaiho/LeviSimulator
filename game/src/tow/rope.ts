import { passengerHostOf, towerOf } from "./wire";

export const ROPE_LEN = 4;
export const ROPE_SNAP = 11;
export const HOOK_BACK = 0.9;
export const SNOWCAT_HOOK_BACK = 3.8;
export const SNOWCAT_GRAB_MAX_SPEED = 4;
export const SNOWCAT_TOW_MAX_SPEED = 7;

export const towableKind = (kind: string, snowcat: boolean): boolean => kind === "snowmobile" || (snowcat && kind === "snowcat");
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

const MAX_HOOK_STEP_SPEED = 60;

export interface Planar {
  x: number;
  z: number;
}

export function smoothVelocity(prev: Planar, cur: Planar, dt: number, v: Planar, tracked: boolean): void {
  if (!tracked || dt <= 0 || Math.hypot(cur.x - prev.x, cur.z - prev.z) > MAX_HOOK_STEP_SPEED * dt) {
    v.x = v.z = 0;
  } else {
    const k = Math.min(1, dt * 8);
    v.x += ((cur.x - prev.x) / dt - v.x) * k;
    v.z += ((cur.z - prev.z) / dt - v.z) * k;
  }
  prev.x = cur.x;
  prev.z = cur.z;
}

export function canGrab(kind: string, snowcat: boolean, speed: number, dist: number, behind: number, towed: number): boolean {
  return towableKind(kind, snowcat) && speed <= grabMaxSpeed(kind) && dist < GRAB_R && behind <= -1 && towed < MAX_TOWED;
}

export function mustRelease(kind: string, snowcat: boolean, speed: number, dist: number): boolean {
  return !towableKind(kind, snowcat) || speed > towMaxSpeed(kind) || dist > ROPE_SNAP;
}

interface Seen {
  cur?: { mode: string; vcol: number } | null;
}

export function towedRiders(remotes: ReadonlyMap<number, Seen>, driver: number, selfId: number, selfTowing: number): number {
  let n = selfTowing === driver ? 1 : 0;
  for (const r of remotes.values()) {
    const c = r.cur;
    if (!c || c.mode !== "ski") continue;
    if (towerOf(c.vcol) === driver) {
      n++;
      continue;
    }
    const host = passengerHostOf(c.vcol);
    if (host < 0) continue;
    if (host === selfId) {
      if (selfTowing === driver) n++;
      continue;
    }
    const h = remotes.get(host)?.cur;
    if (h && h.mode === "ski" && towerOf(h.vcol) === driver) n++;
  }
  return n;
}
