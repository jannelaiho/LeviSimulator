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
 *   holdLabel / hold            a long-press variant (≥ HOLD_S); then the tap fires on key release (holdLabel null: no
 *                               long press now, the tap fires on key down)
 *   release                     called when a hold ends (for "keep doing it while held")
 *   raw: true                   label() already contains its own key markup (<b>E</b> …)
 *   blocks: true                while available, lower-priority actions on its key are not offered
 * A label of "" means "available but nothing to show" (the key still works, the HUD stays quiet).
 * run() may return false to fall through to the next action.
 */
import type { Command, SimState } from "../sim";
import { ladderClimbing } from "../sim/climb";
import { TOUCH } from "../ui/device";

/** C (EQUIP_ENABLED) carries skis on / off, butt-slide and the stash, off Q now that Q punches with empty hands */
export type ActionKey = "E" | "Q" | "C";

export interface ContextAction {
  id: string;
  key?: ActionKey;
  priority: number;
  where?: "outdoors" | "indoors" | "both";
  label(s: SimState): string | null;
  run(s: SimState, commands: Command[]): boolean | void;
  hold?(s: SimState, commands: Command[]): void;
  /** label for the long press: "" = a hidden long press, null = no long press now (the tap fires at once) */
  holdLabel?(s: SimState): string | null;
  release?(s: SimState, commands: Command[]): void;
  /** the hold lasts until release (a wind-up), so the hold-toggle setting may keep it on after the key is let go */
  latches?(s: SimState): boolean;
  pressed?(s: SimState): void;
  raw?: boolean;
  /** while available (label not null), no lower-priority action on the same key is offered or run */
  blocks?: boolean;
  focus?: "static" | "mobile";
  /** 0..1: how directly the player / camera looks at this action's target (1 = dead centre). */
  aim?(s: SimState): number;
  /**
   * a small pick-up (snowball, a shovel or chair lying about): it only takes E when no other E action is
   * available (a player cannot aim the prompt past it at the door / car / lift). (fix3) Desktop too; a pick-up that
   * would have ranked first then becomes the hold variant of the real target (Hold E), unless that has its own.
   */
  minor?: boolean;
  ambient?: boolean;
  /**
   * An action on the open snow itself (scoop or roll a snowball), not about a target: it never hides a thing lying at
   * the player's feet that ranks above it, which takes E instead.
   */
  ground?: boolean;
  at?(s: SimState): { x: number; y?: number; z: number; r?: number } | null;
}

export const PRIORITY = {
  interior: 1000,
  seat: 950,
  pickUp: 900,
  vehicle: 800,
  event: 750,
  quest: 720,
  talk: 650,
  door: 600,
  lift: 500,
  drive: 900,
  hands: 500,
  skis: 300,
} as const;

/** Seconds a key must be held for the hold variant. */
export const HOLD_S = 0.4;

const actions: ContextAction[] = [];

