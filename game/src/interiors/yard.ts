import * as THREE from "three";
import { OUTSIDE } from "../world/outside";
import type { Animator } from "./buildTypes";
import type { InteriorLayout, Room } from "./layoutTypes";

/** A house as it stands in its yard: outside its walls and above its ceiling the daylight falls. */
export type House = Pick<Room, "x0" | "x1" | "z0" | "z1" | "h">;

const CEILING_T = 0.1;
const SKY_LIT = 32767;
/** How far in front of a face the light must be able to stand. */
const IN_FRONT = 0.01;
/** Over this many metres from the door a person's light changes from the room's to the yard's. */
const DOORSTEP = 1.5;

const gapTo = (h: House, x: number, z: number): number => Math.hypot(Math.max(h.x0 - x, 0, x - h.x1), Math.max(h.z0 - z, 0, z - h.z1));
const indoors = (houses: House[], x: number, y: number, z: number): boolean => houses.some((h) => y < h.h + CEILING_T && gapTo(h, x, z) === 0);

/** Marks the faces that look out into the open, which `surfaces.ts` lights with the daylight of the hour. */
export function markOpenAir(solid: THREE.BufferGeometry, houses: House[]): void {
  const pos = solid.getAttribute("position");
  const nor = solid.getAttribute("normal");
  const grain = solid.getAttribute("aGrain");
  const index = solid.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const middle = (of: "getX" | "getY" | "getZ") => corners.reduce((sum, c) => sum + pos[of](c) / 3 + (nor[of](c) * IN_FRONT) / 3, 0);
    if (indoors(houses, middle("getX"), middle("getY"), middle("getZ"))) continue;
    for (const c of corners) (grain.array as Int16Array)[c * 4 + 3] = SKY_LIT;
  }
}

/** People and the things they carry are lit by the room's one sky light, so it follows the player out into the yard. */
export function yardLight(lay: InteriorLayout, houses: House[], hemi: THREE.HemisphereLight): Animator {
  const sky = hemi.color.clone();
  const ground = hemi.groundColor.clone();
  return ({ x, z }) => {
    let out = DOORSTEP;
    for (const h of houses) out = Math.min(out, gapTo(h, x, z));
    const k = (OUTSIDE.day.value * out) / DOORSTEP;
    hemi.color.lerpColors(sky, OUTSIDE.snow, k);
    hemi.groundColor.lerpColors(ground, OUTSIDE.snow, k);
    hemi.intensity = THREE.MathUtils.lerp(lay.hemi.i, Math.PI, k);
  };
}
