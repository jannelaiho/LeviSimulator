/**
 * A counter's menu rows (src/sim/items.ts MenuEntry, plus the rows other systems add: jobs, guns, permits, packs)
 * as choice-wheel choices: a short label, the price the till will charge, greyed out when the wallet is short, and
 * the group the row sits in once the list is long enough to be grouped. No DOM; tests/choicewheel-unit.mjs runs it.
 */
import { ITEMS, type MenuEntry } from "../sim/items";
import type { ItemId } from "../sim/types";
import { shortLabel } from "./choiceLayout";
import type { Choice, ChoiceGroup } from "./choiceWheel";

export interface CounterChoice extends Choice {
  entry: MenuEntry;
}

/** a long counter's groups, in ring order (clockwise from the top); rows of no group go to COUNTER_REST */
export const COUNTER_GROUPS: readonly ChoiceGroup[] = [
  { id: "beer", label: "Beer & cider" },
  { id: "shot", label: "Shots" },
  { id: "drink", label: "Wine & cocktails" },
  { id: "hot", label: "Hot drinks" },
  { id: "soft", label: "Soft drinks" },
  { id: "food", label: "Food" },
  { id: "snack", label: "Pastries & snacks" },
  { id: "shop", label: "Smokes & odds" },
  { id: "skis", label: "Skis & passes" },
  { id: "party", label: "Party" },
  { id: "work", label: "Work & deals" },
  { id: "hunt", label: "Hunting" },
  { id: "shelf", label: "Hunting shelf" },
  { id: "local", label: "Ask a local", full: "A local who knows a guy" },
  { id: "cards", label: "Bufo cards" },
];
export const COUNTER_REST: ChoiceGroup = { id: "other", label: "Other" };

/** the group of an action row, when the row does not say */
const ACTION_GROUP: Record<string, string> = {
  kippis: "party",
  contest: "party",
  roulette: "party",
  dance: "party",
  karaoke: "party",
  shotski: "party",
  "crime:shift": "work",
  "crime:pantti": "work",
  "hunt:sell": "work",
  "hunt:pelt": "work",
  "hunt:licence": "hunt",
  "hunt:moose": "hunt",
  "cards:buy": "cards",
  "skihire:reissue": "skis",
  "skihire:stash": "skis",
};

/**
 * Rows that start something away from the counter (a contest, the dance floor, a night's sleep, a hold-up): the
 * wheel closes after them. Anything else is a purchase and the counter stays open for the next one.
 */
const LEAVES = new Set(["contest", "roulette", "dance", "karaoke", "sleep", "sauna", "avanto", "shotski", "crime:till"]);
export const leavesCounter = (e: MenuEntry): boolean => e.kind === "action" && LEAVES.has(e.id);

const HAPPY = " (happy hour!)";

/**
 * Choices for a counter's rows. `priceOf` is what the till charges for an item today (happy hour, regulars'
 * discount); action rows carry their own price.
 */
export function counterChoices(entries: readonly MenuEntry[], money: number, priceOf: (id: ItemId) => number): CounterChoice[] {
  return entries.map((e) => {
    const item = e.kind === "item" ? ITEMS[e.id as ItemId] : undefined;
    const happy = e.label.endsWith(HAPPY);
    const full = happy ? e.label.slice(0, -HAPPY.length) : e.label;
    const price = item ? priceOf(e.id as ItemId) : e.price;
    const sub = price !== undefined ? `€${price}${happy ? " · happy hour" : ""}` : e.note;
    return {
      id: e.id,
      label: e.short ?? item?.short ?? shortLabel(full),
      full,
      sub,
      price,
      disabled: price !== undefined && price > money,
      group: e.group ?? (item ? item.cat : ACTION_GROUP[e.id]),
      entry: e,
    };
  });
}
