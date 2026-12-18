import type { Pt } from "../types";

interface LiftLike {
  name: string;
  points: Pt[];
}

export function heliLanding(lifts: readonly LiftLike[]): Pt | null {
  const l = lifts.find((q) => /glacier express/i.test(q.name) && q.points.length >= 2);
  if (!l) return null;
  const a = l.points[l.points.length - 2];
  const b = l.points[l.points.length - 1];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const dx = (b[0] - a[0]) / len;
  const dz = (b[1] - a[1]) / len;
  return [b[0] + dx * 10 - dz * 28, b[1] + dz * 10 + dx * 28];
}
