import type { Pt } from "../types";

const NEAR = 3;
/** A little longer than the ski track's own fade-in, so the path's round cap does not show under it. */
const CUT = 8;

function cutStart(points: Pt[], cut: number): Pt[] {
  let left = cut;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1],
      [bx, bz] = points[i];
    const l = Math.hypot(bx - ax, bz - az);
    if (l > left) return [[ax + ((bx - ax) * left) / l, az + ((bz - az) * left) / l], ...points.slice(i)];
    left -= l;
  }
  return [];
}

/** A footpath mapped as the same way as a ski track must not show where the track fades in. */
export function pathAtTrackEnds(points: Pt[], ends: Pt[]): Pt[] {
  const atEnd = ([x, z]: Pt) => ends.some(([ex, ez]) => Math.hypot(x - ex, z - ez) < NEAR);
  let out = atEnd(points[0]) ? cutStart(points, CUT) : points;
  if (out.length && atEnd(points[points.length - 1])) out = cutStart([...out].reverse(), CUT).reverse();
  return out;
}
