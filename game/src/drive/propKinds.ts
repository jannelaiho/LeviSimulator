import type { VehicleKind } from "../sim/driveTypes";

/** metres: a parked car heard to rest this near its own place is drawn in it by those who have not put the car up */
export const DRAWN_AT_HOME_M = 12;

/** What a parked thing of the world becomes once somebody moves it. */
export const PROP_KIND: Record<string, VehicleKind | undefined> = {
  car: "car",
  van: "van",
  pickup: "pickup",
  snowmobile: "snowmobile",
  kicksled: "kicksled",
  mound: "car",
};
