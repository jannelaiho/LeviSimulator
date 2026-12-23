import type { Season } from "./calendar";
import { clock, sunRises, sunSets } from "./firstSunrise";

const DAY_H = 24;

export function welcomeLine({ sun }: Pick<Season, "sun">): string {
  if (sun.half <= 0) return "Welcome to Levi. There is no sun until January.";
  if (sun.half * 2 >= DAY_H) return "Welcome to Levi. The sun is up. It stays up.";
  return `Welcome to Levi. The sun is up ${clock(sunRises(sun))}–${clock(sunSets(sun))} today.`;
}
