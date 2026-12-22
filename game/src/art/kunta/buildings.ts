import type { Pt } from "../../types";
import type { ArtBend } from "../hooks";

export const ROOF_SNOW_M = 0.75;
/** People climb roofs where today's look has them, so no roof sinks further than its snow is deep: they stand in snow, not on air. */
const MAX_DROP_M = ROOF_SNOW_M - 0.1;

/** The municipality would like every roof flat, and has got as far as the snow allows. */
export function flattenBuilding(points: Pt[], _ground: number, top: number): ArtBend {
  const x = points.reduce((s, p) => s + p[0], 0) / points.length;
  const z = points.reduce((s, p) => s + p[1], 0) / points.length;
  return {
    x,
    z,
    split: () => {},
    move(pos, i) {
      const over = pos[i + 1]! - top;
      if (over > 0) pos[i + 1]! -= Math.min(over * 0.87, MAX_DROP_M);
    },
  };
}
