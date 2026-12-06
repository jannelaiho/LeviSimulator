/**
 * How far E reaches for the fixed things in the world (metres), in one place: each E action measures with these,
 * and the interaction marks (src/marks) fade out exactly where the prompt takes over. Constants only, no imports.
 */

/** from a venue door */
export const DOOR_REACH = 4;
/** from a lift's bottom station (ride it, or open the ticket booth without a pass) */
export const LIFT_REACH = 15;
/** a SkiBuddy hut: from its counter, HUT_COUNTER_FRONT in front of the centre (or from the hut's edge) */
export const HUT_R = 5.2;
export const HUT_COUNTER_FRONT = 1.8;
/** the tours kiosk: from DESK_FRONT in front of its hatch */
export const DESK_FRONT = 1.6;
export const DESK_REACH = 2.6;
/** the fireworks stand, looking at it (right at it without looking: 1.6 m) */
export const STAND_REACH = 3.2;
/** the mölkky court (the sign beside it reaches 2.2 m, inside this) */
export const COURT_REACH = 4.5;
/** Pilkki-Pekka's ice-fishing hut */
export const ICE_HUT_REACH = 3.6;
/** an ATM or a vending machine: from MACHINE_FRONT in front of it */
export const MACHINE_REACH = 1.5;
export const MACHINE_FRONT = 0.85;
/** a board or a trail map */
export const BOARD_REACH = 2.6;
/** a fire you can throw a log on */
export const FIRE_REACH = 3.2;
