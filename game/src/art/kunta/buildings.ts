import type { Pt } from "../../types";
import type { ArtBend } from "../hooks";

/** Everything above the eaves is pressed down to the flat roof the municipality approved in 1974. */
export function flattenBuilding(points: Pt[], _ground: number, top: number): ArtBend {
  const x = points.reduce((s, p) => s + p[0], 0) / points.length;
  const z = points.reduce((s, p) => s + p[1], 0) / points.length;
  return {
    x,
    z,
    split: () => {},
    move(pos, i) {
      const over = pos[i + 1]! - top;
      if (over > 0) pos[i + 1] = top + over * 0.13;
    },
  };
}
