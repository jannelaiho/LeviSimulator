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
import { TOUCH } from "../ui/device"; // (touch2) minor E actions give way on touch screens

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
  /**
   * (interact) what kind of thing the E prompt points at: "static" (door, counter, minigame, lift…) or "mobile"
   * (a walking NPC). A mobile target only takes the prompt from a static one while you look right at it (aim()).
   */
  focus?: "static" | "mobile";
  /** (interact) 0..1: how directly the player / camera looks at this action's target (1 = dead centre). */
  aim?(s: SimState): number;
  /**
   * (touch2) a small pick-up (snowball, a shovel or chair lying about): on touch screens it only takes E when no other
   * E action is available (a touch player cannot aim the prompt past it at the door / car / lift). Desktop ignores it.
   */
  minor?: boolean;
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
  // (touch2) touch: a minor pick-up never hides a real target (doors, vehicles, lifts, people)
  if (TOUCH && key === "E" && out.some((e) => e.a.minor) && out.some((e) => !e.a.minor && e.label)) return out.filter((e) => !e.a.minor);
  return out;
}

/** (touch2) a registered action by id (the touch HANDS fan offers some E / Q actions as slots). */
export function actionById(id: string): ContextAction | null {
  return actions.find((a) => a.id === id) ?? null;
}

// ---------------------------------------------------------------------------------------------------------------
// (interact) Stable E target. Without this the top action could change every frame (an NPC walking past a door,
// radius edges), so the prompt flickered and E sometimes did something other than what you just read.
//   - the shown ("committed") action stays while it is still available; a different one must rank above it for
//     SWITCH_S in a row before the prompt switches (a press in between runs what the prompt shows)
//   - a vanished action keeps its prompt for GRACE_S (one-frame drop-outs at radius edges don't flicker)
//   - focus "mobile" (walking NPCs) ranks below every available "static" target unless aim() >= AIM_STEAL
// Within one action (which NPC, which counter) the action itself keeps its pick sticky (npc/index.ts talkTarget,
// interiors/index.ts target()). Q (your own stuff, no targets) is unchanged: always the top action.

/** a different action must rank first this long before the E prompt switches to it */
export const SWITCH_S = 0.25;
/** a vanished E action keeps its prompt this long */
const GRACE_S = 0.15;
/** a new E prompt (nothing was showing) must be there this long before it appears */
const APPEAR_S = 0.1;
/** a walking NPC takes the prompt from a static target only when looked at about this directly (within ≈ 20°) */
export const AIM_STEAL = 0.94;

let viewYaw: number | null = null;
/** main.ts: the camera yaw each frame (outdoors the player can look at things without turning the body). */
export function setViewYaw(yaw: number | null): void {
  viewYaw = yaw;
}
/** 0..1: how centred (tx, tz) is for someone at (x, z) facing `yaw` or looking along the camera (best of both). */
export function aimAt(x: number, z: number, yaw: number, tx: number, tz: number): number {
  const dx = tx - x, dz = tz - z;
  const d = Math.hypot(dx, dz);
  if (d < 0.35) return 1;
  const c = (y: number) => (-Math.sin(y) * dx - Math.cos(y) * dz) / d;
  return Math.max(0, c(yaw), viewYaw === null ? -1 : c(viewYaw));
}

type Avail = { a: ContextAction; label: string };
let committed: { a: ContextAction; label: string; seen: number; room: string } | null = null;
let challenger: { a: ContextAction; since: number } | null = null;
/** last E pick (for press): the entry the prompt shows, and whether it vanished (grace) */
let lastPick: { e: Avail; stale: boolean; hidden?: boolean } | null = null;

/** available() with walking NPCs demoted below static targets unless looked at directly. */
function ranked(list: Avail[], s: SimState): Avail[] {
  let lastStatic = -1;
  list.forEach((e, i) => e.a.focus === "static" && (lastStatic = i));
  if (lastStatic < 0) return list;
  const keep: Avail[] = [], demoted: Avail[] = [];
  list.forEach((e, i) => {
    let aim = 1;
    if (e.a.focus === "mobile" && i < lastStatic) {
      try {
        aim = e.a.aim ? e.a.aim(s) : 0;
      } catch {
        aim = 0;
      }
    }
    (aim < AIM_STEAL ? demoted : keep).push(e);
    if (i === lastStatic) keep.push(...demoted.splice(0));
  });
  return keep.concat(demoted);
}

