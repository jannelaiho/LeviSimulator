import type { VehicleKind } from "../sim/driveTypes";
import { isSled, type Seated, seatUpOf } from "../player/vehicleSeat";
import { carVariant, type Doorway, type VShape, vehicleShape } from "./vehicleLook";

/** seconds a car somebody left still stands on a friend's screen, until the message about it is here */
export const CAR_STAYS_S = 1.2;
const OPEN_SEAT: readonly Doorway[] = [];
/** The doors to get in by: none on a vehicle that is open all round, undefined where there is no way in now. */
export const doorsOf = (kind: VehicleKind, shape: VShape | undefined, onItsRoof: boolean): readonly Doorway[] | undefined =>
  onItsRoof ? undefined : isSled(kind) ? OPEN_SEAT : shape?.doors;

/** A car standing at a place, for somebody about to get in before its model is there. `y` is the ground under it. */
export function carAt(kind: VehicleKind, color: string, at: { x: number; y: number; z: number; yaw: number }): Seated {
  if (isSled(kind)) return { kind, x: at.x, y: at.y, z: at.z, yaw: at.yaw, doors: OPEN_SEAT };
  const { seatY, seatZ, doors } = vehicleShape(kind, carVariant(color));
  const seatUp = seatY === undefined ? 0 : seatUpOf(seatY);
  return { kind, x: at.x, y: at.y + seatUp, z: at.z, yaw: at.yaw, seatUp, seatZ: seatY === undefined ? undefined : seatZ, doors };
}
