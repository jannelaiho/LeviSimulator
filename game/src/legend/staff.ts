import type { SimState } from "../sim/types";

export const STAFF_PRICE = 0.7;
const JONNA_STEPS = 3;

type S = SimState & { legend?: { steps?: { bartender?: number }; bar?: string } };

export function staffPriceIn(s: SimState, venueId: string | null | undefined): number {
  const l = (s as S).legend;
  if (!venueId || !l || l.bar !== venueId) return 1;
  return (l.steps?.bartender ?? 0) >= JONNA_STEPS ? STAFF_PRICE : 1;
}
