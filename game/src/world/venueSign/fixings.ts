import * as THREE from "three";
import { box, cyl, rod } from "../mesh";
import { SNOW, SNOW_SHADE } from "../roofs";
import type { SignMake } from "./spec";

type Part = { geo: THREE.BufferGeometry; color: THREE.Color };
const C = (h: string) => new THREE.Color(h);
const IRON = C("#2a2b2d"),
  KELO_EDGE = C("#6d675d"),
  TRAY_EDGE = C("#24262a"),
  TIN = C("#8b9094"),
  SHADE = C("#1f3a30"),
  BULB = C("#ffd9a0");

/** Metres from the front of the sign to its back. */
export const DEPTH: Record<SignMake, number> = { kelo: 0.12, letters: 0.05, neon: 0.13, box: 0.26, enamel: 0.04 };
/** Set back from the picture's edge, which on a slab is wavy. */
const INSET: Record<SignMake, number> = { kelo: 0.13, letters: 0, neon: 0.01, box: 0.02, enamel: 0.03 };
const EDGE: Record<SignMake, THREE.Color> = { kelo: KELO_EDGE, letters: IRON, neon: TRAY_EDGE, box: TIN, enamel: IRON };

/** What holds the sign up: the wall this far behind it, with arms this far left and right of its middle, the porch roof it stands on, whose middle is `doorX` along the sign, or its own posts. */
export type SignHold = { on: "wall"; reach: number; arm: number } | { on: "porch"; doorX: number } | { on: "posts" };

export const INTO_WALL_M = 0.2;
/** How far from the sign's middle its arms can be, best first: a house front can be narrower than its sign. */
export const armsAt = (w: number): number[] => [Math.min(w / 2 - 0.3, Math.max(0.5, w * 0.34)), w * 0.15];
const PORCH_LEG_M = 0.5,
  PORCH_LEG_X = 0.9,
  POST_X = 0.6;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The sign's body, seen from its front: x along it, y up from its middle, z towards the street. `lit` parts glow like any lamp. */
export function signFixings(make: SignMake, w: number, h: number, hold: SignHold): { solid: Part[]; lit: Part[] } {
  const d = DEPTH[make],
    e = INSET[make],
    top = h / 2;
  const solid: Part[] = [],
    lit: Part[] = [];
  const iron = (geo: THREE.BufferGeometry) => solid.push({ geo, color: IRON });
  const snow = (width: number, deep: number, thick: number, y: number, z: number) =>
    solid.push(
      { geo: box(width, thick * 0.5, deep, 0, y + thick * 0.25, z), color: SNOW_SHADE },
      { geo: box(width - 0.06, thick * 0.6, deep * 0.8, 0.01, y + thick * 0.7, z), color: SNOW },
    );

  if (make === "letters") for (const y of [-top + 0.28, -top + 0.68]) iron(new THREE.BoxGeometry(w - 0.3, 0.035, 0.04).translate(0, y, -d - 0.02));
  else {
    solid.push({ geo: new THREE.BoxGeometry(w - e * 2, h - e * 2, d - 0.02).translate(0, 0, -d / 2), color: EDGE[make] });
    snow(w - e * 2 - (make === "kelo" ? 0.16 : 0.04), Math.max(0.12, d + 0.02), make === "box" ? 0.15 : 0.1, top - (make === "kelo" ? 0.07 : 0.01), -d / 2);
  }

  if (hold.on === "wall") {
    const back = -hold.reach - INTO_WALL_M;
    for (const x of [-hold.arm, hold.arm]) {
      iron(rod(v(x, top * 0.35, -d), v(x, top * 0.35, back), 0.028, 4));
      iron(rod(v(x, -top * 0.5, -d), v(x, -top * 0.5, back), 0.028, 4));
    }
  } else if (hold.on === "porch") {
    const reach = w / 2 - 0.1;
    for (const side of [-PORCH_LEG_X, PORCH_LEG_X]) {
      const x = Math.max(-reach, Math.min(reach, hold.doorX + side));
      iron(new THREE.BoxGeometry(0.06, PORCH_LEG_M + top, 0.06).translate(x, -top / 2 - PORCH_LEG_M / 2, -d - 0.02));
    }
  } else for (const x of [-POST_X, POST_X]) solid.push({ geo: cyl(0.06, 0.06, 0.3, 6, x, -top + 0.05, -d / 2), color: C("#3a2a1e") });

  if (make === "kelo" || make === "enamel") {
    const n = Math.max(1, Math.round(w / 2));
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * w;
      const neck = top + 0.34;
      iron(rod(v(x, top - 0.1, -d), v(x, neck, 0.05), 0.018, 4));
      iron(rod(v(x, neck, 0.05), v(x, neck + 0.02, 0.38), 0.018, 4));
      solid.push({ geo: cyl(0.04, 0.15, 0.14, 7, x, neck - 0.05, 0.42), color: SHADE });
      lit.push({ geo: cyl(0.12, 0.12, 0.03, 7, x, neck - 0.125, 0.42), color: BULB });
    }
  }
  return { solid, lit };
}
