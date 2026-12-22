import type { SimState } from "./types";

// biome-ignore lint/suspicious/noEmptyInterface: each feature declares its own deed with `declare module`, so no shared list is edited
export interface Deeds {}

export type Deed = keyof Deeds;

export type DeedState = SimState & { deeds?: Partial<Record<Deed, number>> };

export function deed(s: SimState, k: Deed): void {
  const deeds = ((s as DeedState).deeds ??= {});
  deeds[k] = (deeds[k] ?? 0) + 1;
}

export const deedCount = (s: SimState, k: Deed): number => (s as DeedState).deeds?.[k] ?? 0;
