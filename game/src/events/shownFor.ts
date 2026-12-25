import type { SimState } from "../sim/types";

export const RESULT_SHOWN_S = 8;
const KICKER_AREA_M = 250;

/** Whether the player is out by the kicker on their own feet or skis, where the contest's panel belongs. */
export const byKicker = (s: Pick<SimState, "interior" | "player">, kicker: { lip: readonly number[] }): boolean => {
  const { mode, x, z } = s.player;
  return !s.interior && (mode === "walk" || mode === "ski" || mode === "crashed") && Math.hypot(x - kicker.lip[0], z - kicker.lip[1]) < KICKER_AREA_M;
};

/** When a list of results is on the screen: for a while when it is new, and again each time the player comes back to its place. */
export class ShownFor {
  private key: string | number | null = null;
  private here = false;
  private since = 0;

  constructor(
    private readonly nearM: number,
    private readonly awayM: number,
  ) {}

  /** `key` names the result (null: there is none), `away` is how far its place is in metres; `now` in real seconds. */
  shows(now: number, key: string | number | null, away: number): boolean {
    const near = away < (this.here ? this.awayM : this.nearM);
    if (key !== this.key || (near && !this.here)) this.since = now;
    this.key = key;
    this.here = near;
    return key !== null && now - this.since < RESULT_SHOWN_S;
  }
}
