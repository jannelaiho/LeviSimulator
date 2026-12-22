import { MathUtils } from "three";

/** How far the picture is dragged into paint streaks, 0 to 1, at a speed in m/s. A jump to a new place counts as none. */
export function streaks(speed: number): number {
  return speed < 80 ? MathUtils.smoothstep(speed, 9, 17) : 0;
}
