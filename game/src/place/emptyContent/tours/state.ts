import type { SimState } from "../../../sim/types";
import type { ToursState } from "../../../../../places/levi/content/tours/stateTypes";

export const toursOf = (s: SimState): ToursState => (s.tours ??= { booked: null, best: {}, done: {}, memories: [] });
