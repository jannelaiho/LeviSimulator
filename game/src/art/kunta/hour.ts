import { INKS, vec } from "./inks";

export const HOUR = { now: 12 };
const FORENOON = { until: 10.4, sky: vec("#a9c9b4"), hill: vec("#d9e0d2") };
const NOON = { until: 13.4, sky: vec("#a7c7d6"), hill: vec("#dfe6e6") };
/** Thursday pea soup. */
const AFTERNOON = { until: 24, sky: vec("#b9bd83"), hill: vec("#e2e3c6") };
export const NIGHT = { sky: vec("#27435c"), hill: vec("#3d6079") };
export const INDOOR = { sky: vec(INKS.corridor), hill: vec(INKS.corridor) };

/** The colourist changes the backdrop between panels, never within one. */
export function backdrop(night: boolean, outdoor: boolean) {
  if (!outdoor) return INDOOR;
  if (night) return NIGHT;
  return HOUR.now < FORENOON.until ? FORENOON : HOUR.now < NOON.until ? NOON : AFTERNOON;
}
