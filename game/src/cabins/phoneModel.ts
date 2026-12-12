/**
 * What the phone's cabin shop shows, as plain data: one card per cabin with its state, how far it is and what a
 * tap would do. No DOM or three.js here: tests/cabinsphone-unit.mjs runs it in Node.
 */
import type { SimState } from "../sim/types";
import { BUY_PRICE, CABINS, cabinDef, cabinOf, hasKey, owns, RENT_NIGHTS, RENT_PRICE, rentLeftText, rents } from "./catalogue";

export type CabinStatus = "owned" | "rented" | "free";

export interface CabinCard {
  id: string;
  name: string;
  status: CabinStatus;
  /** one line under the name: when the rent ends, or what the cabin costs */
  line: string;
  /** metres to the door's building from the player, and one of eight arrows for the way (north up) */
  dist: number;
  arrow: string;
  /** null when a tap on that button would do nothing: already held */
  rent: { price: number; label: string } | null;
  buy: { price: number } | null;
  /** the wallet falls short */
  rentShort: boolean;
  buyShort: boolean;
}

const ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];

/** Eight-way arrow for the direction from the player to a point, with north as up (z grows southwards). */
export function arrowTo(px: number, pz: number, x: number, z: number): string {
  const brg = Math.atan2(x - px, -(z - pz));
  return ARROWS[((Math.round(brg / (Math.PI / 4)) % 8) + 8) % 8];
}

/**
 * One card per cabin, in catalogue order. `at` gives where a cabin stands (null when its building is missing from
 * this world), so a cabin the town does not have is left out rather than shown with no place.
 */
export function cabinCards(s: SimState, at: (id: string) => { x: number; z: number } | null): CabinCard[] {
  const out: CabinCard[] = [];
  const money = s.stats.money;
  const held = cabinOf(s).rent;
  for (const c of CABINS) {
    const pos = at(c.id);
    if (!pos) continue;
    const owned = owns(s, c.id);
    const rented = !owned && rents(s, c.id);
    const other = held && held.id !== c.id && s.time < held.until ? cabinDef(held.id)?.name : undefined;
    out.push({
      id: c.id,
      name: c.name,
      status: owned ? "owned" : rented ? "rented" : "free",
      line: owned ? "Yours" : rented ? `Rented ${rentLeftText(s) ?? ""}`.trim() : `€${RENT_PRICE} for ${RENT_NIGHTS} nights · €${BUY_PRICE} to keep`,
      dist: Math.round(Math.hypot(pos.x - s.player.x, pos.z - s.player.z)),
      arrow: arrowTo(s.player.x, s.player.z, pos.x, pos.z),
      // a new rent hands the running one back, so the label says so
      rent: hasKey(s, c.id) ? null : { price: RENT_PRICE, label: other ? `Rent instead of ${other}` : `Rent ${RENT_NIGHTS} nights` },
      buy: owned ? null : { price: BUY_PRICE },
      rentShort: !hasKey(s, c.id) && money < RENT_PRICE,
      buyShort: !owned && money < BUY_PRICE,
    });
  }
  return out;
}
