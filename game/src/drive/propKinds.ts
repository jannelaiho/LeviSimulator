import type { VehicleKind } from "../sim/driveTypes";

/** What a parked thing of the world becomes once somebody moves it. */
export const PROP_KIND: Record<string, VehicleKind | undefined> = {
  car: "car",
  van: "van",
  pickup: "pickup",
  snowmobile: "snowmobile",
  kicksled: "kicksled",
  mound: "car",
};
