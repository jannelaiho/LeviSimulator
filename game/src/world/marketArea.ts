import type { Pt } from "../types";

/** No car is parked this close to the middle of the village square. */
export const MARKET_R = 28;

export const inMarket = (square: Pt, x: number, z: number): boolean => Math.hypot(x - square[0], z - square[1]) < MARKET_R;
