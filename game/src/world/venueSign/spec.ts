import type { VenueData, VenueKind } from "../../types";
import type { SignIcon } from "./letters";

/**
 * kelo: a slab of grey dead-standing pine with the name cut into it. letters: cut plates on two rails, no board.
 * neon: a tube on a steel tray. box: a plastic shop box lit from inside. enamel: a baked plate, screwed on.
 */
export type SignMake = "kelo" | "letters" | "neon" | "box" | "enamel";
export type SignColor = "cream" | "black" | "blue" | "red" | "green" | "yellow" | "amber" | "pink" | "ice" | "brown";

export interface VenueSignSpec {
  make: SignMake;
  name: string;
  /** Small words over and under the name. */
  above?: string;
  below?: string;
  /** Letters, and what they stand on. On `letters` the ground is the edge that keeps them off the wall. */
  ink: SignColor;
  ground: SignColor;
  icon?: SignIcon;
}

export const KIND_ICON: Record<VenueKind, SignIcon> = {
  bar: "mug",
  club: "note",
  restaurant: "fork",
  cafe: "cup",
  hotel: "bed",
  shop: "basket",
  rental: "skis",
  sauna: "steam",
};

const USUAL: Record<VenueKind, Pick<VenueSignSpec, "make" | "ink" | "ground" | "icon">> = {
  bar: { make: "neon", ink: "amber", ground: "black" },
  club: { make: "neon", ink: "pink", ground: "black" },
  restaurant: { make: "kelo", ink: "black", ground: "cream" },
  cafe: { make: "enamel", ink: "cream", ground: "blue" },
  hotel: { make: "letters", ink: "cream", ground: "black" },
  shop: { make: "box", ink: "red", ground: "cream" },
  rental: { make: "box", ink: "blue", ground: "cream", icon: "skis" },
  sauna: { make: "kelo", ink: "black", ground: "cream", icon: "steam" },
};

/** The map says which hotel is the player's; the building does not. */
export const nameOnSign = (name: string): string => name.replace(/\s*\(.*\)$/, "");

export function signSpec(v: Pick<VenueData, "id" | "name" | "kind">, own: Record<string, Partial<VenueSignSpec>>): VenueSignSpec {
  return { ...(USUAL[v.kind] ?? USUAL.restaurant), name: nameOnSign(v.name), ...own[v.id] };
}
