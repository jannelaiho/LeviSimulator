import { bladderOf, canPee, PEE_SHOW, PEE_URGENT } from "../sim/pee";
import type { SimState } from "../sim/types";

export const OFFER_SHOW_S = 5;
export const OFFER_WAIT_S = 30;
export const OFFER_REST_S = 600;
export const AWAY_S = 2;

const onFootOutdoors = (s: SimState): boolean => s.player.mode === "walk" && !s.interior;

export function peeOfferLabel(s: SimState, shown: boolean): string | null {
  const b = bladderOf(s);
  return shown && b >= PEE_SHOW && b < PEE_URGENT && canPee(s) ? "Pee" : null;
}

export const peeUrgentLabel = (s: SimState): string | null => (bladderOf(s) >= PEE_URGENT && canPee(s) ? "Pee" : null);

export class PeeOffer {
  private quietUntil = -1;
  private awaySince = 0;
  private last = 0;
  private giveUp = 0;
  private left = 0;

  shown = false;

  update(s: SimState, now: number, focused: boolean): void {
    const dt = Math.max(0, now - this.last);
    this.last = now;
    if (bladderOf(s) < PEE_SHOW) {
      this.shown = false;
      this.quietUntil = -1;
      return;
    }
    if (!onFootOutdoors(s)) {
      if (this.awaySince < 0) this.awaySince = now;
      return;
    }
    if (this.awaySince >= 0 && now - this.awaySince >= AWAY_S) (this.quietUntil = -1), (this.shown = false);
    this.awaySince = -1;
    if (this.shown) {
      if (focused) this.left -= dt;
      if (this.left <= 0 || now >= this.giveUp) (this.shown = false), (this.quietUntil = now + OFFER_REST_S);
    } else if (now >= this.quietUntil && bladderOf(s) < PEE_URGENT) {
      this.shown = true;
      this.left = OFFER_SHOW_S;
      this.giveUp = now + OFFER_WAIT_S;
    }
  }
}
