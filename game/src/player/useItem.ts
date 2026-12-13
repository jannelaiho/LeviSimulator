/**
 * Q uses whatever you hold: sip or drag, swing, fire or throw, and fists when your hands are empty. Hold Q charges
 * a throw of the item, or a haymaker with empty hands. These are ordinary Q actions, so the prompt, the key and the
 * touch button keep agreeing; useItem.feature.ts registers them.
 *
 * How each item takes Q:
 *   gun        fires on the press, hold puts it away
 *   snowball   the wind-up starts on the press: a tap lobs it, holding adds power
 *   drink      tap sips (or puts an empty glass down), hold throws it
 *   weapon     tap swings it, hold throws it
 *   smoke      tap takes a drag, hold stubs it out
 *   empty      tap punches, hold throws a haymaker
 * A ride with its own Q verb (horn, pat) ranks above all of these; one without lets the hands have Q, so you can sip
 * on the lift.
 *
 * Empty-slot rule: the last sip, the last drag or a throw empties the hands while the player is still pressing Q
 * for the item. A punch therefore needs a fresh press at least PUNCH_AFTER_EMPTY_S after the hands emptied.
 */
import type { SimState } from "../sim";
import { inHand, type Equipped } from "../sim/equipped";
import { PRIORITY, type ContextAction } from "./actions";

/** seconds after the hands empty before Q punches */
export const PUNCH_AFTER_EMPTY_S = 1;

export interface UsePorts {
  now(): number;
  drinkName(item: string): string;
  /** the weapon or gun's name in lower case */
  weaponName(id: string): string;
  /** a throw can start here (on foot or skis, not knocked down) */
  canThrow(): boolean;
  /** start winding up a throw of the held item; false when nothing can be thrown now */
  throwStart(): boolean;
  /** let go of a wind-up (no-op when none is going) */
  throwEnd(): void;
  /** a throw is winding up now */
  winding(): boolean;
  swing(kind: "punch" | "haymaker"): void;
  fire(): void;
  /** put the drawn gun away */
  holster(): void;
  /** the gun is raised to aim: Q is then held to steady the shot, never to put it away */
  aimed(): boolean;
  /** fists are allowed here: outdoors, or a room where a fight is allowed */
  fightOk(s: SimState): boolean;
}

export interface UseItem {
  actions: ContextAction[];
  /** call once a frame: notes when the hands went empty, for the empty-slot rule */
  observe(s: SimState): void;
}

export function useItemActions(p: UsePorts): UseItem {
  const eq: Equipped = { kind: "empty", id: null };
  let wasEmpty = true;
  let emptiedAt = -Infinity;
  let nextDrag = false;
  let pressedAt = -Infinity;

  const held = (s: SimState): Equipped => inHand(s, null, eq);
  const hands = (s: SimState): Equipped | null => {
    const m = s.player.mode;
    return m === "drive" || m === "crashed" ? null : held(s);
  };
  const drinkUse = (s: SimState): "sip" | "drag" | "glass" => {
    const c = s.carry!;
    if (!c.hand || c.hand.sips <= 0) return "glass";
    return c.smoke && nextDrag ? "drag" : "sip";
  };
  /** a swing lands only on foot, on skis or in a room where a fight is allowed (never on the lift) */
  const swingHere = (s: SimState): boolean => {
    const m = s.player.mode;
    return (m === "walk" || m === "ski" || m === "inside") && p.fightOk(s);
  };
  const punchReady = (): boolean => pressedAt - emptiedAt >= PUNCH_AFTER_EMPTY_S;

  const item: ContextAction = {
    id: "use:item",
    key: "Q",
    priority: PRIORITY.hands,
    where: "both",
    label: (s) => {
      const k = hands(s);
      if (!k) return null;
      const c = s.carry;
      switch (k.kind) {
        case "snowball":
          return "Throw the snowball";
        case "weapon":
          return swingHere(s) ? `Swing the ${p.weaponName(k.id!)}` : null;
        case "drink": {
          const u = drinkUse(s);
          if (u === "glass") return "Put the empty glass down";
          if (u === "drag") return `Drag (${c!.smoke!.drags} left)`;
          return `Sip your ${p.drinkName(c!.hand!.item)} (${c!.hand!.sips}/${c!.hand!.total})`;
        }
        case "smoke":
          return `Drag (${c!.smoke!.drags} left)`;
        default:
          return null;
      }
    },
    holdLabel: (s) => {
      const k = hands(s);
      if (!k) return null;
      if (k.kind === "smoke") return s.player.mode === "lift" ? null : "stub it out";
      if (k.kind === "snowball") return "";
      if ((k.kind === "drink" || k.kind === "weapon") && p.canThrow()) return k.kind === "drink" ? "throw it" : `throw the ${p.weaponName(k.id!)}`;
      return null;
    },
    pressed: (s) => {
      if (hands(s)?.kind === "snowball") p.throwStart();
    },
    run: (s, c) => {
      const k = hands(s);
      if (!k) return false;
      switch (k.kind) {
        case "snowball":
          return void p.throwEnd();
        case "weapon":
          return void p.swing("punch");
        case "smoke":
          return void c.push({ type: "carry", cmd: { a: "use", smoke: true } });
        case "drink": {
          const u = drinkUse(s);
          if (u === "glass") return void c.push({ type: "carry", cmd: { a: "drop", put: true } });
          c.push({ type: "carry", cmd: { a: "use", smoke: u === "drag" } });
          if (s.carry?.smoke) nextDrag = u === "sip";
          return;
        }
        default:
          return false;
      }
    },
    hold: (s, c) => {
      const k = hands(s);
      if (k?.kind === "drink" || k?.kind === "weapon") p.throwStart();
      else if (k?.kind === "smoke" && s.player.mode !== "lift") c.push({ type: "carry", cmd: { a: "drop", put: true } });
    },
    release: () => p.throwEnd(),
    latches: () => p.winding(),
  };

  const gun: ContextAction = {
    id: "use:gun",
    key: "Q",
    priority: PRIORITY.hands + 1,
    where: "both",
    label: (s) => {
      const k = hands(s);
      return k?.kind === "gun" ? `Fire the ${p.weaponName(k.id!)}` : null;
    },
    run: (s) => {
      if (hands(s)?.kind !== "gun") return false;
      p.fire();
    },
    holdLabel: (s) => (hands(s)?.kind === "gun" && !p.aimed() ? "put it away" : null),
    hold: (s) => {
      if (hands(s)?.kind === "gun" && !p.aimed()) p.holster();
    },
  };

  const fistsHere = (s: SimState): boolean => held(s).kind === "empty" && swingHere(s);
  const fists: ContextAction = {
    id: "use:fists",
    key: "Q",
    // below every labelled Q action that is not about the hands (put the sled down, a ride's verb)
    priority: 100,
    where: "both",
    label: (s) => (fistsHere(s) ? "" : null),
    holdLabel: () => "",
    pressed: () => {
      pressedAt = p.now();
    },
    run: (s) => {
      if (!fistsHere(s)) return false;
      if (punchReady()) p.swing("punch");
    },
    hold: (s) => {
      if (fistsHere(s) && punchReady()) p.swing("haymaker");
    },
  };

  return {
    actions: [gun, item, fists],
    observe: (s) => {
      const empty = held(s).kind === "empty";
      if (empty && !wasEmpty) emptiedAt = p.now();
      wasEmpty = empty;
    },
  };
}
