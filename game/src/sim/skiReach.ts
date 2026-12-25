import type { PlayerState, SimWorld, Vec3 } from "./types";

/** From the middle of the foot to the tip and the tail of a ski, less the rounding of the probe at each end. */
const TIP_M = 0.75;
const TAIL_M = -0.57;
const END_R = 0.25;
const SLED_TIP_M = 0.45;
const SLED_TAIL_M = -0.4;

const AT: Vec3 = { x: 0, y: 0, z: 0 };

function clearEnd(w: SimWorld, p: PlayerState, along: number, feet?: number): boolean {
  const x = p.x - Math.sin(p.yaw) * along,
    z = p.z - Math.cos(p.yaw) * along;
  AT.x = x;
  AT.y = p.y;
  AT.z = z;
  if (!w.collide(AT, END_R, feet) || !Number.isFinite(AT.x + AT.z)) return false;
  let dx = AT.x - x,
    dz = AT.z - z;
  const outwards = (dx * (x - p.x) + dz * (z - p.z)) / (along * along);
  if (outwards > 0) {
    dx -= (x - p.x) * outwards;
    dz -= (z - p.z) * outwards;
  }
  p.x += dx;
  p.z += dz;
  return true;
}

/** Moves the player so that neither end of the skis reaches into a wall. */
export function keepSkisOut(w: SimWorld, p: PlayerState, feet?: number): boolean {
  const tip = clearEnd(w, p, TIP_M, feet);
  return clearEnd(w, p, TAIL_M, feet) || tip;
}

/** How far a round thing is from the skis, or from the sled the player sits on: its middle to the nearest point of them. */
export function nearestOnSkis(p: PlayerState, x: number, z: number, out: { x: number; z: number }): number {
  const fx = -Math.sin(p.yaw),
    fz = -Math.cos(p.yaw);
  const along = Math.max(p.butt ? SLED_TAIL_M : TAIL_M, Math.min(p.butt ? SLED_TIP_M : TIP_M, (x - p.x) * fx + (z - p.z) * fz));
  out.x = p.x + fx * along;
  out.z = p.z + fz * along;
  return Math.hypot(out.x - x, out.z - z);
}
export const SKI_END_R = END_R;
