/**
 * A Hold E variant laid over an existing action while there is someone it applies to, leaving the action's tap and
 * its own hold alone everywhere else. Who the hold is for is fixed when the key goes down (ContextAction.pressed):
 * a hold that fires after they stepped away lands on them or on nobody, never on whoever is nearest by then.
 * No scene, DOM or NPC imports: unit-tested in Node (tests/holdvariant-unit.mjs).
 */
import type { ContextAction } from "../player/actions";
import type { Command, SimState } from "../sim";

export interface HoldVariant<T> {
  /** who the variant is for right now; null = the action's own hold */
  target(s: SimState): T | null;
  /** can the hold still land on `t`, the one it was offered for at the key press */
  stillThere(s: SimState, t: T): boolean;
  label(t: T): string;
  act(s: SimState, t: T, c: Command[]): void;
  /** `t` was out of reach by the time the hold fired */
  missed(s: SimState, t: T): void;
}

export function addHoldVariant<T>(a: ContextAction, v: HoldVariant<T>, getState: () => SimState): void {
  let hold0 = a.hold,
    holdLabel0 = a.holdLabel;
  const pressed0 = a.pressed;
  let offered: T | null = null;
  const hold = (s: SimState, c: Command[]) => {
    const t = offered;
    offered = null;
    if (t === null) {
      if (hold0) hold0.call(a, s, c);
      else a.run(s, c);
    } else if (v.stillThere(s, t)) v.act(s, t, c);
    else v.missed(s, t);
  };
  const holdLabel = (s: SimState) => {
    const t = v.target(s);
    return t !== null ? v.label(t) : holdLabel0 ? holdLabel0.call(a, s) : null;
  };
  a.pressed = (s) => {
    offered = v.target(s);
    pressed0?.call(a, s);
  };
  // getters: the variant exists only while it has someone; setters: a later (re-)decoration by the action's owner
  // replaces the original underneath, never throws
  Object.defineProperty(a, "hold", {
    configurable: true,
    get: () => (v.target(getState()) !== null ? hold : hold0),
    set: (f) => (hold0 = f),
  });
  Object.defineProperty(a, "holdLabel", {
    configurable: true,
    get: () => (v.target(getState()) !== null ? holdLabel : holdLabel0),
    set: (f) => (holdLabel0 = f),
  });
}
