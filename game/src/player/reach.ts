/**
 * How far E reaches for the fixed things in the world that are used from all round (metres), in one place: each E
 * action measures with these, and the interaction marks (src/marks) fade out exactly where the prompt takes over.
 * Things used from in front of them (lifts, counters, machines, map boards) have a zone instead
 * (src/world/spots.ts). Constants only, no imports.
 */

/** from a venue door */
export const DOOR_REACH = 4;
/** the mölkky court (the sign beside it reaches 2.2 m, inside this) */
export const COURT_REACH = 4.5;
/** a notice board read from all round; a map board is read from this far in front of it */
export const BOARD_REACH = 2.6;
/** a fire you can throw a log on */
export const FIRE_REACH = 3.2;
