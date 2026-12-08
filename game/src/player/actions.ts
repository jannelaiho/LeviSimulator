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
import { ladderClimbing } from "../sim/climb";
import { TOUCH } from "../ui/device"; // (touch3)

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
  /** the key went down on this action, before it is known whether it becomes a tap or a hold: remember what was offered */
  pressed?(s: SimState): void;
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
   * (touch2) a small pick-up (snowball, a shovel or chair lying about): it only takes E when no other E action is
   * available (a player cannot aim the prompt past it at the door / car / lift). (fix3) Desktop too; a pick-up that
   * would have ranked first then becomes the hold variant of the real target (Hold E), unless that has its own.
   */
  minor?: boolean;
  /**
   * A minor action about nothing in front of the player (lie down under the northern lights). Beside a real target it
   * gets Hold E only after everything about that place: the target's own hold, a pick-up and the competing target
   * next to it. When it takes E itself, Hold E stays with the hold of the action it outranked (pack a big snowball,
   * roll a snowman), so neither is lost while it lasts.
   */
  ambient?: boolean;
  /**
   * An action on the open snow itself (scoop or roll a snowball), not about a target: it never hides a thing lying at
   * the player's feet that ranks above it, which takes E instead.
   */
  ground?: boolean;
  /** (touch3) where the target stands (world / room coords, y = ground or floor if known): touch world tags (src/ui/touch.ts) */
  at?(s: SimState): { x: number; y?: number; z: number; r?: number } | null;
  // (prompt2) r: the target's own radius (a car's half-width…): the competing-targets rule measures to its edge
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
  if (ladderClimbing(s)) return false;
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
  // (touch3) a silent action that only has a hold variant (dig out / brush a snowy car) never outranks a labelled
  // real target (a venue door beside the car): the door is what the plate shows and what a tap does (touch only:
  // desktop keeps Hold E to dig there)
  if (TOUCH && key === "E" && out.length > 1 && out[0].label === "" && out.some((e) => e.label && !e.a.minor)) {
    const silent = out.filter((e) => e.label === "" && !!e.a.hold);
    if (silent.length) {
      const rest = out.filter((e) => !silent.includes(e));
      out.length = 0;
      out.push(...rest, ...silent);
    }
  }
  // (touch2) touch: a minor pick-up never hides a real target (doors, vehicles, lifts, people)
  // (fix3) desktop too (E at the hotel door offered the snow shovel lying there); a minor that outranked the best
  // real target is kept aside as the Hold E variant (see holdAlt)
  if (key === "E") {
    minorAlt = null;
    ambientAlt = null;
    heldUnder = null;
    heldOver = null;
  }
  if (key === "E" && out.some((e) => e.a.minor) && out.some((e) => !e.a.minor && e.label)) {
    const real = out.filter((e) => !e.a.minor);
    const alt = out.find((e) => e.a.minor && !e.a.ambient && e.label && !e.a.raw);
    ambientAlt = out.find((e) => e.a.ambient && e.label && !e.a.raw) ?? null;
    // only the snow underfoot competes: the thing lying on it is what E is about
    if (alt && real.every((e) => e.a.ground || !e.label) && alt.a.priority > real[0].a.priority) {
      real.unshift(alt);
      // rolling a snowman or packing a big one stays reachable beside it
      heldUnder = firstHold(real, 1, s);
      heldOver = alt.a;
      return real;
    }
    if (alt && alt.a.priority > real[0].a.priority) minorAlt = alt;
    return real;
  }
  if (key === "E" && out.length > 1 && out[0].a.ambient && !out[0].a.hold) {
    heldUnder = firstHold(out, 1, s);
  }
  return out;
}
/** the first action from `from` on that has a hold variant on offer now */
function firstHold(list: { a: ContextAction }[], from: number, s: SimState): ContextAction | null {
  for (let i = from; i < list.length; i++) {
    const b = list[i].a;
    if (b.hold && b.holdLabel && b.holdLabel(s)) return b;
  }
  return null;
}
/** (fix3) the pick-up the last available("E") set aside (it ranked above the real target). */
let minorAlt: { a: ContextAction; label: string } | null = null;
/** the ambient action the last available("E") set aside: Hold E only when nothing more specific wants it */
let ambientAlt: { a: ContextAction; label: string } | null = null;
/** an ambient action or a thing lying on the snow took E: the first hold below it keeps Hold E */
let heldUnder: ContextAction | null = null;
/** the thing lying on the snow that heldUnder is the Hold E of */
let heldOver: ContextAction | null = null;
/** what holdAlt returns for heldUnder (reused: the prompt asks every frame) */
const NO_ACTION: ContextAction = { id: "", priority: 0, label: () => null, run: () => false };
const underAlt: { a: ContextAction; label: string; hold?: boolean } = { a: NO_ACTION, label: "", hold: true };
/**
 * (fix3) Hold E on `a`: its own hold variant first, then the set-aside pick-up, the competing target next to it and
 * last the set-aside ambient action. `hold`: run the alternative's hold (and its release), not its tap.
 */
