import type { StolenSkis } from "./driveTypes";
import type { SimState } from "./types";

type WithCarried = SimState & { skirob?: { carried: StolenSkis | null } };

export const carriedOf = (s: SimState): StolenSkis | null => (s as WithCarried).skirob?.carried ?? null;

export function setCarried(s: SimState, m: StolenSkis | null): void {
  ((s as WithCarried).skirob ??= { carried: null }).carried = m;
}

export function confiscateStolenSkis(s: SimState): string | null {
  const carried = carriedOf(s);
  const d = s.drive;
  const worn = d?.skis ?? null;
  const one = worn ?? carried;
  if (!one) return null;
  if (carried) setCarried(s, null);
  if (d && worn) {
    d.taken = d.taken.filter((q) => q !== worn.itemId);
    d.skis = null;
    d.chaser = null;
    s.stats.hasSkis = false;
    if (s.player.mode === "ski") s.player.mode = "walk";
  }
  const what = carried && worn ? `the ${worn.label} and the ${carried.label}` : `the ${one.label}`;
  return `They take ${what} too. "These go back to their owner. Rental skis are not a finders-keepers thing."`;
}
