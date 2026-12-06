/**
 * Stolen skis on the player: the worn pair (DriveState.skis, from a rack or taken from someone; it is always
 * someone else's) and one carried beside your own pair (SimState.skirob, written by src/crime/skirob.ts; optional,
 * old saves lack it). The poliisi take both back at a booking. Plain sim code: no three.js, no DOM.
 */
import type { StolenSkis } from "./driveTypes";
import type { SimState } from "./types";

type WithCarried = SimState & { skirob?: { carried: StolenSkis | null } };

/** the stolen pair carried beside your own skis, if any */
export const carriedOf = (s: SimState): StolenSkis | null => (s as WithCarried).skirob?.carried ?? null;

export function setCarried(s: SimState, m: StolenSkis | null): void {
  ((s as WithCarried).skirob ??= { carried: null }).carried = m;
}

/**
 * Booked by the poliisi: every stolen pair goes back to its owner (a rack's pair to its rack). Returns the sentence
 * for the booking's toast, or null when there was nothing to take.
 */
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
