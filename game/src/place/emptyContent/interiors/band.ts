import type { BandNow } from "../../../../../places/levi/content/interiors/band";

export const BAND_NAME = "";
export const BAND_ROLES = new Set<string>();
export const BANTER: string[] = [];
export const gigOn = (): boolean => false;
export const bandNow = (): BandNow => ({ idx: 0, playing: false, t: 0, song: { name: "", style: "" }, next: { name: "", style: "" } });
export const addBandPoster = (): void => {};
