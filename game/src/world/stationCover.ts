/** What hangs over the deck of a lift station: its roof and, under that, the big wheel the cable turns round. */
export interface StationCover {
  x: number;
  z: number;
  dx: number;
  dz: number;
  half: number;
  side: number;
  roof: number;
  wheel: number;
  wheelR: number;
}

const EAVES_M = 0.6;
const EDGE_M = 0.35;
/** The beams along the roof's sides hang half a metre below it. */
const UNDER_ROOF_M = 0.85;
const UNDER_WHEEL_M = 0.35;
const ROOF_THICK_M = 1.3;
const LOWEST_SLOPE = -0.15;
const REACH_M = 60;

/**
 * The steepest a camera may look down on a point (`y` up, `x`, `z`) from `reach` metres away along the level direction `ux`, `uz`,
 * for its line of sight to pass under the stations' roofs and wheels. Infinity with nothing in the way, or when `slope` already clears the roof.
 */
export function slopeUnderCover(
  covers: readonly StationCover[],
  x: number,
  y: number,
  z: number,
  ux: number,
  uz: number,
  reach: number,
  slope: number,
): number {
  let most = Infinity;
  for (const c of covers) {
    const rx = x - c.x,
      rz = z - c.z;
    if (Math.abs(rx) > REACH_M || Math.abs(rz) > REACH_M) continue;
    const a = rx * c.dx + rz * c.dz,
      b = rx * c.dz - rz * c.dx;
    const ua = ux * c.dx + uz * c.dz,
      ub = ux * c.dz - uz * c.dx;
    const la = c.half + EAVES_M + EDGE_M,
      lb = c.side + EAVES_M + EDGE_M;
    const ka = Math.abs(ua) > 1e-6 ? 1 / ua : 1e6,
      kb = Math.abs(ub) > 1e-6 ? 1 / ub : 1e6;
    const from = Math.max(0, -a * ka - Math.abs(la * ka), -b * kb - Math.abs(lb * kb));
    const to = Math.min(reach, -a * ka + Math.abs(la * ka), -b * kb + Math.abs(lb * kb));
    if (to <= from || y > c.roof || y + slope * from > c.roof + ROOF_THICK_M) continue;
    most = Math.min(most, (c.roof - UNDER_ROOF_M - y) / to);
    const r = c.wheelR + EDGE_M;
    const mid = -(a * ua + b * ub);
    const chord = r * r - (a * a + b * b - mid * mid);
    if (chord <= 0) continue;
    const w = Math.sqrt(chord);
    const end = Math.min(reach, mid + w);
    if (end > Math.max(0, mid - w)) most = Math.min(most, (c.wheel - UNDER_WHEEL_M - y) / end);
  }
  return Math.max(LOWEST_SLOPE, most);
}
