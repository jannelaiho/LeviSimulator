import { addHoldVariant } from "../crime/holdVariant";
import type { ContextAction } from "../player/actions";
import type { VehicleState } from "../sim/driveTypes";
import type { SimState } from "../sim/types";
import { canMend, mendSled, ownVehicle, RESCUE_PRICE, type SledDeal } from "./rules";
import type { SledSpot } from "./spot";

export interface MendSite {
  spots(s: SimState): SledSpot[];
  /** The vehicle that E is for right now. */
  near(s: SimState): { x: number; z: number } | null;
  /** Pushing it up and brushing the snow off come first: they are on the same key. */
  busy(s: SimState): boolean;
  settle(s: SimState, r: SledDeal): void;
}

/** Hold E at my own wreck, on the action that drives it, so the two never compete for the key. */
export function offerMending(vehicle: ContextAction, site: MendSite, getState: () => SimState): void {
  const spotOf = (s: SimState): SledSpot | null => site.spots(s).find((at) => canMend(s, at)) ?? null;
  const target = (s: SimState): VehicleState | null => {
    const v = ownVehicle(s);
    if (!v || v.damage < 100) return null;
    const near = site.near(s);
    return near && near.x === v.x && near.z === v.z && !site.busy(s) && spotOf(s) ? v : null;
  };
  addHoldVariant<VehicleState>(
    vehicle,
    {
      target,
      stillThere: (s) => !!spotOf(s),
      label: () => `Have it mended (€${RESCUE_PRICE})`,
      act: (s) => {
        const at = spotOf(s);
        if (at) site.settle(s, mendSled(s, at));
      },
      missed: () => {},
    },
    getState,
  );
}
