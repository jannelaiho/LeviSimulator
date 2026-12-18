import type { TourSites } from "../../../../../places/levi/content/tours/sites";

export const hasTours = false;
// biome-ignore lint/plugin/no-unknown-cast: an empty stand-in; callers read only lamps and clear unless hasTours
export const tourSites = (): TourSites => ({ lamps: [], clear: [] }) as unknown as TourSites;
export const tourKeepClear = (): boolean => false;
