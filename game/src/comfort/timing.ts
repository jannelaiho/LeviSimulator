import { prefs } from "../ui/prefs";

/** How many times longer the moment for a well timed press is. */
export const ease = (): number => (prefs.relaxed ? 2 : 1);
