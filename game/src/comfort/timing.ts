import { prefs } from "../ui/prefs";

export const EASIER = 2;

/** How many times longer the moment for a well timed press is. */
export const ease = (): number => (prefs.relaxed ? EASIER : 1);
