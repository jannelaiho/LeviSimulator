/**
 * The helicopter's flight as pure maths: where it is and which way it points `u` (0..1) of the way from one spot to
 * another, and where a chase camera stands to watch it. The helicopter lifts straight up, cruises over the fell
 * with a clearance over the ground ahead of it, and settles straight down; nothing here touches the scene.
 */

export interface Spot {
  x: number;
  y: number;
  z: number;
}

export interface Pose extends Spot {
  yaw: number;
}

/** metres above the ground ahead that the cruise keeps, and the height gained over the start and the end */
export const CLEARANCE = 38;
export const CRUISE_RISE = 55;
/** fractions of the flight spent lifting off and settling down, straight up and straight down */
export const LIFT_U = 0.12;
export const SETTLE_U = 0.14;
/** metres ahead of the helicopter whose ground it must clear */
const LOOK_AHEAD = 40;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** the way a helicopter points to fly from a to b (forward is (-sin yaw, -cos yaw)) */
export const headingTo = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.atan2(a.x - b.x, a.z - b.z);

const wrap = (a: number): number => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

/** Seconds to fly `dist` metres: a lift, a cruise at about 150 m/s that a film would call a short hop, a landing. */
export const flightSeconds = (dist: number): number => Math.min(34, Math.max(14, 8 + dist / 150));

/**
 * The pose `u` of the way along a flight. `parkYaw` is the way it stood on the ground, `endYaw` the way it
 * settles; `ground` is the terrain height. Written into `out`.
 */
export function heliAt(a: Spot, b: Spot, parkYaw: number, endYaw: number, u: number, ground: (x: number, z: number) => number, out: Pose): Pose {
  const h = smooth(LIFT_U, 1 - SETTLE_U, u);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  out.x = a.x + dx * h;
  out.z = a.z + dz * h;
  const climb = smooth(0, LIFT_U, u) * (1 - smooth(1 - SETTLE_U, 1, u));
  const ahead = Math.min(1, h + LOOK_AHEAD / len);
  const gAhead = Math.max(ground(out.x, out.z), ground(a.x + dx * ahead, a.z + dz * ahead));
  const base = a.y + (b.y - a.y) * h;
  // the clearance term eases in from the ground the helicopter stands on, so it does not jump at lift-off
  out.y = Math.max(base + CRUISE_RISE * climb, base + (gAhead - base + CLEARANCE) * climb);
  const course = headingTo(a, b);
  out.yaw = course + wrap(parkYaw - course) * (1 - smooth(0, LIFT_U, u)) + wrap(endYaw - course) * smooth(1 - SETTLE_U, 1, u);
  return out;
}

/**
 * A chase camera for a helicopter at `p`: behind and above, swinging a little from side to side so it is not a
 * dead-straight cable shot. `eye` and `look` are written into the objects given.
 */
export function chaseCamera(p: Pose, u: number, eye: Spot, look: Spot): void {
  const fx = -Math.sin(p.yaw);
  const fz = -Math.cos(p.yaw);
  const swing = Math.sin(u * 5.2) * 15;
  const back = 27 - 8 * smooth(0.85, 1, u);
  eye.x = p.x - fx * back - fz * swing;
  eye.z = p.z - fz * back + fx * swing;
  eye.y = p.y + 8 + 3 * Math.sin(u * 3.1);
  look.x = p.x + fx * 6;
  look.z = p.z + fz * 6;
  look.y = p.y + 1;
}
