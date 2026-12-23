import { PARK_RANGE_CM } from "../net/protocol";
import type { DriveCommand, DriveState, VehicleState } from "../sim/driveTypes";
import { canClear } from "../sim/vehicle";
import { isMoving, VEHICLE_SPECS } from "../sim/vehicleBase";

const ROAD_M = 4;
const PATH_M = 6;
const WALL_M = 1.2;
const UNSEEN_M = 120;
const HOME_M = 1;
const BAY_FREE_M = 5;

export interface StrayPlace {
  carRoadEdge(x: number, z: number): number;
  pathEdge(x: number, z: number): number;
  nearBuilding(x: number, z: number, margin: number): boolean;
}

type Spot = { x: number; z: number };

/** By a footpath or with its side against a house, away from every road for cars. */
export function outOfPlace(v: Pick<VehicleState, "x" | "z" | "yaw" | "kind">, place: StrayPlace): boolean {
  if (place.carRoadEdge(v.x, v.z) <= ROAD_M) return false;
  const reach = VEHICLE_SPECS[v.kind].len / 2 - 0.3;
  for (let k = -1; k <= 1; k++) {
    const x = v.x - Math.sin(v.yaw) * reach * k;
    const z = v.z - Math.cos(v.yaw) * reach * k;
    if (place.pathEdge(x, z) < PATH_M || place.nearBuilding(x, z, WALL_M)) return true;
  }
  return false;
}

/** The next car to clear away, when nobody is near enough to see it go or come back to its own place. */
export function strayToClear(
  d: DriveState,
  me: Spot,
  homes: readonly { x: number; z: number; yaw: number }[],
  place: StrayPlace,
  friendNear: (x: number, z: number, m: number) => boolean,
): Extract<DriveCommand, { a: "clearStray" }> | null {
  const unseen = (o: Spot): boolean => Math.hypot(o.x - me.x, o.z - me.z) > UNSEEN_M && !friendNear(o.x, o.z, UNSEEN_M);
  for (const v of d.vehicles) {
    if (v.leftBy || isMoving(v) || !canClear(v, d) || !unseen(v)) continue;
    if (v.propId < 0) {
      if (outOfPlace(v, place)) return { a: "clearStray", id: v.id };
      continue;
    }
    const home = homes[v.propId];
    if (!home || Math.hypot(home.x - v.x, home.z - v.z) < HOME_M || !unseen(home)) continue;
    // the room hears of a parked car only from somebody about there
    if (Math.hypot(home.x - me.x, home.z - me.z) * 100 > PARK_RANGE_CM - 1000) continue;
    if (d.vehicles.some((o) => o !== v && Math.hypot(o.x - home.x, o.z - home.z) < BAY_FREE_M) || !outOfPlace(v, place)) continue;
    return { a: "clearStray", id: v.id, home: { x: home.x, z: home.z, yaw: home.yaw + Math.PI } };
  }
  return null;
}
