/**
 * The tow rope as a pure spring: it is slack inside ROPE_LEN and pulls the skier towards the snowmobile's
 * rear hook beyond it, damped along the rope so the line does not twang. Kept free of three.js and the net.
 */
export const ROPE_LEN = 4;
/** the rope lets go past this stretch, a wipe-out in the snow rather than a tug of war */
export const ROPE_SNAP = 11;
/** the hook sits this far behind the snowmobile's centre */
export const HOOK_BACK = 0.9;
/** how close to the hook a skier must be to take the rope */
export const GRAB_R = 3.2;
/** the driver is going too fast to take hold of the rope (m/s) */
export const GRAB_MAX_SPEED = 7;
/** the rope slips from a skier's hands when the driver is faster than this (m/s) */
export const TOW_MAX_SPEED = 20;
export const MAX_TOWED = 2;
const K = 14;
const DAMP = 5;
const ACCEL_MAX = 26;

export interface RopePull {
  ax: number;
  az: number;
  /** distance from the hook, m */
  dist: number;
}

/** Hook position behind a vehicle at (x, z) facing yaw (forward = (-sin yaw, -cos yaw)). */
export function hookOf(x: number, z: number, yaw: number, out: { x: number; z: number }): { x: number; z: number } {
  out.x = x + Math.sin(yaw) * HOOK_BACK;
  out.z = z + Math.cos(yaw) * HOOK_BACK;
  return out;
}

/** Acceleration on the skier at (px, pz) moving (pvx, pvz) from a hook at (hx, hz) moving (hvx, hvz). */
export function ropePull(px: number, pz: number, pvx: number, pvz: number, hx: number, hz: number, hvx: number, hvz: number, out: RopePull): RopePull {
  const dx = hx - px;
  const dz = hz - pz;
  const d = Math.hypot(dx, dz);
  out.dist = d;
  out.ax = out.az = 0;
  if (d <= ROPE_LEN || d < 1e-4) return out;
  const ux = dx / d;
  const uz = dz / d;
  const closing = (hvx - pvx) * ux + (hvz - pvz) * uz; // > 0: the hook is pulling away
  let a = K * (d - ROPE_LEN) + DAMP * closing;
  a = Math.max(0, Math.min(ACCEL_MAX, a));
  out.ax = ux * a;
  out.az = uz * a;
  return out;
}
