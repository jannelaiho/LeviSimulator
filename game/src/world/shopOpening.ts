import type { BuildingKind, Pt, VenueData } from "../types";

export interface VenueFront {
  venue: VenueData;
  pts: Pt[];
  edge: number;
  doorS: number;
  base: number;
  top: number;
  kind: BuildingKind;
}

export interface ShopOpening {
  /** Along the wall: the window before the door, then the one after it; a missing one is 0, 0. */
  segs: [number, number, number, number];
  lo: number;
  hi: number;
  y0: number;
  y1: number;
  inward: number;
}

export function shopOpening(f: Pick<VenueFront, "pts" | "edge" | "doorS" | "base" | "top">): ShopOpening | null {
  const [ax, az] = f.pts[f.edge]!;
  const [bx, bz] = f.pts[(f.edge + 1) % f.pts.length]!;
  const len = Math.hypot(bx - ax, bz - az);
  const nx = -(bz - az) / len,
    nz = (bx - ax) / len;
  let inward = 0;
  for (const [x, z] of f.pts) inward = Math.max(inward, -((x - ax) * nx + (z - az) * nz));
  if (inward < 2.2) return null;
  const lo = Math.max(0.6, f.doorS - 8),
    hi = Math.min(len - 0.6, f.doorS + 8);
  let a0 = lo,
    a1 = Math.min(f.doorS - 1.35, hi),
    b0 = Math.max(f.doorS + 1.35, lo),
    b1 = hi;
  if (a1 - a0 < 1.2) a0 = a1 = 0;
  if (b1 - b0 < 1.2) b0 = b1 = 0;
  if (a0 === a1 && b0 === b1) return null;
  const y0 = f.base + 0.7;
  const y1 = Math.min(f.base + 2.5, f.top - 0.4);
  if (y1 - y0 < 1.0) return null;
  return { segs: [a0, a1, b0, b1], lo, hi, y0, y1, inward };
}

/** The base of a house is a slab in front of the wall: on a slope it rises over the shop windows, so it is laid around them. Returns [from, to, bottom, top] pieces. */
export function baseAround(s0: number, s1: number, bottom: number, top: number, opening: ShopOpening | null): [number, number, number, number][] {
  if (!opening || top <= opening.y0) return [[s0, s1, bottom, top]];
  const { segs, y0, y1 } = opening;
  const out: [number, number, number, number][] = [];
  let at = s0;
  for (const [a, b] of [
    [segs[0], segs[1]],
    [segs[2], segs[3]],
  ] as const) {
    const from = Math.max(a, s0),
      to = Math.min(b, s1);
    if (to - from <= 0) continue;
    out.push([at, from, bottom, top], [from, to, bottom, y0]);
    if (top > y1) out.push([from, to, y1, top]);
    at = to;
  }
  out.push([at, s1, bottom, top]);
  return out.filter(([a, b]) => b - a > 0.01);
}
