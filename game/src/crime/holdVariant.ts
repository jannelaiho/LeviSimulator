/** Hold E variant over an existing action; its target is fixed at key down, so a late hold never lands on whoever is nearest by then. */
import type { ContextAction } from "../player/actions";
import type { Command, SimState } from "../sim";

export interface HoldVariant<T> {
  target(s: SimState): T | null;
  stillThere(s: SimState, t: T): boolean;
  label(t: T): string;
  act(s: SimState, t: T, c: Command[]): void;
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
