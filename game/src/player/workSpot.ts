import * as THREE from "three";
import type { SimState } from "../sim/types";
import { driveOf, pushOffVehicle, VEHICLE_PAD_M } from "../sim/vehicleBase";
import type { Avatar } from "./avatar";

const BODY_R = 0.3;
const _at = new THREE.Vector3();

/** Whether somebody can be stepped to a spot to work there without a wall or a parked vehicle pushing them out again. */
export function standFree(collide: (at: THREE.Vector3, r: number) => boolean, s: SimState, x: number, y: number, z: number): boolean {
  if (collide(_at.set(x, y, z), BODY_R)) return false;
  for (const q of driveOf(s).vehicles) if (pushOffVehicle(q, _at.set(x, y, z), VEHICLE_PAD_M)) return false;
  return true;
}

/** Knocked down or in the middle of a blow: no pose of work may cover that. */
export const inFight = ({ fight }: Pick<Avatar, "fight">): boolean => !!fight && (fight.downT > 0 || !!fight.swing);
