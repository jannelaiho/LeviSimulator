/**
 * Things to keep, sold at the ski rental counters: wardrobe pieces and a season lift pass. Money otherwise only buys
 * what is used up the same day, so this is what a full wallet is for. Every piece is new; nothing that is free today
 * costs money. The looks are in REWARD_LOOKS (src/profiles/look.ts) and travel to other players in the wire look.
 * Plain state only, so tests/shop-unit.mjs runs it in Node.
 */
import { day, toast } from "../sim/state";
import { progOf } from "../sim/progress";
import type { SimState } from "../sim/types";
import { SHOP_LOOKS, type ShopLook } from "./looks";

export { SHOP_LOOKS, type ShopLook };

export const SEASON_PASS_ID = "shop:season";
export const SEASON_PASS_PRICE = 290;

interface ShopState {
  v: 1;
  season?: boolean;
  /** the last day the season pass handed out a day pass */
  seasonDay?: number;
}
type WithShop = SimState & { shop?: ShopState };

export function shopOf(s: SimState): ShopState {
  const x = s as WithShop;
  if (!x.shop || typeof x.shop !== "object") x.shop = { v: 1 };
  return x.shop;
}

export const ownsLook = (s: SimState, id: string): boolean => progOf(s).unlocked.includes(id);
export const hasSeasonPass = (s: SimState): boolean => !!shopOf(s).season;

export type BuyResult = { ok: true; look?: ShopLook } | { ok: false; why: "owned" | "money" | "unknown" };

/** Pays for one shop row and hands it over. The caller says the line and wears a look. */
export function buyFromShop(s: SimState, id: string): BuyResult {
  const st = s.stats;
  if (id === SEASON_PASS_ID) {
    const sh = shopOf(s);
    if (sh.season) return { ok: false, why: "owned" };
    if (st.money < SEASON_PASS_PRICE) return { ok: false, why: "money" };
    st.money -= SEASON_PASS_PRICE;
    sh.season = true;
    sh.seasonDay = day(s);
    st.hasLiftPass = true;
    return { ok: true };
  }
  const look = SHOP_LOOKS.find((l) => l.id === id);
  if (!look) return { ok: false, why: "unknown" };
  if (ownsLook(s, id)) return { ok: false, why: "owned" };
  if (st.money < look.price) return { ok: false, why: "money" };
  st.money -= look.price;
  progOf(s).unlocked.push(id);
  return { ok: true, look };
}

/**
 * Each new day the season pass puts a day pass in the pocket. A pass the ski patrol took stays taken until the
 * next morning, so the season pass is no shield against being caught drunk on a lift.
 */
export function renewSeasonPass(s: SimState): void {
  const sh = (s as WithShop).shop;
  if (!sh?.season || s.stats.hasLiftPass) return;
  const d = day(s);
  if ((sh.seasonDay ?? 0) >= d) return;
  sh.seasonDay = d;
  s.stats.hasLiftPass = true;
  toast(s, `Day ${d}: your season pass beeps you a fresh lift pass.`, "good");
}
