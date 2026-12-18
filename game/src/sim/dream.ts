import { stepWalk } from "./physics";
import { rand } from "./state";
import type { SimInput, SimState, SimWorld } from "./types";

export type DreamEnd = "home" | "caught" | "time";

export interface Dream {
  t: number;
  lx: number;
  lz: number;
  home: string;
  rx: number;
  rz: number;
  look: number;
  end: DreamEnd | null;
}

export const DREAM_CHANCE = 0.5;
export const DREAM_LEN = 75;
export const HOME_R = 4;
export const CAUGHT_R = 2.2;
const LIGHT_MIN = 60;
const LIGHT_MAX = 160;
const BEHIND = 32;
const DOOR_OUT = 3;

export const chaseSpeed = (t: number): number => 3 + 4 * Math.min(1, t / 40);

export function watched(s: SimState, d: Dream): boolean {
  const p = s.player;
  return -Math.sin(d.look) * (d.rx - p.x) - Math.cos(d.look) * (d.rz - p.z) > 0;
}

export const dreaming = (s: SimState): boolean => !!s.blackout?.dream && !s.blackout.dream.end;

export function canDream(s: SimState): boolean {
  const p = s.player;
  return p.mode === "walk" && !s.interior && !p.venueId && !p.bench && !p.pee;
}

export function rollDream(s: SimState, w: SimWorld): Dream | null {
  if (DREAM_CHANCE <= 0 || !canDream(s) || rand(s) >= DREAM_CHANCE) return null;
  return startDream(s, w);
}

export function startDream(s: SimState, w: SimWorld): Dream {
  const p = s.player;
  let lx = p.x - Math.sin(p.yaw) * 90;
  let lz = p.z - Math.cos(p.yaw) * 90;
  let home = "a cabin in the trees";
  let best = -1;
  for (const v of w.features.venues) {
    const dx = v.door[0] - v.x;
    const dz = v.door[1] - v.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const x = v.door[0] + (dx / len) * DOOR_OUT;
    const z = v.door[1] + (dz / len) * DOOR_OUT;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < LIGHT_MIN || d > LIGHT_MAX) continue;
    const score = (v.kind === "hotel" ? 2 : 1) + rand(s);
    if (score > best) {
      best = score;
      lx = x;
      lz = z;
      home = v.name;
    }
  }
  const dx = lx - p.x;
  const dz = lz - p.z;
  const len = Math.hypot(dx, dz) || 1;
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  s.stats.intox = Math.min(s.stats.intox, 60);
  return { t: 0, lx, lz, home, rx: p.x - (dx / len) * BEHIND, rz: p.z - (dz / len) * BEHIND, look: p.yaw, end: null };
}

export function tickDream(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const d = s.blackout?.dream;
  if (!d || d.end) return;
  d.look = inp.camYaw;
  if (s.player.mode === "walk") stepWalk(s, inp, w, dt);
  if (s.player.mode !== "walk") d.end = "caught";
  else stepDream(s, dt);
}

export function stepDream(s: SimState, dt: number): void {
  const d = s.blackout?.dream;
  if (!d || d.end) return;
  const p = s.player;
  d.t += dt;
  const dx = p.x - d.rx;
  const dz = p.z - d.rz;
  const gap = Math.hypot(dx, dz);
  const move = watched(s, d) ? 0 : Math.min(chaseSpeed(d.t) * dt, Math.max(0, gap - CAUGHT_R * 0.5));
  if (gap > 0.001 && move > 0) {
    d.rx += (dx / gap) * move;
    d.rz += (dz / gap) * move;
  }
  if (Math.hypot(p.x - d.lx, p.z - d.lz) < HOME_R) d.end = "home";
  else if (Math.hypot(p.x - d.rx, p.z - d.rz) < CAUGHT_R) d.end = "caught";
  else if (d.t >= DREAM_LEN) d.end = "time";
}
