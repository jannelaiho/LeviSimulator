import type { DriveState, VehicleState } from "../sim/driveTypes";
import { wrapAngle } from "../math.ts";
import { propSnow } from "../sim/vehicle";
import { isMoving } from "../sim/vehicleBase";
import type { Takeable } from "../world/props";

const HOME_M = 0.02;
const HOME_RAD = 0.01;
const SNOW_GONE = 0.01;

const whole = (v: VehicleState): boolean =>
  !(v.damage > 0) && !v.cracked && !v.airbag && !v.flip && !v.dent?.some((n) => n > 0) && !v.bumper?.some((n) => n > 0);

/** A village car that has been made loose and still stands as it was parked, so its place in the village's own mesh still looks right. */
export function untouched(v: VehicleState, d: DriveState, home: Takeable | undefined): boolean {
  if (!home || v.propId < 0 || v.id === d.current || v.id === d.brushing || v.id === d.pushing || v.id === d.tow?.id) return false;
  if (v.entered || v.impounded || v.buried || isMoving(v) || (v.alarm ?? 0) > 0 || (v.sink ?? 0) > 0 || v.steer !== 0) return false;
  if (Math.abs(v.x - home.x) > HOME_M || Math.abs(v.z - home.z) > HOME_M || Math.abs(wrapAngle(v.yaw - home.yaw - Math.PI)) > HOME_RAD) return false;
  const fresh = propSnow(v.propId, v.kind) - SNOW_GONE;
  return whole(v) && (v.snow ?? 0) >= fresh && (v.screen ?? 0) >= fresh;
}
