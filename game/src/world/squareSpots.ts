import type { Pt } from "../types";

const OFF_ROAD_PROBES = [
  [0, 0],
  [2.2, 0],
  [-2.2, 0],
  [0, 2.2],
  [0, -2.2],
  [2.4, 1.2],
  [3.2, 1.2],
  [2.4, 2],
  [3.2, 2],
];

export function squareSpots(sq: Pt, taken: (x: number, z: number) => boolean, isOnRoad: (x: number, z: number) => boolean): { santa: Pt; sculptures: Pt[] } {
  const ring = (r0: number, count: number, spacing: number, ok?: (x: number, z: number) => boolean): Pt[] => {
    const out: Pt[] = [];
    for (let r = r0; r < r0 + 30 && out.length < count; r += 3)
      for (let k = 0; k < 36 && out.length < count; k++) {
        const a = (k / 36) * Math.PI * 2 + r * 0.1;
        const x = sq[0] + Math.cos(a) * r,
          z = sq[1] + Math.sin(a) * r;
        if (taken(x, z) || (ok && !ok(x, z))) continue;
        if (out.some((p) => Math.hypot(p[0] - x, p[1] - z) < spacing)) continue;
        out.push([x, z]);
      }
    return out;
  };
  const santa = ring(10, 1, 1)[0] ?? [sq[0] + 10, sq[1]];
  const offRoad = (x: number, z: number) => OFF_ROAD_PROBES.every(([dx, dz]) => !isOnRoad(x + dx, z + dz));
  const sculptures = ring(19, 4, 9, offRoad).filter((p) => Math.hypot(p[0] - santa[0], p[1] - santa[1]) > 8);
  return { santa, sculptures };
}
