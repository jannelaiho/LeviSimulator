import { TIME_SCALE } from "../sim/timeScale";

export const WORLD_EPOCH_MIN = 11 * 60;

export const worldMinutes = (serverMs: number) => (serverMs / 1000) * TIME_SCALE + WORLD_EPOCH_MIN;