export function registerAction(a: ContextAction): () => void {
  const i = actions.findIndex((q) => q.id === a.id);
  if (i >= 0) actions.splice(i, 1);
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

let pass = 0;
/** Counts available() passes, so a label() and at() that share a costly search can run it once a pass. */
export const actionPass = (): number => pass;

export function available(key: ActionKey, s: SimState): { a: ContextAction; label: string }[] {
  pass++;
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
    if (l === null) continue;
    out.push({ a, label: l });
    if (a.blocks) break;
  }
  // a silent action that only has a hold variant (dig out / brush a snowy car) never outranks a labelled
  if (TOUCH && key === "E" && out.length > 1 && out[0].label === "" && out.some((e) => e.label && !e.a.minor)) {
    const silent = out.filter((e) => e.label === "" && !!e.a.hold);
    if (silent.length) {
      const rest = out.filter((e) => !silent.includes(e));
      out.length = 0;
      out.push(...rest, ...silent);
    }
  }
  // touch: a minor pick-up never hides a real target (doors, vehicles, lifts, people)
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
    if (alt && real.every((e) => e.a.ground || !e.label) && alt.a.priority > real[0].a.priority) {
      real.unshift(alt);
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
// The prompt line, the key tick, the hotbar and the touch buttons each ask for the same list every frame, and every
// label() searches around the player. document.timeline's time stays the same through one frame's work, so a list
// is reused within the frame it was made in, unless the sim stepped meanwhile (the debug time scale runs several
// frames inside one). A key press always makes a fresh list (available() itself).
type Listed = { t: number; sim: number; s: SimState | null; list: { a: ContextAction; label: string }[] };
const listed: Record<ActionKey, Listed> = {
  E: { t: Number.NaN, sim: Number.NaN, s: null, list: [] },
  Q: { t: Number.NaN, sim: Number.NaN, s: null, list: [] },
  C: { t: Number.NaN, sim: Number.NaN, s: null, list: [] },
};
function availableThisFrame(key: ActionKey, s: SimState): { a: ContextAction; label: string }[] {
  const t = typeof document === "undefined" ? null : document.timeline?.currentTime;
  if (typeof t !== "number") return available(key, s);
  const c = listed[key];
  if (c.t === t && c.sim === s.time && c.s === s) return c.list;
  c.list = available(key, s);
  c.t = t;
  c.sim = s.time;
  c.s = s;
  return c.list;
}
function firstHold(list: { a: ContextAction }[], from: number, s: SimState): ContextAction | null {
  for (let i = from; i < list.length; i++) {
    const b = list[i].a;
    if (b.hold && b.holdLabel && b.holdLabel(s)) return b;
  }
  return null;
}
let minorAlt: { a: ContextAction; label: string } | null = null;
let ambientAlt: { a: ContextAction; label: string } | null = null;
let heldUnder: ContextAction | null = null;
let heldOver: ContextAction | null = null;
const NO_ACTION: ContextAction = { id: "", priority: 0, label: () => null, run: () => false };
const underAlt: { a: ContextAction; label: string; hold?: boolean } = { a: NO_ACTION, label: "", hold: true };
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
  if (rival && rival.for === a) return rival.alt;
  return ambientAlt && ambientAlt.a !== a ? ambientAlt : null;
}

export function actionById(id: string): ContextAction | null {
  return actions.find((a) => a.id === id) ?? null;
}

/**
 * Something the player could do anywhere around here (lie in the snow, scoop a snowball, light a sparkler), as
 * opposed to a thing in front of them: the prompt line mentions it a couple of times, then leaves it to the key.
 * Indoor minor actions (clapping along at a gig) are an activity whose label is its running score, so they stay.
 */
export function isIdleOption(a: ContextAction | null | undefined): boolean {
  if (!a) return false;
  if (a.ambient) return true;
  return (!!a.minor || !!a.ground) && !a.at && !a.raw && (a.where ?? "outdoors") === "outdoors";
}

//   - the shown ("committed") action stays while it is still available; a different one must rank above it for
//   - a vanished action keeps its prompt for GRACE_S (one-frame drop-outs at radius edges don't flicker)
//   - focus "mobile" (walking NPCs) ranks below every available "static" target unless aim() >= AIM_STEAL

/** a different action must rank first this long before the E prompt switches to it */
export const SWITCH_S = 0.25;
const GRACE_S = 0.15;
/** a new E prompt (nothing was showing) must be there this long before it appears */
const APPEAR_S = 0.1;
export const AIM_STEAL = 0.94;

let viewYaw: number | null = null;
export function setViewYaw(yaw: number | null): void {
  viewYaw = yaw;
}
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
let lastPick: { e: Avail; stale: boolean; hidden?: boolean } | null = null;

/** available() with walking NPCs demoted below static targets unless looked at directly. */
function ranked(list: Avail[], s: SimState): Avail[] {
  let lastStatic = -1;
  list.forEach((e, i) => e.a.focus === "static" && (lastStatic = i));
  if (lastStatic < 0) return arbitrate(list, s);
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
  return arbitrate(keep, s).concat(demoted);
}

const DOOR_AIM = 0.6,
  DOOR_NEAR = 3,
  DOOR_BONUS = 0.2,
  DOOR_TOUCH = 1.3;
/** the runner-up is offered as Hold E only within this many metres (edge distance) */
const RIVAL_NEAR = 4;
const KEEP_BONUS = 0.8;
let rival: { for: ContextAction; alt: Avail } | null = null;
const PEOPLE = new Set(["talk", "bum", "social:give", "crime:pickpocket"]);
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
  const me = s.interior ?? s.player;
  const d = Math.max(0.25, Math.hypot(p.x - me.x, p.z - me.z) - (p.r ?? 0));
  const f = aimAt(me.x, me.z, me.yaw, p.x, p.z);
  let c = d / (0.3 + f);
  const faced = e.a.id === "door" && ((f >= DOOR_AIM && d < DOOR_NEAR) || (d < DOOR_TOUCH && f >= 0.25));
  if (faced) c *= DOOR_BONUS;
  if (committed && committed.a === e.a) c *= KEEP_BONUS;
  return { c, d, x: p.x, z: p.z, faced };
}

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
  if (cand.some((q) => q.e.a.id === "door" && (q.faced || q.d < DOOR_TOUCH))) for (const q of cand) if (q.e.a.id === "crime:pickpocket") q.c += 1e3;
  if (cand.some((q) => q.e.a.id === "ride:mount")) for (const q of cand) if (q.e.a.id === "talk" && /^Talk to the reindeer\b/.test(q.e.label ?? "")) q.c += 1e3;
  if (hasAction(cand, "conga:join")) for (const q of cand) if (PEOPLE.has(q.e.a.id)) q.c += 1e3;
  // are about equal, so the prompt already showing kept E: walking up before they lit up never offered it.
  if (hasAction(cand, "bum")) for (const q of cand) if (q.e.a.id === "talk") q.c += 1e3;
  // a passer-by who stopped to ask something (src/encounters) is the person E answers, not whoever else stands near
  if (hasAction(cand, "encounter")) for (const q of cand) if (PEOPLE.has(q.e.a.id)) q.c += 1e3;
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
export function debugTargets(s: SimState): { id: string; label: string; c: number | null; d: number | null }[] {
  return available("E", s).map((e) => {
    const t = targetCost(e, s);
    return { id: e.a.id, label: e.label, c: t ? +t.c.toFixed(2) : null, d: t ? +t.d.toFixed(2) : null };
  });
}
const rawLabel = (l: string): string | null => {
  const m = /^<b>E<\/b>:\s*(.+)$/.exec(l);
  return m && !/<b>/.test(m[1]) ? m[1] : null;
};

