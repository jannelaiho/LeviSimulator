import type { ContextAction } from "../player/actions";
import type { SimState } from "../sim/types";

const BELOW_DOORS_AND_LIFTS = 121;

export const roundScoop = (inRound: () => boolean, canScoop: (s: SimState) => boolean, scoop: (s: SimState) => boolean): ContextAction => ({
  id: "snowball:round-scoop",
  priority: BELOW_DOORS_AND_LIFTS,
  label: (s) => (inRound() && canScoop(s) ? "Scoop a snowball" : null),
  run: scoop,
  mutesPeople: inRound,
});
