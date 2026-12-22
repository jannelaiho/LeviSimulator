import { BOX_MAX, FIRE_LOGS, LEFT_DAY_MAX, TOOK_DAY_MAX } from "./proto";

/** How many of `n` logs still fit, for a box holding `wood` and a player who left `left` today. */
export const fits = (n: number, wood: number, left: number): number => Math.max(0, Math.min(n, BOX_MAX - wood, LEFT_DAY_MAX - left));

export const mayBurn = (wood: number, took: number): boolean => wood >= FIRE_LOGS && took + FIRE_LOGS <= TOOK_DAY_MAX;
