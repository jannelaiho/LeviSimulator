/**
 * How far E reaches for the fixed things in the world that are used from all round (metres), in one place: each E
 * action measures with these, and the interaction marks (src/marks) fade out exactly where the prompt takes over.
 * Things used from in front of them (lifts, counters, machines, map boards) have a zone instead
 * (src/world/spots.ts). Constants only, no imports.
 */

export const DOOR_REACH = 4;
export const COURT_REACH = 4.5;
export const BOARD_REACH = 2.6;
export const FIRE_REACH = 3.2;
