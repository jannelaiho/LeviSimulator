/** A coat for a new animal from a random 0..1: white and nearly black ones are rare, as in a real herd. */
export const reindeerTintOf = (roll: number): number => [0.42, 0.62, 0.82, 0.93, 1].findIndex((k) => roll < k);
export const REINDEER_TINTS = 5;
