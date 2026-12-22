import { MathUtils } from "three";

const JUMP_MPS = 80;
/** The picture tools skip drawing for seconds at a time; the way covered over such a gap says nothing about speed. The game's own longest step is 0.6 s, under the open map. */
const PAUSE_S = 0.7;

/** How far the picture is dragged into paint streaks, 0 to 1, after moving `metres` in `seconds`. A jump to a new place counts as none. */
export function streaks(metres: number, seconds: number): number {
  const speed = metres / seconds;
  return seconds < PAUSE_S && speed < JUMP_MPS ? MathUtils.smoothstep(speed, 9, 17) : 0;
}
