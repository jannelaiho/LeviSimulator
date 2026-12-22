import { place } from "../place/index.ts";
import { type Sun, sunkAt } from "./solar";

const QUARTER_H = 0.25;
const AURORA_DEG = 10;
const SHORTEST_AURORA_H = 0.5;

const quarterFrom = (hour: number): number => Math.ceil(hour / QUARTER_H - 1e-6) * QUARTER_H;

/** Later than `hour` when the sun is still up then: once it is `deg` degrees under the horizon, at the latest at `latest`. */
export function onceDark(sun: Sun, hour: number, deg: number, latest: number): number {
  const dark = sunkAt(place.latitude, sun, deg);
  return Math.max(hour, dark === null ? latest : Math.min(latest, quarterFrom(dark)));
}

export const lightNight = (sun: Sun): boolean => sunkAt(place.latitude, sun, AURORA_DEG) === null;

/** The hours moved into the dark part of the night, or null when the night has no room for them. */
export function auroraHours(sun: Sun, from: number, lasts: number): [number, number] | null {
  const dark = sunkAt(place.latitude, sun, AURORA_DEG);
  if (dark === null) return null;
  const start = Math.max(from, quarterFrom(dark));
  const end = Math.min(start + lasts, 24 + 2 * sun.noon - dark);
  return end - start >= SHORTEST_AURORA_H ? [start, end] : null;
}
