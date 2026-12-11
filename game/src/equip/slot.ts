/**
 * What the one-slot hotbar and the touch HANDS button show for the equipped thing: an icon from the touch icon
 * set and a short verb for Q. Pure, so the choice is unit-tested; the hotbar feature draws it.
 */
import type { Equipped } from "../sim/equipped";

/** What the slot shows now, set by hotbar.feature.ts; the touch HANDS button reads the icon from here. */
export const equipShown: { icon: SlotIcon; verb: string } = { icon: "hand", verb: "" };

export type SlotIcon = "hand" | "drink" | "smoke" | "ball" | "weapon" | "gun" | "sled" | "car" | "lift" | "horn" | "smile";

export function slotIcon(e: Equipped): SlotIcon {
  switch (e.kind) {
    case "drink":
      return "drink";
    case "smoke":
      return "smoke";
    case "snowball":
      return "ball";
    case "weapon":
      return "weapon";
    case "gun":
      return "gun";
    case "sled":
      return "sled";
    case "ride":
      return e.id === "lift" ? "lift" : e.id === "reindeer" || e.id === "husky" || e.id === "sleigh" ? "smile" : "car";
    default:
      return "hand";
  }
}

/**
 * The Q verb for the slot. `qId`/`qLabel` are the Q action that ranks first now (null: none), so the slot never
 * promises what Q will not do: a use:* action gets the item's short verb, anything else (horn, pat, skis on, stop
 * the conga) its own label. Empty hands with nothing on Q read "Punch" only where a punch can happen (`fists`).
 */
export function slotVerb(e: Equipped, qId: string | null, qLabel: string | null): string {
  if (qId && qId.startsWith("use:")) {
    switch (e.kind) {
      case "gun":
        return "Fire";
      case "snowball":
        return "Throw";
      case "weapon":
        return "Swing";
      case "smoke":
        return "Drag";
      case "drink":
        return qLabel && /^Put\b/.test(qLabel) ? "Put down" : qLabel && /^Drag\b/.test(qLabel) ? "Drag" : "Sip";
      default:
        return "Punch";
    }
  }
  if (qLabel) return shortLabel(qLabel);
  return "";
}

/**
 * The C hint under the slot: what C does now ("Skis on", "Snowboard off", "Butt-slide"), or "" when C has nothing to
 * say. A silent C (the skis' "" on a road) shows nothing, so the hint never promises what C will not do.
 */
export function skisHint(cLabel: string | null): string {
  return cLabel ? shortLabel(cLabel) : "";
}

/** "Pat the reindeer" → "Pat the reindeer"; drops a trailing count "(3/4)" and any markup */
function shortLabel(l: string): string {
  return l
    .replace(/<[^>]+>/g, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}

/** The name under the verb: what is held, or the ride. */
export function slotName(e: Equipped, drinkName: (id: string) => string, weaponName: (id: string) => string): string {
  switch (e.kind) {
    case "drink":
      return drinkName(e.id!);
    case "smoke":
      return "cigarette";
    case "snowball":
      return "snowball";
    case "weapon":
    case "gun":
      return weaponName(e.id!);
    case "sled":
      return e.id === "tube" ? "snow tube" : "toboggan";
    case "ride":
      return RIDE_NAME[e.id!] ?? e.id!;
    default:
      return "empty hands";
  }
}

const RIDE_NAME: Record<string, string> = {
  lift: "chairlift",
  sleigh: "reindeer sleigh",
  husky: "husky sled",
  police: "police car",
  kicksled: "kick sled",
};
