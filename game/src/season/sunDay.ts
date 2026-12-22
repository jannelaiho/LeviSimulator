import type { Sun } from "./solar";

/** Set by the season on the day of the first sunrise. Kept apart from it because the Worker reads the weather's schedule too. */
export const sunDay: { sun: Sun | null } = { sun: null };
