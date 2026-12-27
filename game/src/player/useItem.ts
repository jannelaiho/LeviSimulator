import type { SimState } from "../sim";
import { inHand, type Equipped } from "../sim/equipped";
import { PRIORITY, type ContextAction } from "./actions";

export const PUNCH_AFTER_EMPTY_S = 1;

export interface UsePorts {
  now(): number;
  drinkName(item: string): string;
  weaponName(id: string): string;
  canThrow(): boolean;
  throwStart(): boolean;
  throwEnd(): void;
  winding(): boolean;
  swing(kind: "punch" | "haymaker"): void;
  fire(): void;
  holster(): void;
  aimed(): boolean;
  fightOk(s: SimState): boolean;
  inFight(): boolean;
}

export interface UseItem {
  actions: ContextAction[];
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
    kind: (s) => {
      const k = hands(s);
      if (k?.kind === "smoke") return "drag";
      if (k?.kind !== "drink") return null;
      const u = drinkUse(s);
      return u === "glass" ? "put" : u === "drag" ? "drag" : null;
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

  const fistsHere = (s: SimState): boolean => p.inFight() && held(s).kind === "empty" && swingHere(s);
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
