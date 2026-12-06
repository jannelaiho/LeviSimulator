/**
 * (sit) Sitting on an outdoor seat (benches, chairs, log benches, picnic tables; src/player/sit.ts finds them).
 *
 * PlayerState.bench holds the seat while seated (mode "walk"). Each walking step stepSit() pins the player to the
 * seat (no walking physics, no collision: the seat's own solid box would push a sitter off it). Any movement or
 * jump input stands you up at a free spot next to the seat (in front first). Anything else that moves the player
 * (teleport, venue, vehicle, lift, ragdoll, police) drops the seat: it is only honoured while the player is still on it.
 */
import type { SimInput, SimState, SimWorld, Vec3 } from "./types";

export interface BenchSeat {
  /** where the sitter's hips are (world x / z) */
  x: number;
  z: number;
  /** facing (forward = (-sin yaw, -cos yaw)) */
  yaw: number;
  /** seat height above the ground (m) */
  h: number;
  /** which seat (src/player/sit.ts key), for occupancy */
  key: string;
}

export type SitCommand = { type: "benchSit"; seat: BenchSeat | null };

const POS: Vec3 = { x: 0, y: 0, z: 0 };

export function applySit(s: SimState, cmd: SitCommand, w: SimWorld): void {
  const p = s.player;
  const st = cmd.seat;
  if (!st) {
    if (p.bench) standUp(s, w);
    return;
  }
  if (p.mode !== "walk" || s.interior || !Number.isFinite(st.x + st.z + st.yaw + st.h)) return;
  if (Math.hypot(st.x - p.x, st.z - p.z) > 2.5 || st.h < 0.2 || st.h > 0.8) return;
  p.bench = { x: st.x, z: st.z, yaw: st.yaw, h: st.h, key: st.key };
  pin(s, w);
}

function pin(s: SimState, w: SimWorld): void {
  const p = s.player,
    b = p.bench!;
  p.x = b.x;
  p.z = b.z;
  p.y = w.heightAt(b.x, b.z);
  p.yaw = b.yaw;
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  p.grounded = true;
  p.trip = null;
  p.jumpWind = undefined;
  p.jumpBoost = undefined;
}

/** Leave the seat to a free spot: in front, then the sides, then behind (a picnic bench has the table in front). */
export function standUp(s: SimState, w: SimWorld): void {
  const p = s.player,
    b = p.bench;
  p.bench = null;
  if (!b) return;
  standSpot(b.x, b.z, b.yaw, w, POS); // (npcsit) the placement is shared with NPC sitters (src/npc/sitters.ts)
  p.x = POS.x;
  p.z = POS.z;
  p.y = w.heightAt(p.x, p.z);
}

/**
 * (npcsit) Where somebody sitting at hip point (x, z) facing yaw gets up to: in front, then the sides, then behind,
 * the first spot clear of walls / props / posts (radius 0.4) and not on a step. Result in out.x / out.z; false = none
 * was clean (out = 0.75 m in front, the walking push-out sorts it). Also used by NPCs to walk up to a seat.
 */
export function standSpot(x: number, z: number, yaw: number, w: Pick<SimWorld, "collide" | "collideThin" | "heightAt">, out: Vec3): boolean {
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  const rx = Math.cos(yaw),
    rz = -Math.sin(yaw);
  for (const [f, r] of STAND_TRIES) {
    out.x = x + fx * f + rx * r;
    out.y = 0;
    out.z = z + fz * f + rz * r;
    const x0 = out.x,
      z0 = out.z;
    w.collide(out, 0.4);
    w.collideThin?.(out, 0.4);
    if (Math.abs(out.x - x0) + Math.abs(out.z - z0) > 1e-3) continue;
    if (Math.abs(w.heightAt(out.x, out.z) - w.heightAt(x, z)) > 0.6) continue;
    return true;
  }
  // nowhere clean: step forward and let the walking push-out sort it
  out.x = x + fx * 0.75;
  out.z = z + fz * 0.75;
  return false;
}
const STAND_TRIES: [number, number][] = [
  [0.75, 0],
  [1.0, 0],
  [0.7, 0.6],
  [0.7, -0.6],
  [0, 0.95],
  [0, -0.95],
  [1.4, 0],
  [-0.75, 0],
  [-1.0, 0],
  [-0.7, 0.8],
  [-0.7, -0.8],
];

/** Walking step while seated. True = handled (skip stepWalk). */
export function stepSit(s: SimState, inp: SimInput, w: SimWorld): boolean {
  const p = s.player,
    b = p.bench;
  if (!b) return false;
  // moved by something else (teleport, knocked off, grabbed by the police): not sitting any more
  if (p.mode !== "walk" || s.interior || Math.hypot(p.x - b.x, p.z - b.z) > 0.5 || p.pee) {
    p.bench = null;
    return false;
  }
  if (inp.jump || Math.hypot(inp.forward, inp.right) > 0.3) {
    standUp(s, w);
    return false;
  }
  pin(s, w);
  return true;
}
