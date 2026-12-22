import type { SimState } from "./types";

export type Deed = "santa" | "drone" | "cake" | "skier" | "fuse" | "heli" | "race" | "delivery" | "lesson" | "parcels" | "tree" | "cannon" | "sunrise" | "dip";

export type DeedState = SimState & { deeds?: Partial<Record<Deed, number>> };

export function deed(s: SimState, k: Deed): void {
  const deeds = ((s as DeedState).deeds ??= {});
  deeds[k] = (deeds[k] ?? 0) + 1;
}

export const deedCount = (s: SimState, k: Deed): number => (s as DeedState).deeds?.[k] ?? 0;