function holdAlt(a: ContextAction, s: SimState): { a: ContextAction; label: string; hold?: boolean } | null {
  if (a.hold && a.holdLabel && a.holdLabel(s)) return null;
  if (heldUnder && heldUnder !== a && (a.ambient || a === heldOver)) {
    const l = heldUnder.holdLabel ? heldUnder.holdLabel(s) : null;
    if (l) {
      underAlt.a = heldUnder;
      underAlt.label = l;
      return underAlt;
    }
  }
  if (minorAlt && minorAlt.a !== a) return minorAlt;
  if (rival && rival.for === a) return rival.alt; // (prompt2) the competing target next to it
  return ambientAlt && ambientAlt.a !== a ? ambientAlt : null;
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
/** The camera yaw main.ts last set (null = none): spots ask whether the player looks at them. */
export const currentViewYaw = (): number | null => viewYaw;
/** 0..1: how centred (tx, tz) is for someone at (x, z) facing `yaw` or looking along the camera (best of both). */
export function aimAt(x: number, z: number, yaw: number, tx: number, tz: number): number {
  const dx = tx - x,
    dz = tz - z;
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
  if (lastStatic < 0) return arbitrate(list, s); // (prompt2)
  const keep: Avail[] = [],
    demoted: Avail[] = [];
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
  return arbitrate(keep, s).concat(demoted); // (prompt2) walking NPCs not looked at stay out of the contest
}

// ---------------------------------------------------------------------------------------------------------------
// (prompt2) Competing targets. Fixed priorities let one target hide another (an NPC loitering in a doorway took
// "Enter", a parked car took the sauna door, a happening took the bench). Among the labelled E actions that know
// where their target stands (at()), the one the player is closest to AND facing wins E; a venue door you face from
// close by basically always wins. The runner-up becomes Hold E when the winner has no hold of its own (else turn
// toward it). Actions without at() keep their priority slot.

/** a door you face (aim ≥ this) from closer than DOOR_NEAR m counts DOOR_BONUS × as near */
const DOOR_AIM = 0.6,
  DOOR_NEAR = 3,
  DOOR_BONUS = 0.2,
  DOOR_TOUCH = 1.3; // (freeze) was 0.35: the Panimö outdoor counter beat its faced door
/** the runner-up is offered as Hold E only within this many metres (edge distance) */
const RIVAL_NEAR = 4;
/** the shown pick counts this × as near (no flip-flop between two targets at about the same spot) */
const KEEP_BONUS = 0.8;
let rival: { for: ContextAction; alt: Avail } | null = null;
/** E actions aimed at a person standing about (a conga on offer outranks them, see arbitrate) */
const PEOPLE = new Set(["talk", "bum", "social:give", "crime:pickpocket"]);
/** a plain loop: arbitrate runs every frame */
function hasAction(cand: { e: Avail }[], id: string): boolean {
  for (const q of cand) if (q.e.a.id === id) return true;
  return false;
}

function targetCost(e: Avail, s: SimState): { c: number; d: number; x: number; z: number; faced: boolean } | null {
  if (!e.label || !e.a.at) return null;
  let p: { x: number; z: number; r?: number } | null = null;
  try {
    p = e.a.at(s);
  } catch {
    p = null;
  }
  if (!p) return null;
  const me = s.interior ?? s.player; // indoors at() is in room coords, like s.interior
  const d = Math.max(0.25, Math.hypot(p.x - me.x, p.z - me.z) - (p.r ?? 0));
  const f = aimAt(me.x, me.z, me.yaw, p.x, p.z);
  let c = d / (0.3 + f);
  const faced = e.a.id === "door" && ((f >= DOOR_AIM && d < DOOR_NEAR) || (d < DOOR_TOUCH && f >= 0.25)); // (freeze) faced, or right at it and roughly towards it (bumped into the frame)
  if (faced) c *= DOOR_BONUS;
  if (committed && committed.a === e.a) c *= KEEP_BONUS;
  return { c, d, x: p.x, z: p.z, faced };
}

/** a door you face or stand right at (a plain loop: arbitrate runs every frame) */
function doorAhead(cand: { e: Avail; d: number; faced: boolean }[]): boolean {
  for (const q of cand) if (q.e.a.id === "door" && (q.faced || q.d < DOOR_TOUCH)) return true;
  return false;
}

function arbitrate(list: Avail[], s: SimState): Avail[] {
  rival = null;
  const slots: number[] = [];
  const cand: { e: Avail; c: number; d: number; x: number; z: number; faced: boolean }[] = [];
  list.forEach((e, i) => {
    const t = targetCost(e, s);
    if (!t) return;
    slots.push(i);
    cand.push({ e, ...t });
  });
  if (cand.length < 2) return list;
  // (freeze) a door you face, or stand right at, beats picking a pocket (a passer-by in the doorway took "Enter")
  if (cand.some((q) => q.e.a.id === "door" && (q.faced || q.d < DOOR_TOUCH))) for (const q of cand) if (q.e.a.id === "crime:pickpocket") q.c += 1e3; // (it stays the Hold E rival)
  // (freeze) a reindeer you can ride: riding it beats talking to it (social's talk picks the faced one of the herd, the
  // ride the nearest, so either could be cheaper; talk stays the Hold E rival)
  if (cand.some((q) => q.e.a.id === "ride:mount")) for (const q of cand) if (q.e.a.id === "talk" && /^Talk to the reindeer\b/.test(q.e.label ?? "")) q.c += 1e3;
  // A conga line on offer: joining it beats talking to, giving to or bumming from the people around it. A crowd member
  // nearer than the tail took E, so the line could not be joined at all. The nearest of them stays the Hold E rival.
  if (hasAction(cand, "conga:join")) for (const q of cand) if (PEOPLE.has(q.e.a.id)) q.c += 1e3;
  // "Bum a cigarette" is the more specific ask of the same person as "Talk to" and keeps talk's Hold E menu. Their costs
  // are about equal, so the prompt already showing kept E: walking up before they lit up never offered it.
  if (hasAction(cand, "bum")) for (const q of cand) if (q.e.a.id === "talk") q.c += 1e3;
  // Someone asking you for a cigarette waits for your answer, so E answers them: a parked car or a passer-by you faced
  // took E and the asker gave up. A door you face or walk into still wins (they ask near bar doors, and E there should
  // take you in); giving is then the Hold E rival.
  const atDoor = doorAhead(cand);
  for (const q of cand) if (q.e.a.id === "bum:give") q.c = atDoor ? q.c + 1e3 : -1;
  cand.sort((a, b) => a.c - b.c);
  const out = list.slice();
  slots.forEach((i, k) => (out[i] = cand[k].e));
  const w = cand[0],
    win = w.e;
  // the runner-up: a different thing (two bands of one seat, same spot or label, don't count)
  const run = cand.find((q, k) => k > 0 && q.d <= RIVAL_NEAR && q.e.label !== win.label && Math.hypot(q.x - w.x, q.z - w.z) > 0.3);
  if (run && !(win.a.hold && win.a.holdLabel && win.a.holdLabel(s))) {
    const label = run.e.a.raw ? rawLabel(run.e.label) : run.e.label;
    if (label) rival = { for: win.a, alt: { a: run.e.a, label } };
  }
  return out;
}
/** (prompt2) debug / tests: the E actions here with their competing-target cost (lower wins; null = no position) */
export function debugTargets(s: SimState): { id: string; label: string; c: number | null; d: number | null }[] {
  return available("E", s).map((e) => {
    const t = targetCost(e, s);
    return { id: e.a.id, label: e.label, c: t ? +t.c.toFixed(2) : null, d: t ? +t.d.toFixed(2) : null };
  });
}
/** "<b>E</b>: Order at the bar" → "Order at the bar" (other raw markup: not offered as Hold E) */
const rawLabel = (l: string): string | null => {
  const m = /^<b>E<\/b>:\s*(.+)$/.exec(l);
  return m && !/<b>/.test(m[1]) ? m[1] : null;
};

const shows = (e: Avail, s: SimState): boolean => !!e.label || !!(e.a.hold && e.a.holdLabel && e.a.holdLabel(s));

/** The E entry to show / run right now, with hysteresis (see above). */
function pickE(s: SimState, now: number): { e: Avail; stale: boolean; hidden?: boolean } | null {
  if (ladderClimbing(s)) {
    committed = null;
    challenger = null;
    lastPick = null;
    appear = null;
    shownE = null;
    return null;
  }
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

/** The id of the action the E prompt shows now, or null; allocates nothing, for per-frame checks. */
export const focusEId = (): string | null => (lastPick && !lastPick.hidden ? lastPick.e.a.id : null);

/** (interact) debug / tests: the action id + label the E prompt currently shows. */
export function focusE(): { id: string; label: string; stale: boolean } | null {
  return lastPick && !lastPick.hidden ? { id: lastPick.e.a.id, label: lastPick.e.label, stale: lastPick.stale } : null;
}

/** (touch3) world tags: the labelled E actions here that know where their target stands, best first (max `n`). */
export function touchTagsE(s: SimState, n = 3): { id: string; label: string; x: number; y?: number; z: number; top: boolean }[] {
  const out: { id: string; label: string; x: number; y?: number; z: number; top: boolean }[] = [];
  const top = lastPick && !lastPick.hidden ? lastPick.e.a : null;
  for (const e of ranked(available("E", s), s)) {
    if (!e.label || !e.a.at || e.a.raw) continue;
    let p: { x: number; y?: number; z: number } | null = null;
    try {
      p = e.a.at(s);
    } catch {
      p = null;
    }
    if (p) out.push({ id: e.a.id, label: e.label, x: p.x, y: p.y, z: p.z, top: e.a === top });
    if (out.length >= n) break;
  }
  return out;
}

/** (touch3) a tapped world tag: the next E press runs this action (if it is still available), not the shown pick. */
export function preferE(id: string): boolean {
  const a = actions.find((q) => q.id === id);
  if (!a) return false;
  shownE = { a, t: performance.now() / 1000 };
  return true;
}

/** The action this key would trigger right now (null = nothing). */
export function current(key: ActionKey, s: SimState): ContextAction | null {
  return pick(key, s)?.a ?? null;
}

/** HUD text for one key ("" = nothing to show). */
export function promptFor(key: ActionKey, s: SimState, now = performance.now() / 1000): string {
  const top = pick(key, s, now); // (interact) the stable pick, not just available()[0]
  if (!top || (key === "E" && lastPick?.hidden)) {
    if (key === "E") shownE = null;
    return "";
  }
  if (key === "E") shownE = { a: top.a, t: now }; // (interact) what the HUD / touch button shows
  const { a, label } = top;
  const parts: string[] = [];
  if (label) parts.push(a.raw ? label : `<b>${key}</b>: ${label}`);
  const hl = a.hold && a.holdLabel ? a.holdLabel(s) : null;
  if (hl) parts.push(`<b>Hold ${key}</b>: ${hl}`);
  else if (key === "E" && !lastPick?.stale) {
    const alt = holdAlt(a, s);
    if (alt) parts.push(`<b>Hold E</b>: ${alt.label}`);
  } // (fix3)
  return parts.join(" · ");
}

/**
 * Key state machine for E / Q: press → (hold variant? wait for release or HOLD_S) → run / hold → release.
 * main.ts feeds it key down / up and calls tick() every frame.
 */
export class ActionKeys {
  // alt: the pick-up a hold runs. hold: the variant offered at the press; an action may only offer it while its
  // target is in reach (a getter), and a target that walks off during the hold must not leave hold() undefined
  private pending: { key: ActionKey; a: ContextAction; t0: number; alt?: ContextAction; altHold?: boolean; hold?: ContextAction["hold"] } | null = null;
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
      if (!disp && lastPick?.stale)
        list = ranked(list, s); // it just vanished: run the best thing that's really here
      else list = [shown, ...list.filter((q) => q.a !== shown.a)];
    }
    if (!list.length) return false;
    const a = list[0].a;
    a.pressed?.(s);
    // (freeze) a hold that offers nothing here (holdLabel null) leaves Hold E to the pick-up / rival the prompt shows
    const quietHold = !!a.hold && !!a.holdLabel && !a.holdLabel(s) && key === "E" && !!holdAlt(a, s);
    if (a.hold && !quietHold) {
      this.pending = { key, a, t0: now, hold: a.hold };
      return true;
    }
    const alt = key === "E" ? holdAlt(a, s) : null; // (fix3) tap = the real target, hold = the pick-up beside it
    if (alt) {
      if (alt.hold) alt.a.pressed?.(s);
      this.pending = { key, a, t0: now, alt: alt.a, altHold: !!alt.hold };
      return true;
    }
    return this.runFrom(list, s);
  }

  /** (prompt2) returns false when a tap was due on release but nothing ran (the HUD shows the controls again) */
  release(key: ActionKey, s: SimState): boolean {
    if (this.pending && this.pending.key === key) {
      const a = this.pending.a;
      this.pending = null;
      // still available? (you may have walked away while holding)
      const list = available(key, s);
      const i = list.findIndex((q) => q.a === a);
      return i >= 0 && this.runFrom(list.slice(i), s);
    } else if (this.held && this.held.key === key) {
      const a = this.held.a;
      this.held = null;
      a.release?.(s, this.commands);
    }
    return true;
  }

  tick(s: SimState, now = performance.now() / 1000): void {
    if (ladderClimbing(s)) {
      this.cancel(s);
      return;
    }
    pick("E", s, now); // (interact) advance the E hysteresis every frame (the HUD only samples it every 0.1 s)
    const p = this.pending;
    if (p && now - p.t0 >= HOLD_S) {
      this.pending = null;
      if (p.alt && p.altHold && p.alt.hold) {
        // the hold of the action an ambient one outranked: held until the key goes up, like its own
        this.held = { key: p.key, a: p.alt };
        return void p.alt.hold.call(p.alt, s, this.commands);
      }
      if (p.alt) return void p.alt.run(s, this.commands); // (fix3) a one-off (the pick-up), nothing to release
      this.held = { key: p.key, a: p.a };
      p.hold!.call(p.a, s, this.commands);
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
