import { MathUtils } from "three";

const JUMP_MPS = 80;
/** Seconds without a drawn picture, as behind the full-screen map, after which the way covered says nothing about speed. */
const PAUSE_S = 0.5;

/** How far the picture is dragged into paint streaks, 0 to 1, after moving `metres` in `seconds`. A jump to a new place counts as none. */
export function streaks(metres: number, seconds: number): number {
  const speed = metres / seconds;
  return seconds < PAUSE_S && speed < JUMP_MPS ? MathUtils.smoothstep(speed, 9, 17) : 0;
}
