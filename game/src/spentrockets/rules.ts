import { hash01 } from "../npc/rng";
import { SHOW_S } from "../season/newYear";
import { TIME_SCALE } from "../sim/timeScale";
import { PIECES } from "./limits.ts";

export type Kind = "stick" | "cake" | "tube";

export interface Piece {
  kind: Kind;
  x: number;
  z: number;
  yaw: number;
  /** 0 lies flat, 1 leans as far as its kind does */
  lean: number;
  wrap: number;
}

const DAY_MIN = 1440;
const LAST_ONE_DOWN_MIN = 5;
const LIES_FROM_MIN = SHOW_S * TIME_SCALE + LAST_ONE_DOWN_MIN;
const SWEPT_AT_MIN = 12 * 60;
const NEAREST_M = 5;
const SPREAD_M = 17;
const TRIES = 8;
const SALT = 0x5ec7;
const KINDS: readonly Kind[] = ["stick", "cake", "stick", "tube", "stick", "cake", "stick", "tube", "stick", "cake", "stick", "tube"];
export const WRAPS = 5;

export function liesNow(time: number, showNights: boolean): boolean {
  const minute = ((time % DAY_MIN) + DAY_MIN) % DAY_MIN;
  return showNights && minute >= LIES_FROM_MIN && minute < SWEPT_AT_MIN;
}

/** The same for everybody in a room. A piece that finds no free ground is left out. */
export function scatter(day: number, cx: number, cz: number, free: (x: number, z: number) => boolean): (Piece | null)[] {
  return Array.from({ length: PIECES }, (_, i): Piece | null => {
    for (let n = 0; n < TRIES; n++) {
      const h = (salt: number) => hash01(day * PIECES + i, n * 8 + salt, SALT);
      const ang = h(1) * Math.PI * 2;
      const r = NEAREST_M + SPREAD_M * Math.sqrt(h(2));
      const x = cx + Math.cos(ang) * r,
        z = cz + Math.sin(ang) * r;
      if (free(x, z)) return { kind: KINDS[i % KINDS.length], x, z, yaw: h(3) * Math.PI * 2, lean: h(4), wrap: Math.floor(h(5) * WRAPS) };
    }
    return null;
  });
}

export const NAMES: Record<Kind, string> = {
  stick: "Pick up the spent rocket",
  cake: "Pick up the burnt-out firework box",
  tube: "Pick up the spent firework tube",
};

export const THANKS = [
  "Kiitos!",
  "Thanks. My dog chews those.",
  "Kiitos. One of those landed on my balcony.",
  "Good. The plough driver hates the sticks.",
  "Thank you. Ours went sideways too.",
] as const;

export const LAST_ONE = "The square is clean. A window opens: “Kiitos!”";

export const leftText = (left: number): string => (left === 1 ? "One more lies on the square." : `${left} more lie on the square.`);

export const bits = (mask: number): number => {
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n;
};
