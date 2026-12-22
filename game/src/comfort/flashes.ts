/** The guideline against light that can start a fit: https://www.w3.org/TR/WCAG22/#three-flashes-or-below-threshold */
export const MAX_FLASHES_A_SECOND = 3;
const GAP_S = 1.02 / MAX_FLASHES_A_SECOND;
const RISE = 0.1;

/** The pulse that lamps follow: the kick drum of the song, without the kicks that would make more flashes than the guideline allows. */
export class LampPulse {
  private t = 0;
  private lit = -GAP_S;
  private last = 0;
  private on = true;

  level(kick: number, dt: number): number {
    this.t += dt;
    if (kick > this.last + RISE) {
      this.on = this.t - this.lit >= GAP_S;
      if (this.on) this.lit = this.t;
    }
    this.last = kick;
    return this.on ? kick : 0;
  }
}

export const CALM_PULSE = 0.4;
/** Seconds a bar of the light show lasts when the player asks for calm. */
export const CALM_BAR_S = 16;
