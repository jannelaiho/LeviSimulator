import type { SimState } from "../sim";
import { heatStars } from "../sim/driveTypes";
import { pursuitActive } from "../sim/wanted";

/** During a pursuit the chase plate has the stars, counted its own way, so the other two stay away. */
export function interestStars(s: SimState): number {
  return pursuitActive(s) ? 0 : heatStars(s.drive?.heat ?? 0);
}

export function interestBar(s: SimState): boolean {
  if (pursuitActive(s)) return false;
  const heat = s.brawl?.heat ?? 0;
  const stars = interestStars(s);
  return (heat > 0.5 && (!stars || heatStars(heat) > stars)) || !!s.brawl?.policeComing;
}