const shows = (e: Avail, s: SimState): boolean => !!e.label || !!(e.a.hold && e.a.holdLabel && e.a.holdLabel(s));

/** The E entry to show / run right now, with hysteresis (see above). */
function pickE(s: SimState, now: number): { e: Avail; stale: boolean; hidden?: boolean } | null {
  const list = ranked(available("E", s), s);
  const top = list[0];
  const room = s.interior?.id ?? "";
  const cur = committed;
  if (cur && cur.room === room) {
    const mine = list.find((q) => q.a === cur.a);
    if (mine) {
      cur.seen = now;
      cur.label = mine.label;
      if (top.a === cur.a) {
        challenger = null;
        return { e: mine, stale: false };
      }
      if (shows(mine, s)) {
        if (!challenger || challenger.a !== top.a) challenger = { a: top.a, since: now };
        if (now - challenger.since < SWITCH_S) return { e: mine, stale: false };
      }
    } else if (now - cur.seen < GRACE_S && cur.label) {
      return { e: { a: cur.a, label: cur.label }, stale: true };
    }
  }
  challenger = null;
  // nothing was showing: a new prompt must be there APPEAR_S first (one-frame blips at radius edges stay hidden;
  // a press meanwhile still runs it, see press())
  const wasShowing = !!cur && cur.room === room && list.some((q) => q.a === cur.a && shows(q, s));
  if (top && !wasShowing && (!cur || cur.room === room) && shows(top, s)) {
    if (!appear || appear.a !== top.a) appear = { a: top.a, since: now };
    if (now - appear.since < APPEAR_S) {
      committed = null;
      return { e: top, stale: false, hidden: true };
    }
  }
  appear = null;
  committed = top ? { a: top.a, label: top.label, seen: now, room } : null;
  return top ? { e: top, stale: false } : null;
}
let appear: { a: ContextAction; since: number } | null = null;
/** (interact) the E action the HUD / touch button last displayed (the HUD refreshes every 0.1 s) */
let shownE: { a: ContextAction; t: number } | null = null;

function pick(key: ActionKey, s: SimState, now = performance.now() / 1000): Avail | null {
  if (key === "Q") return available(key, s)[0] ?? null;
  lastPick = pickE(s, now);
  return lastPick ? lastPick.e : null;
}

/** (interact) debug / tests: the action id + label the E prompt currently shows. */
export function focusE(): { id: string; label: string; stale: boolean } | null {
  return lastPick && !lastPick.hidden ? { id: lastPick.e.a.id, label: lastPick.e.label, stale: lastPick.stale } : null;
}

/** The action this key would trigger right now (null = nothing). */
export function current(key: ActionKey, s: SimState): ContextAction | null {
  return pick(key, s)?.a ?? null;
}

/** HUD text for one key ("" = nothing to show). */
export function promptFor(key: ActionKey, s: SimState): string {
  const top = pick(key, s); // (interact) the stable pick, not just available()[0]
  if (!top || (key === "E" && lastPick?.hidden)) {
    if (key === "E") shownE = null;
    return "";
  }
  if (key === "E") shownE = { a: top.a, t: performance.now() / 1000 }; // (interact) what the HUD / touch button shows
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
    let list = available(key, s);
    if (key === "E") {
      // (interact) act on exactly what the E prompt shows (the stable pick), its fall-throughs after it
      const picked = pick("E", s, now);
      const disp = shownE && now - shownE.t < 0.3 ? list.find((q) => q.a === shownE!.a) : undefined; // on screen and still here
      const shown = disp ?? picked;
      if (!shown) return false;
      if (!disp && lastPick?.stale) list = ranked(list, s); // it just vanished: run the best thing that's really here
      else list = [shown, ...list.filter((q) => q.a !== shown.a)];
    }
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
    pick("E", s, now); // (interact) advance the E hysteresis every frame (the HUD only samples it every 0.1 s)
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
