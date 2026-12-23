import type { VehicleKind } from "../sim/driveTypes";
import { type Seated, seatUpOf } from "../player/vehicleSeat";
import { carVariant, vehicleShape } from "./vehicleLook";

/** A car standing at a place, for somebody about to get in before its model is there. `y` is the ground under it. */
export function carAt(kind: VehicleKind, color: string, at: { x: number; y: number; z: number; yaw: number }): Seated | null {
  if (kind === "kicksled" || kind === "snowmobile" || kind === "snowcat") return null;
  const { seatY, seatZ, doors } = vehicleShape(kind, carVariant(color));
  const seatUp = seatY === undefined ? 0 : seatUpOf(seatY);
  return { kind, x: at.x, y: at.y + seatUp, z: at.z, yaw: at.yaw, seatUp, seatZ: seatY === undefined ? undefined : seatZ, doors };
}
