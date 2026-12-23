export const HIP_H = 0.92;
export const HIP_X = 0.1;
export const THIGH = 0.42;
export const SHIN = 0.42;
export const LEG = THIGH + SHIN;

/** Hip and knee angles that put the ankle `x` ahead of the hip and `y` above it (below is negative). */
export function legIK(x: number, y: number, out: { hip: number; knee: number }): void {
  let d = Math.hypot(x, y);
  const max = LEG * 0.999;
  if (d > max) {
    x *= max / d;
    y *= max / d;
    d = max;
  }
  d = Math.max(0.2, d);
  const cK = (THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN);
  const cH = (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d);
  out.knee = Math.PI - Math.acos(Math.max(-1, Math.min(1, cK)));
  out.hip = Math.atan2(x, -y) + Math.acos(Math.max(-1, Math.min(1, cH)));
}
