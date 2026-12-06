/**
 * When the E prompt offers "Pee" (src/player/pee.ts). From PEE_SHOW it is on offer anywhere outdoors on foot, so
 * the early offer says itself for OFFER_SHOW_S and then stays quiet for OFFER_REST_S, whatever else comes and goes
 * on the prompt line (doors, people, the snowball scoop); E keeps working while it is quiet. A real change of
 * situation (back on foot outdoors after a building, skis, a vehicle or a lift for at least AWAY_S) offers it again
 * at once. From PEE_URGENT the urgent label takes over and always shows. Plain logic, no three.js: unit-tested.
 */
import { bladderOf, canPee, PEE_SHOW, PEE_URGENT } from "../sim/pee";
import type { SimState } from "../sim/types";

export const OFFER_SHOW_S = 5;
/** 3 min: at the sober rate the bladder gains about 14 of the 20 points between half full and urgent in that time,
 *  so walking about it is offered at most twice before it turns urgent; drinking fills faster than that */
export const OFFER_REST_S = 180;
/** shorter spells off foot (a tumble, a door bounced off) are no change of situation */
export const AWAY_S = 2;

const onFootOutdoors = (s: SimState): boolean => s.player.mode === "walk" && !s.interior;

/** The early (not urgent) "Pee": "Pee" while offered, "" while quiet (E still works), null when not available. */
export function peeOfferLabel(s: SimState, shown: boolean): string | null {
  const b = bladderOf(s);
  if (b < PEE_SHOW || b >= PEE_URGENT || !canPee(s)) return null;
  return shown ? "Pee" : "";
}

/** The urgent "Pee": always shows. */
export const peeUrgentLabel = (s: SimState): string | null => (bladderOf(s) >= PEE_URGENT && canPee(s) ? "Pee" : null);

export class PeeOffer {
  /** offered until, quiet until, off foot since (-1 = on foot); seconds on the caller's clock */
  private until = -1;
  private quietUntil = -1;
  private awaySince = 0;

  /** whether the early "Pee" shows on the prompt line right now */
  shown = false;

  /** Once per frame. `now` is a clock in seconds that stops while the game is paused. */
  update(s: SimState, now: number): void {
    if (!onFootOutdoors(s)) {
      if (this.awaySince < 0) this.awaySince = now;
      this.shown = false;
      return;
    }
    if (this.awaySince >= 0 && now - this.awaySince >= AWAY_S) this.quietUntil = -1;
    this.awaySince = -1;
    if (now >= this.quietUntil && peeOfferLabel(s, true) !== null) {
      this.until = now + OFFER_SHOW_S;
      this.quietUntil = this.until + OFFER_REST_S;
    }
    this.shown = now < this.until;
  }
}
