import { pointAnchor } from "../place/anchors";
import { HUT_ID } from "./proto";

export const HUT_NAME = "The open hut";

export interface Spot {
  x: number;
  z: number;
}

const AT = pointAnchor("hut.at");
const FACING = pointAnchor("hut.facing");
/** the hut's own +z, its front, on the map */
export const HUT_YAW = Math.atan2(FACING.x - AT.x, FACING.z - AT.z);
const C = Math.cos(HUT_YAW);
const S = Math.sin(HUT_YAW);

export const BODY_W = 4.6;
export const BODY_D = 3.8;
export const DOOR_X = -0.9;
export const BLOCK = { x: 3.7, z: 1.7 } as const;

export const toWorld = (lx: number, lz: number): Spot => ({ x: AT.x + lx * C + lz * S, z: AT.z - lx * S + lz * C });

export const HUT_AT: Spot = AT;
export const DOOR: Spot = toWorld(DOOR_X, BODY_D / 2 + 0.75);
export const BLOCK_AT: Spot = toWorld(BLOCK.x, BLOCK.z);
export const HUT_DOOR = { id: HUT_ID, door: [DOOR.x, DOOR.z] as [number, number], yaw: HUT_YAW + Math.PI };

const CLEAR_M = 9;
export const hutClear = (): number[] => {
  const front = toWorld(0, 10);
  return [AT.x, AT.z, CLEAR_M, front.x, front.z, 6];
};
