export const LIE_CHANCE = 0.35;
export const LIE_S: [number, number] = [40, 110];
/** Below this much of `rest` it stands well enough to walk or carry a rider. */
export const RISEN = 0.15;
const LIE_DOWN_S = 2.6;
const GET_UP_S = 1.6;
const LEAP_UP_S = 0.5;

export interface Resting {
  /** What it means to do; `rest` follows. */
  lying: boolean;
  /** 0 on its feet, 1 lying down. */
  rest: number;
}

export function followRest(d: Resting, dt: number, settled: boolean, flees: boolean): void {
  if (!d.lying) d.rest = Math.max(0, d.rest - dt / (flees ? LEAP_UP_S : GET_UP_S));
  else if (settled) d.rest = Math.min(1, d.rest + dt / LIE_DOWN_S);
}
