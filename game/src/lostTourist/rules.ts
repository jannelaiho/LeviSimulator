import type { Pt } from "../types";

export const FEE = 40;
export const TIP = 30;
export const REACH = 3.5;
export const HOTEL_REACH = 8;
export const TRAIL_M = 1.8;
export const TOURIST_MPS = 6;
export const LOSE_M = 40;
export const MIN_WALK_M = 90;

export function pickHotel(hotels: readonly Pt[], from: Pt, r: number): Pt {
  const far = hotels.filter((h) => Math.hypot(h[0] - from[0], h[1] - from[1]) >= MIN_WALK_M);
  const list = far.length ? far : hotels;
  return list[Math.min(list.length - 1, Math.floor(r * list.length))];
}

export const arrived = (px: number, pz: number, tx: number, tz: number, hx: number, hz: number): boolean =>
  Math.hypot(px - hx, pz - hz) <= HOTEL_REACH + 4 && Math.hypot(tx - hx, tz - hz) <= HOTEL_REACH;

export const lostThem = (px: number, pz: number, tx: number, tz: number): boolean => Math.hypot(px - tx, pz - tz) > LOSE_M;

export function trail(px: number, pz: number, at: { x: number; z: number }, dt: number): void {
  const d = Math.hypot(px - at.x, pz - at.z) || 1;
  const step = Math.min(Math.max(0, d - TRAIL_M), TOURIST_MPS * dt);
  at.x += ((px - at.x) / d) * step;
  at.z += ((pz - at.z) / d) * step;
}

export const tip = (secs: number, metres: number): number => {
  const slow = Math.max(0, secs - metres / 1.4 - 30);
  return Math.max(0, Math.round((TIP - slow / 4) / 5) * 5);
};

export const LINES = {
  start: '"I am lost! My hotel is somewhere that way." Walk them there. They will stay close behind you.',
  win: (eur: number) => `The tourist hugs the doorframe. "Home! Finally!" The doorman hands over €${eur} and a tiny cinnamon bun.`,
  lost: "You look back. The tourist has wandered into a snowbank and is asking it for directions.",
  ask: ['"Excuse me? Hotel? It was big. And there was snow."', '"Do you know where the hotel is? It has a door."'],
} as const;
