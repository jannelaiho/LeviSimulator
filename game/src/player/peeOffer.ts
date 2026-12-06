/**
 * When the E prompt offers "Pee" (src/player/pee.ts). From PEE_SHOW it could be offered anywhere outdoors on foot, so
 * the early offer is made for OFFER_SHOW_S of being the E prompt on screen (a door, a person or a car holding E
 * pauses it; after OFFER_WAIT_S it gives up), then the action is off E for OFFER_REST_S, whatever else comes and
 * goes on the prompt line: E never pees unless "Pee" is what it says (the emote wheel still can). A real change of
 * situation (back on foot outdoors after a building, skis, a vehicle or a lift for at least AWAY_S) or a new fill
 * offers it again at once. From PEE_URGENT the urgent label takes over and always shows. Plain logic: unit-tested.
 */
import { bladderOf, canPee, PEE_SHOW, PEE_URGENT } from "../sim/pee";
import type { SimState } from "../sim/types";

/** seconds the offer is the E prompt on screen */
export const OFFER_SHOW_S = 5;
/** an offer stuck behind other E targets this long (s) is dropped and rests */
export const OFFER_WAIT_S = 30;
/** 3 min: at the sober rate the bladder gains about 14 of the 20 points between half full and urgent in that time,
 *  so walking about it is offered at most twice before it turns urgent; drinking fills faster than that */
export const OFFER_REST_S = 180;
/** shorter spells off foot (a tumble, a door bounced off) are no change of situation */
export const AWAY_S = 2;

const onFootOutdoors = (s: SimState): boolean => s.player.mode === "walk" && !s.interior;

/** The early (not urgent) "Pee": "Pee" while offered, null otherwise (resting or not available: E does something else). */
export function peeOfferLabel(s: SimState, shown: boolean): string | null {
  const b = bladderOf(s);
  return shown && b >= PEE_SHOW && b < PEE_URGENT && canPee(s) ? "Pee" : null;
}

/** The urgent "Pee": always shows. */
export const peeUrgentLabel = (s: SimState): string | null => (bladderOf(s) >= PEE_URGENT && canPee(s) ? "Pee" : null);

export class PeeOffer {
  /** seconds on the caller's clock: quiet until, off foot since (-1 = on foot), the last update, give up at */
  private quietUntil = -1;
  private awaySince = 0;
  private last = 0;
  private giveUp = 0;
  /** on-screen seconds of the current offer still to go */
  private left = 0;

  /** an offer is being made: the action is on E */
  shown = false;

  /**
   * Once per frame. `now` is a clock in seconds that stops while the game is paused; `focused` = the early "Pee" is
   * the E prompt on screen (another target holding E pauses the offer).
   */
  update(s: SimState, now: number, focused: boolean): void {
    const dt = Math.max(0, now - this.last);
    this.last = now;
    if (bladderOf(s) < PEE_SHOW) {
      // emptied: the next fill gets a fresh offer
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
