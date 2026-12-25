import { LEAVES } from "../../../places/levi/content/coffeecard/places";
import { ITEMS } from "../sim/items";
import type { ItemId, SimState } from "../sim/types";
import type { CardPlace } from "./types";

export const PLACES: readonly CardPlace[] = LEAVES.flat();
const ON_CARD = new Set(PLACES.map((p) => p.venue));
const NOT_SERVED = new Set(["shop", "skis"]);

export const hasStamp = (s: SimState, venue: string): boolean => !!s.coffeeCard?.includes(venue);

export function stampCount(s: SimState): number {
  let n = 0;
  if (s.coffeeCard) for (const p of PLACES) if (hasStamp(s, p.venue)) n++;
  return n;
}

export const cardFull = (s: SimState): boolean => PLACES.length > 0 && stampCount(s) >= PLACES.length;

export function stampCard(s: SimState, id: ItemId): void {
  const at = s.player.venueId;
  if (!at || !ON_CARD.has(at) || hasStamp(s, at) || NOT_SERVED.has(ITEMS[id].cat)) return;
  (s.coffeeCard ??= []).push(at);
}

export const cupOnTheCard = (s: SimState, id: ItemId): boolean => id === "coffee" && cardFull(s) && ON_CARD.has(s.player.venueId ?? "");

export function nextStamp<V extends { id: string; door: readonly number[] }>(s: SimState, venues: readonly V[]): V | null {
  let best: V | null = null;
  let bestM = Infinity;
  for (const v of venues) {
    if (!ON_CARD.has(v.id) || hasStamp(s, v.id)) continue;
    const m = Math.hypot(v.door[0] - s.player.x, v.door[1] - s.player.z);
    if (m < bestM) (bestM = m), (best = v);
  }
  return best;
}
