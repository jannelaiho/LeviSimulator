import type { Pt } from "../types";

interface LiftLike {
  name: string;
  points: Pt[];
}

/**
 * Where the helicopter sets players down: beside the top station of the Glacier Express, 28 m off the lift line so
 * the chairs pass clear of it. The ski hire hut is placed around the same point (player/skiHire.ts), so a new
 * player flying up finds skis and a pass at once. Null when the lift is missing from the world data.
 */
export function heliLanding(lifts: readonly LiftLike[]): Pt | null {
  const l = lifts.find((q) => /glacier express/i.test(q.name) && q.points.length >= 2);
  if (!l) return null;
  const a = l.points[l.points.length - 2];
  const b = l.points[l.points.length - 1];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const dx = (b[0] - a[0]) / len;
  const dz = (b[1] - a[1]) / len;
  // one step past the station along the line and then to the side
  return [b[0] + dx * 10 - dz * 28, b[1] + dz * 10 + dx * 28];
}
