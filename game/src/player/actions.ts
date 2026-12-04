/**
 * Context actions: the two "do the obvious thing" keys.
 *
 *   E  = interact with the world here (door, lift, vehicle, item on the ground, NPC, happening, quest…)
 *   Q  = your own stuff (drink / smoke in your hand, skis on / off; at the wheel: horn)
 *
 * Every feature that wants a key registers an action instead of binding a new key. Each frame the
 * highest-priority *available* action per key wins; the HUD prompt shows exactly that action's label,
 * and the key press runs exactly that action, so prompt and behaviour can never disagree.
 *
 * Usage (from any module, e.g. src/quests):
 *
 *   import { registerAction, PRIORITY } from "../player/actions";
 *   const off = registerAction({
 *     id: "quest:give-scarf",
 *     priority: PRIORITY.quest,                 // see the table below
 *     label: (s) => nearGranny(s) ? "Give Granny her scarf" : null,   // null = not available now
 *     run: (s, commands) => { commands.push(...) },
 *   });
 *   off();  // unregister
 *
 * Optional extras:
 *   key: "Q"                    secondary key instead of E
 *   where: "indoors" | "both"   default "outdoors" (walkable interiors are separate scenes)
 *   holdLabel / hold            a long-press variant (≥ HOLD_S); then the tap fires on key release
 *   release                     called when a hold ends (for "keep doing it while held")
 *   raw: true                   label() already contains its own key markup (<b>E</b> …)
 * A label of "" means "available but nothing to show" (the key still works, the HUD stays quiet).
 * run() may return false to fall through to the next action.
 */
import type { Command, SimState } from "../sim";

export type ActionKey = "E" | "Q";

export interface ContextAction {
  id: string;
  /** default "E" */
  key?: ActionKey;
  /** higher wins (see PRIORITY) */
  priority: number;
  /** default "outdoors" */
  where?: "outdoors" | "indoors" | "both";
  /** HTML label when available right now, "" = available but silent, null = not available. Cheap + side-effect free. */
  label(s: SimState): string | null;
  /** the tap. Return false to let the next available action handle the key instead. */
  run(s: SimState, commands: Command[]): boolean | void;
  /** long-press variant (fires once after HOLD_S) */
  hold?(s: SimState, commands: Command[]): void;
  /** label for the long press (null / "" = don't show it) */
  holdLabel?(s: SimState): string | null;
  /** the held key went up after hold() fired */
  release?(s: SimState, commands: Command[]): void;
  /** label() already includes key markup */
  raw?: boolean;
}

/** Built-in priorities (higher wins). Pick something in between for new actions. */
export const PRIORITY = {
  /** walkable interiors: counters, seats, people, the door out */
  interior: 1000,
  /** at the wheel / riding along: get out */
  seat: 950,
  /** something lying right at your feet (small reach, so it is what you mean) */
  pickUp: 900,
  /** vehicles, taxi, ski racks (steal / return skis), hop in with a player */
  vehicle: 800,
  /** happenings: bets, slalom, votes, dares, selfies */
  event: 750,
  /** quests / missions (suggested) */
  quest: 720,
  /** chatting with NPCs */
  talk: 650,
  /** venue doors */
  door: 600,
  /** chairlifts & gondolas */
  lift: 500,
  // Q
  /** horn / wipers while driving */
  drive: 900,
  /** drink / cigarette in your hand */
  hands: 500,
  /** skis on / off, butt-slide */
  skis: 300,
} as const;

/** Seconds a key must be held for the hold variant. */
export const HOLD_S = 0.4;

const actions: ContextAction[] = [];

export function registerAction(a: ContextAction): () => void {
  const i = actions.findIndex((q) => q.id === a.id);
  if (i >= 0) actions.splice(i, 1); // re-registering replaces (hot reload, re-init)
  actions.push(a);
  actions.sort((x, y) => y.priority - x.priority);
  return () => {
    const j = actions.indexOf(a);
    if (j >= 0) actions.splice(j, 1);
  };
}

function fits(a: ContextAction, key: ActionKey, s: SimState): boolean {
  if ((a.key ?? "E") !== key) return false;
  const w = a.where ?? "outdoors";
  return s.interior ? w !== "outdoors" : w !== "indoors";
}

/** All actions available for this key right now, best first (with their labels). */
export function available(key: ActionKey, s: SimState): { a: ContextAction; label: string }[] {
  const out: { a: ContextAction; label: string }[] = [];
  if (s.blackout) return out;
  for (const a of actions) {
    if (!fits(a, key, s)) continue;
    let l: string | null = null;
    try {
      l = a.label(s);
    } catch (e) {
      console.warn(`action ${a.id}:`, e);
    }
    if (l !== null) out.push({ a, label: l });
  }
  return out;
}

/** The action this key would trigger right now (null = nothing). */
export function current(key: ActionKey, s: SimState): ContextAction | null {
  return available(key, s)[0]?.a ?? null;
}

/** HUD text for one key ("" = nothing to show). */
export function promptFor(key: ActionKey, s: SimState): string {
  const top = available(key, s)[0];
  if (!top) return "";
  const { a, label } = top;
  const parts: string[] = [];
  if (label) parts.push(a.raw ? label : `<b>${key}</b>: ${label}`);
  const hl = a.hold && a.holdLabel ? a.holdLabel(s) : null;
  if (hl) parts.push(`<b>Hold ${key}</b>: ${hl}`);
  return parts.join(" · ");
}

/**
 * Key state machine for E / Q: press → (hold variant? wait for release or HOLD_S) → run / hold → release.
 * main.ts feeds it key down / up and calls tick() every frame.
 */
export class ActionKeys {
  private pending: { key: ActionKey; a: ContextAction; t0: number } | null = null;
  private held: { key: ActionKey; a: ContextAction } | null = null;

  constructor(private commands: Command[]) {}

  /** The action currently held past HOLD_S (e.g. brushing snow, wipers). */
  holding(key: ActionKey): ContextAction | null {
    return this.held && this.held.key === key ? this.held.a : null;
  }

  press(key: ActionKey, s: SimState, now = performance.now() / 1000): boolean {
    this.cancel(s);
    const list = available(key, s);
    if (!list.length) return false;
    const a = list[0].a;
    if (a.hold) {
      this.pending = { key, a, t0: now };
      return true;
    }
    return this.runFrom(list, s);
  }

  release(key: ActionKey, s: SimState): void {
    if (this.pending && this.pending.key === key) {
      const a = this.pending.a;
      this.pending = null;
      // still available? (you may have walked away while holding)
      const list = available(key, s);
      const i = list.findIndex((q) => q.a === a);
      if (i >= 0) this.runFrom(list.slice(i), s);
    } else if (this.held && this.held.key === key) {
      const a = this.held.a;
      this.held = null;
      a.release?.(s, this.commands);
    }
  }

  tick(s: SimState, now = performance.now() / 1000): void {
    const p = this.pending;
    if (p && now - p.t0 >= HOLD_S) {
      this.pending = null;
      this.held = { key: p.key, a: p.a };
      p.a.hold!(s, this.commands);
    }
  }

  /** Drop any half-pressed state (menus opening, mode changes). */
  cancel(s?: SimState): void {
    this.pending = null;
    if (this.held && s) this.held.a.release?.(s, this.commands);
    this.held = null;
  }

  private runFrom(list: { a: ContextAction }[], s: SimState): boolean {
    for (const { a } of list) if (a.run(s, this.commands) !== false) return true;
    return false;
  }
}
