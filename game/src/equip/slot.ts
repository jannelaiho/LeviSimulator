import { WEAPONS } from "../combat/weapons";
import type { ActionKind } from "../player/actionKind";
import type { Equipped } from "../sim/equipped";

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

export function slotVerb(e: Equipped, qId: string | null, qLabel: string | null, qKind: ActionKind | null = null): string {
  if (qId && qId.startsWith("use:")) {
    switch (e.kind) {
      case "gun":
        return "Fire";
      case "snowball":
        return "Throw";
      case "weapon":
        if (e.id === "slingshot") return "Shoot";
        return e.id && WEAPONS[e.id as keyof typeof WEAPONS]?.throwOnly ? "Throw" : "Swing";
      case "smoke":
        return "Drag";
      case "drink":
        return qKind === "put" ? "Put down" : qKind === "drag" ? "Drag" : "Sip";
      default:
        return "Punch";
    }
  }
  if (qLabel) return shortLabel(qLabel);
  return "";
}

export function skisHint(cLabel: string | null): string {
  return cLabel ? shortLabel(cLabel) : "";
}

function shortLabel(l: string): string {
  return l
    .replace(/<[^>]+>/g, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}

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
