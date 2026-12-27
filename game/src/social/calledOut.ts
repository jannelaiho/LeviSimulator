import type { Body } from "../npc/common";
import type { JustNow, Trace } from "./justNow";
import { isPerson } from "./rules";

/** The player has landed, or is clear of the chair. */
const AFTER_S = 1;
/** Who comes by this soon was a few hundred metres up the open slope when it happened, in plain sight. */
const UNTIL_S = 25;
/** Skiers pass a fall some 40 m off: a call carries that far, across a piste. */
export const HEARD_M = 45;
const TRY_EVERY_S = 0.5;
/** A fall always gets a word. Every ride ends at a lift's top, so most of them pass without one. */
const RIDE_CHANCE = 0.4;

/** A fall or a lift ride is called out about once, by whoever is near soon after it. */
export class CalledOut {
  private answered = Number.NEGATIVE_INFINITY;
  private next = 0;
  private weighed = Number.NEGATIVE_INFINITY;

  /** The fall or the ride that somebody may call out about now. */
  open(just: JustNow, roll: () => number): Trace | null {
    const at = just.fell.t > just.offLift.t ? just.fell : just.offLift;
    const ago = just.t - at.t;
    if (at.t <= this.answered || ago < AFTER_S || ago > UNTIL_S || just.t < this.next) return null;
    if (at.t !== this.weighed) {
      this.weighed = at.t;
      if (at === just.offLift && roll() >= RIDE_CHANCE) {
        this.answered = at.t;
        return null;
      }
    }
    this.next = just.t + TRY_EVERY_S;
    return at;
  }

  close(at: Trace): void {
    this.answered = at.t;
  }
}

const speaks = (b: Body): boolean => !!b.role && isPerson(b.role) && !b.fight && !b.noTalk;

/** The nearest who could call out and stands farther than `past` metres from the point, within earshot. */
export function nextNearest(bodies: readonly Body[], x: number, z: number, past: number): Body | null {
  let best: Body | null = null;
  let bestD = HEARD_M;
  for (const b of bodies) {
    const d = Math.hypot(b.x - x, b.z - z);
    if (d > past && d < bestD && speaks(b)) {
      best = b;
      bestD = d;
    }
  }
  return best;
}