const shows = (e: Avail, s: SimState): boolean => !!e.label || !!(e.a.hold && e.a.holdLabel && e.a.holdLabel(s));

function pickE(s: SimState, now: number): { e: Avail; stale: boolean; hidden?: boolean } | null {
  if (ladderClimbing(s)) {
    committed = null;
    challenger = null;
    lastPick = null;
    appear = null;
    shownE = null;
    return null;
  }
  const list = ranked(availableThisFrame("E", s), s);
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
let shownE: { a: ContextAction; t: number } | null = null;

function pick(key: ActionKey, s: SimState, now = performance.now() / 1000): Avail | null {
  if (key !== "E") return availableThisFrame(key, s)[0] ?? null;
  lastPick = pickE(s, now);
  return lastPick ? lastPick.e : null;
}

export const focusEId = (): string | null => (lastPick && !lastPick.hidden ? lastPick.e.a.id : null);
/** The action the E prompt shows now, if any (no allocation: called every frame). */
export const focusEAction = (): ContextAction | null => (lastPick && !lastPick.hidden ? lastPick.e.a : null);

export function focusE(): { id: string; label: string; stale: boolean } | null {
  return lastPick && !lastPick.hidden ? { id: lastPick.e.a.id, label: lastPick.e.label, stale: lastPick.stale } : null;
}

export function touchTagsE(s: SimState, n = 3): { id: string; label: string; x: number; y?: number; z: number; top: boolean }[] {
  const out: { id: string; label: string; x: number; y?: number; z: number; top: boolean }[] = [];
  const top = lastPick && !lastPick.hidden ? lastPick.e.a : null;
  for (const e of ranked(availableThisFrame("E", s), s)) {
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

export function preferE(id: string): boolean {
  const a = actions.find((q) => q.id === id);
  if (!a) return false;
  shownE = { a, t: performance.now() / 1000 };
  return true;
}

export function current(key: ActionKey, s: SimState): ContextAction | null {
  return pick(key, s)?.a ?? null;
}

export function promptFor(key: ActionKey, s: SimState, now = performance.now() / 1000): string {
  const top = pick(key, s, now);
  if (!top || (key === "E" && lastPick?.hidden)) {
    if (key === "E") shownE = null;
    return "";
  }
  if (key === "E") shownE = { a: top.a, t: now };
  const { a, label } = top;
  const parts: string[] = [];
  if (label) parts.push(a.raw ? label : `<b>${key}</b>: ${label}`);
  const hl = a.hold && a.holdLabel ? a.holdLabel(s) : null;
  if (hl) parts.push(`<b>Hold ${key}</b>: ${hl}`);
  else if (key === "E" && !lastPick?.stale) {
    const alt = holdAlt(a, s);
    if (alt && !(isIdleOption(alt.a) && !isIdleOption(a))) parts.push(`<b>Hold E</b>: ${alt.label}`);
  }
  return parts.join(" · ");
}

export class ActionKeys {
  // target is in reach (a getter), and a target that walks off during the hold must not leave hold() undefined
  private pending: { key: ActionKey; a: ContextAction; t0: number; alt?: ContextAction; altHold?: boolean; hold?: ContextAction["hold"] } | null = null;
  private held: { key: ActionKey; a: ContextAction } | null = null;
  /** accessibility setting: a hold that lasts (a wind-up, see ContextAction.latches) stays on after the key is let go, until the next press */
  latchHolds = false;
  private latched = false;

  constructor(private commands: Command[]) {}

  holding(key: ActionKey): ContextAction | null {
    return this.held && this.held.key === key ? this.held.a : null;
  }

  press(key: ActionKey, s: SimState, now = performance.now() / 1000): boolean {
    // a hold that ended by itself (a stage finished, the item changed) no longer needs this press to end it
    if (this.latched && this.held?.key === key && this.held.a.latches?.(s)) {
      this.cancel(s);
      return true;
    }
    this.cancel(s);
    let list = available(key, s);
    if (key === "E") {
      const picked = pick("E", s, now);
      const disp = shownE && now - shownE.t < 0.3 ? list.find((q) => q.a === shownE!.a) : undefined;
      const shown = disp ?? picked;
      if (!shown) return false;
      if (!disp && lastPick?.stale) list = ranked(list, s);
      else list = [shown, ...list.filter((q) => q.a !== shown.a)];
    }
    if (!list.length) return false;
    const a = list[0].a;
    a.pressed?.(s);
    const hl = a.hold && a.holdLabel ? a.holdLabel(s) : undefined;
    const quietHold = !!a.hold && !!a.holdLabel && !hl && key === "E" && !!holdAlt(a, s);
    // a hold that is not on offer (holdLabel null) runs nothing: a long press is then just the tap
    if (a.hold && hl !== null && !quietHold) {
      this.pending = { key, a, t0: now, hold: a.hold };
      return true;
    }
    const alt = key === "E" ? holdAlt(a, s) : null;
    if (alt) {
      if (alt.hold) alt.a.pressed?.(s);
      this.pending = { key, a, t0: now, alt: alt.a, altHold: !!alt.hold };
      return true;
    }
    return this.runFrom(list, s);
  }

  release(key: ActionKey, s: SimState): boolean {
    if (this.pending && this.pending.key === key) {
      const a = this.pending.a;
      this.pending = null;
      const list = available(key, s);
      const i = list.findIndex((q) => q.a === a);
      return i >= 0 && this.runFrom(list.slice(i), s);
    } else if (this.held && this.held.key === key) {
      if (this.latchHolds && !this.latched && this.held.a.latches?.(s)) {
        this.latched = true;
        return true;
      }
      const a = this.held.a;
      this.latched = false;
      this.held = null;
      a.release?.(s, this.commands);
    }
    return true;
  }

  /** `heldAt`: when the keys were last known down (the frame's start, before input queued behind its work) */
  tick(s: SimState, now = performance.now() / 1000, heldAt = now): void {
    if (ladderClimbing(s)) {
      this.cancel(s);
      return;
    }
    pick("E", s, now);
    const p = this.pending;
    if (p && heldAt - p.t0 >= HOLD_S) {
      this.pending = null;
      if (p.alt && p.altHold && p.alt.hold) {
        this.held = { key: p.key, a: p.alt };
        return void p.alt.hold.call(p.alt, s, this.commands);
      }
      if (p.alt) return void p.alt.run(s, this.commands);
      this.held = { key: p.key, a: p.a };
      p.hold!.call(p.a, s, this.commands);
    }
  }

  cancel(s?: SimState): void {
    this.pending = null;
    this.latched = false;
    if (this.held && s) this.held.a.release?.(s, this.commands);
    this.held = null;
  }

  private runFrom(list: { a: ContextAction }[], s: SimState): boolean {
    for (const { a } of list) if (a.run(s, this.commands) !== false) return true;
    return false;
  }
}
