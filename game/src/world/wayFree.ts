import type { World } from "../types";
import { VENUE_DOOR_R, type KeepClear } from "./keepClear";
import { inSpot, interactionSpots } from "./spots";

export type WayWorld = World & { keepClear: Pick<KeepClear, "hit"> };

const roomDoors: number[] = [];

/** A door that is not a building's own, such as a meeting room's. The dressing of the yards must not see it, or everything it numbers shifts. */
export function addRoomDoor(x: number, z: number): void {
  roomDoors.push(x, z);
}

/** Whether a thing of radius `r` would stand in front of a door or where people queue for a lift. */
export function inTheWay(world: WayWorld, x: number, z: number, r: number): boolean {
  if (world.keepClear.hit(x, z, r)) return true;
  for (let i = 0; i < roomDoors.length; i += 2) if (Math.hypot(roomDoors[i] - x, roomDoors[i + 1] - z) < VENUE_DOOR_R + r) return true;
  for (const spot of interactionSpots.all()) if ((spot.kind === "lift" || spot.kind === "booth") && inSpot(spot, x, z, r)) return true;
  return false;
}
