// The two vehicle.ts steps that carCrash.ts must call back into. vehicle.ts imports carCrash.ts, so carCrash
// reaches them through this table (filled once when vehicle.ts loads) instead of importing vehicle.ts.
import type { VehicleState } from "./driveTypes";
import type { SimState, SimWorld } from "./types";

type VehicleStep = (s: SimState, v: VehicleState, w: SimWorld) => void;

export const vehicleHooks: { collide: VehicleStep; exit: VehicleStep } = {
  collide: () => {
    throw new Error("vehicleHooks.collide used before sim/vehicle.ts loaded");
  },
  exit: () => {
    throw new Error("vehicleHooks.exit used before sim/vehicle.ts loaded");
  },
};
