import { placeNow } from "../features/place";
import type { Command, SimState } from "../sim";
import { ladderClimbing } from "../sim/climb";
import { wantedStars } from "../sim/wanted";
import { TOUCH } from "../ui/device";
import { type ActionKind, needsConfirm } from "./actionKind";

export type ActionKey = "E" | "Q" | "C";

export interface ContextAction {
  id: string;
  key?: ActionKey;
  priority: number;
  where?: "outdoors" | "indoors" | "both";
  label(s: SimState): string | null;
  run(s: SimState, commands: Command[]): boolean | void;
  hold?(s: SimState, commands: Command[]): void;
  holdLabel?(s: SimState): string | null;
  release?(s: SimState, commands: Command[]): void;
  latches?(s: SimState): boolean;
  /** A touch hold of this goes on by itself until the work is done. */
  longHold?(s: SimState): boolean;
  pressed?(s: SimState): void;
  raw?: boolean;
  blocks?: boolean | ((s: SimState) => boolean);
  focus?: "static" | "mobile";
  aim?(s: SimState): number;
  minor?: boolean;
  ambient?: boolean;
  kind?(s: SimState): ActionKind | null;
  /** A way out that stays on offer: its prompt fades and gives way to others. */
  standing?: boolean | ((s: SimState) => boolean);
  yields?: boolean;
  /** Ids that wait behind this one while both have an `at()` and are on offer. */
  beats?: readonly string[];
  /** The other way round: ids this one waits behind, `when` that is so. */
  waitsFor?: { ids: readonly string[]; when(s: SimState): boolean };
  /** While true, E offers nobody to talk to, give to or rob. */
  mutesPeople?: (s: SimState) => boolean;
  ground?: boolean;
  /** Not on offer right after another E action, so a second tap never sets it off. A "theft" by `kind` waits too. */
  afterPause?: boolean;
  /** While true, and a moment after, what this action began goes on and every `afterPause` action stays off E. */
  unfinished?(s: SimState): boolean;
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

export const HOLD_S = 0.4;

const actions: ContextAction[] = [];
const placeOf = new WeakMap<ContextAction, number>();
const placed = (a: ContextAction): number => placeOf.get(a) ?? 0;

/** Among equal priorities the action of the earlier place in the start order goes first, then the one registered first. */
export function registerAction(a: ContextAction): () => void {
  const i = actions.findIndex((q) => q.id === a.id);
  if (i >= 0) actions.splice(i, 1);
  placeOf.set(a, placeNow());
  actions.push(a);
  actions.sort((x, y) => y.priority - x.priority || placed(x) - placed(y));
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

const PAUSE_S = 1.5;
const PAUSE_M = 0.5;
let pausing = false;
let lastTouchE = 0;
let unfinishedT = Number.NEGATIVE_INFINITY;
let theftFree = false;
let lastSwing: object | null = null;
let usedX = 0;
let usedZ = 0;
const seconds = (): number => performance.now() / 1000;
/** Changing cars, trying a theft again, digging out the car first and "Skis off (then E again for the car)" must not make the next theft wait. */
function startPause(a: ContextAction, kind: ActionKind | null | undefined, s: SimState): void {
  if ((a.key ?? "E") !== "E" || a.afterPause) return;
  pausing = true;
  theftFree = s.player.mode === "drive" || kind === "theft" || kind === "skisOff" || kind === "unearth";
  lastTouchE = seconds();
  usedX = s.player.x;
  usedZ = s.player.z;
}
function inPause(s: SimState): boolean {
  const swing = s.brawl?.swing ?? null;
  if (swing && swing !== lastSwing) pausing = false;
  lastSwing = swing;
  if (pausing && seconds() - lastTouchE >= PAUSE_S && Math.hypot(s.player.x - usedX, s.player.z - usedZ) >= PAUSE_M) pausing = false;
  return pausing;
}
/** Touch asks for a held button instead, and with the police after the player a getaway car cannot wait. */
const theftWaits = (s: SimState): boolean => !TOUCH && !theftFree && wantedStars(s) === 0;
/** Working on somebody else's car without the E button: getting in afterwards is on purpose. */
export function theftIsMeant(): void {
  theftFree = true;
}

let pass = 0;
export const actionPass = (): number => pass;

export function available(key: ActionKey, s: SimState): Avail[] {
  pass++;
  const out: Avail[] = [];
  if (s.blackout) return out;
  const paused = key === "E" && inPause(s);
  if (key === "E" && actions.some((a) => a.unfinished?.(s))) unfinishedT = seconds();
  const holdsBack = paused || (key === "E" && seconds() - unfinishedT < PAUSE_S);
  let waiting: Avail | null = null;
  for (const a of actions) {
    if (!fits(a, key, s) || (holdsBack && a.afterPause)) continue;
    try {
      const label = a.label(s);
      if (label === null) continue;
      const kind = a.kind?.(s) ?? null;
      if (paused && kind === "theft" && theftWaits(s)) {
        if (a.hold && a.holdLabel?.(s)) waiting = { a, label: "", kind, waits: true };
        continue;
      }
      out.push({ a, label, kind, standing: isStanding(a, s) });
    } catch (e) {
      console.warn(`action ${a.id}:`, e);
      continue;
    }
    if (typeof a.blocks === "function" ? a.blocks(s) : a.blocks) break;
  }
  if (waiting) {
    const { priority } = waiting.a;
    const quiet = out.filter((e) => !e.label && e.a.priority < priority);
    const rest = out.filter((e) => !quiet.includes(e));
    out.length = 0;
    out.push(...rest, waiting, ...quiet);
  }
  if (key === "E" && actions.some((a) => a.mutesPeople?.(s))) for (let i = out.length - 1; i >= 0; i--) if (isPerson(out[i].a.id)) out.splice(i, 1);
  // a hold-only action with no label never outranks a labelled real target: a tap does what the prompt shows
  if ((TOUCH || s.interior) && key === "E" && out.length > 1 && out[0].label === "" && out.some((e) => e.label && !e.a.minor)) {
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
    yieldAlt = null;
    giveWay(out, s);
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
    keepHoldUnder(real, s);
    return real;
  }
  if (key === "E" && out.length > 1 && out[0].a.ambient && !out[0].a.hold) {
    heldUnder = firstHold(out, 1, s);
  }
  if (key === "E") keepHoldUnder(out, s);
  return out;
}
const NEVER_BEFORE_GIVING = new Set(["voice-mute", "pee", "pee:urgent"]);
const TAXI_NEAR = 4;
function beatsGiving(e: Avail, faced: boolean, s: SimState): boolean {
  if (!e.label || isPerson(e.a.id) || e.kind === "theft") return false;
  return e.a.ambient ? !faced : !e.a.minor;
}
function firstWithout(rest: Avail[], s: SimState): Avail | undefined {
  const real = rest.filter((e) => !e.a.minor);
  const before = rival;
  const top = ranked(real.some((e) => e.label) ? real : rest, s)[0];
  rival = before;
  return top;
}
function giveWay(out: Avail[], s: SimState): void {
  const giving = out.find((e) => e.a.yields);
  if (!giving) return;
  const rest = out.filter((e) => e !== giving && !NEVER_BEFORE_GIVING.has(e.a.id));
  const next = firstWithout(rest, s);
  if (!next || !beatsGiving(next, (giving.a.aim?.(s) ?? 0) >= AIM_STEAL, s)) return;
  yieldAlt = giving;
  out.length = 0;
  out.push(...rest);
}
function keepHoldUnder(list: Avail[], s: SimState): void {
  if (!list[0]?.a.yields) return;
  heldUnder = firstHold(list, 1, s);
  heldOver = list[0].a;
}
type Listed = { t: number; s: SimState | null; room: string; mode: string; seq: number; list: Avail[] };
const listed: Record<ActionKey, Listed> = {
  E: { t: Number.NaN, s: null, room: "", mode: "", seq: 0, list: [] },
  Q: { t: Number.NaN, s: null, room: "", mode: "", seq: 0, list: [] },
  C: { t: Number.NaN, s: null, room: "", mode: "", seq: 0, list: [] },
};
const LIST_REUSE_MS = 66;
let inputSeq = 0;
if (typeof window !== "undefined")
  for (const ev of ["keydown", "pointerdown", "touchstart", "mousedown"]) window.addEventListener(ev, () => inputSeq++, { capture: true, passive: true });
function availableThisFrame(key: ActionKey, s: SimState): Avail[] {
  const t = typeof document === "undefined" ? null : document.timeline?.currentTime;
  if (typeof t !== "number") return available(key, s);
  const c = listed[key];
  const room = s.interior?.id ?? "";
  if (c.s === s && c.room === room && c.mode === s.player.mode && c.seq === inputSeq && t >= c.t && t - c.t < LIST_REUSE_MS) return c.list;
  c.list = available(key, s);
  c.t = t;
  c.s = s;
  c.room = room;
  c.mode = s.player.mode;
  c.seq = inputSeq;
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
let yieldAlt: Avail | null = null;
let heldUnder: ContextAction | null = null;
let heldOver: ContextAction | null = null;
const NO_ACTION: ContextAction = { id: "", priority: 0, label: () => null, run: () => false };
const underAlt: { a: ContextAction; label: string; hold?: boolean } = { a: NO_ACTION, label: "", hold: true };
let givingNext: { for: ContextAction; alt: Avail } | null = null;
function ownHold(a: ContextAction, s: SimState): string | null {
  if (!a.hold || !a.holdLabel || givingNext?.for === a || (rival && rival.for === a && rival.alt.a.yields)) return null;
  return a.holdLabel(s);
}
function holdAlt(a: ContextAction, s: SimState): { a: ContextAction; label: string; hold?: boolean } | null {
  if (ownHold(a, s)) return null;
  if (givingNext?.for === a) return givingNext.alt;
  if (heldUnder && heldUnder !== a && (a.ambient || a === heldOver)) {
    const l = heldUnder.holdLabel ? heldUnder.holdLabel(s) : null;
    if (l) {
      underAlt.a = heldUnder;
      underAlt.label = l;
      return underAlt;
    }
  }
  if (minorAlt && minorAlt.a !== a) return minorAlt;
  if (yieldAlt && yieldAlt.a !== a) return yieldAlt;
  if (rival && rival.for === a) return rival.alt;
  return ambientAlt && ambientAlt.a !== a ? ambientAlt : null;
}

export function actionById(id: string): ContextAction | null {
  return actions.find((a) => a.id === id) ?? null;
}

export function isStanding(a: ContextAction | null | undefined, s: SimState): boolean {
  return typeof a?.standing === "function" ? a.standing(s) : !!a?.standing;
}

export function isIdleOption(a: ContextAction | null | undefined): boolean {
  if (!a) return false;
  if (a.ambient) return true;
  return (!!a.minor || !!a.ground) && !a.at && !a.raw && (a.where ?? "outdoors") === "outdoors";
}

export const SWITCH_S = 0.25;
const GRACE_S = 0.15;
const APPEAR_S = 0.1;
export const AIM_STEAL = 0.94;

let viewYaw: number | null = null;
export function setViewYaw(yaw: number | null): void {
  viewYaw = yaw;
}
export const currentViewYaw = (): number | null => viewYaw;
export function aimAt(x: number, z: number, yaw: number, tx: number, tz: number): number {
  const dx = tx - x,
    dz = tz - z;
  const d = Math.hypot(dx, dz);
  if (d < 0.35) return 1;
  const c = (y: number) => (-Math.sin(y) * dx - Math.cos(y) * dz) / d;
  return Math.max(0, c(yaw), viewYaw === null ? -1 : c(viewYaw));
}

/** What an action is, taken when its label is, so the two never disagree. */
/** `waits`: only its hold (brushing the snow off) is on offer, a tap does nothing. */
type Avail = { a: ContextAction; label: string; kind?: ActionKind | null; standing?: boolean; waits?: boolean };
let committed: { e: Avail; seen: number; room: string } | null = null;
let challenger: { a: ContextAction; since: number } | null = null;
let lastPick: { e: Avail; stale: boolean; hidden?: boolean } | null = null;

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
const RIVAL_NEAR = 4;
/** Snow off the roof lies against the door: dig first, go in afterwards. */
const SNOWED_IN = "roofload:door";
export const BUSK_NEAR = 1.2;
const KEEP_BONUS = 0.8;
let rival: { for: ContextAction; alt: Avail } | null = null;
export const PEOPLE = ["talk", "bum", "social:give", "crime:pickpocket"] as const;
const isPerson = (id: string): boolean => (PEOPLE as readonly string[]).includes(id);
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
  if (committed && committed.e.a === e.a) c *= KEEP_BONUS;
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
  for (const first of cand) {
    const { beats } = first.e.a;
    if (beats) for (const q of cand) if (beats.includes(q.e.a.id)) q.c += 1e3;
  }
  for (const q of cand) {
    const { waitsFor } = q.e.a;
    if (waitsFor) for (const id of waitsFor.ids) if (hasAction(cand, id) && waitsFor.when(s)) q.c += 1e3;
  }
  const purse = cand.find((q) => q.e.a.id === "crime:pickpocket");
  if (purse) for (const q of cand) if (q.e.a.id === "talk" && Math.hypot(q.x - purse.x, q.z - purse.z) < 0.3) q.c += 2e3;
  for (const q of cand) if (q.d < TAXI_NEAR && q.e.kind === "taxi") q.c = -2;
  if (hasAction(cand, SNOWED_IN)) for (const q of cand) if (q.e.a.id === "door" || q.e.a.id === "cabin:door") q.c += 1e3;
  const stage = cand.find((q) => q.e.a.id === "crime:busk" && q.d < BUSK_NEAR);
  if (stage) for (const q of cand) if (isPerson(q.e.a.id)) stage.c = Math.min(stage.c, q.c - 0.01);
  const atDoor = doorAhead(cand);
  for (const q of cand) if (q.e.a.id === "bum:give") q.c = atDoor || hasAction(cand, "quest") ? q.c + 1e3 : -1;
  cand.sort((a, b) => a.c - b.c);
  const out = list.slice();
  slots.forEach((i, k) => (out[i] = cand[k].e));
  const w = cand[0],
    win = w.e;
  // the runner-up: a different thing (two bands of one seat, same spot or label, don't count)
  const friend = win.kind === "theft" ? cand.find((q) => q.e.a.yields && q.d <= RIVAL_NEAR) : undefined;
  const run = friend ?? cand.find((q, k) => k > 0 && q.d <= RIVAL_NEAR && q.e.label !== win.label && Math.hypot(q.x - w.x, q.z - w.z) > 0.3);
  if (run && (friend || !(win.a.hold && win.a.holdLabel && win.a.holdLabel(s)))) {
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
  givingNext = null;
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
    const mine = list.find((q) => q.a === cur.e.a);
    if (mine) {
      cur.seen = now;
      cur.e = mine;
      if (top.a === cur.e.a) {
        challenger = null;
        return { e: mine, stale: false };
      }
      if (shows(mine, s)) {
        if (!challenger || challenger.a !== top.a) challenger = { a: top.a, since: now };
        if (now - challenger.since < SWITCH_S) {
          if (top.a.yields && mine.kind === "theft") givingNext = { for: mine.a, alt: top };
          return { e: mine, stale: false };
        }
      }
    } else if (now - cur.seen < GRACE_S && cur.e.label) {
      return { e: cur.e, stale: true };
    }
  }
  challenger = null;
  // nothing was showing: a new prompt must be there APPEAR_S first, or radius edges blink; press() still runs it meanwhile
  const wasShowing = !!cur && cur.room === room && list.some((q) => q.a === cur.e.a && shows(q, s));
  if (top && !wasShowing && (!cur || cur.room === room) && shows(top, s)) {
    if (!appear || appear.a !== top.a) appear = { a: top.a, since: now };
    if (now - appear.since < APPEAR_S) {
      committed = null;
      return { e: top, stale: false, hidden: true };
    }
  }
  appear = null;
  committed = top ? { e: top, seen: now, room } : null;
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
export const focusEAction = (): ContextAction | null => (lastPick && !lastPick.hidden ? lastPick.e.a : null);

export const focusEKind = (): ActionKind | null => (focusEAction() ? (lastPick?.e.kind ?? null) : null);
export const focusEStanding = (): boolean => !!focusEAction() && !!lastPick?.e.standing;

export function focusE(): { id: string; label: string; stale: boolean } | null {
  return lastPick && !lastPick.hidden ? { id: lastPick.e.a.id, label: lastPick.e.label, stale: lastPick.stale } : null;
}

export function touchTagsE(s: SimState, n = 3): { id: string; label: string; x: number; y?: number; z: number; top: boolean; risky: boolean }[] {
  const out: ReturnType<typeof touchTagsE> = [];
  const top = lastPick && !lastPick.hidden ? lastPick.e.a : null;
  for (const e of ranked(availableThisFrame("E", s), s)) {
    if (!e.label || !e.a.at || e.a.raw) continue;
    let p: { x: number; y?: number; z: number } | null = null;
    try {
      p = e.a.at(s);
    } catch {
      p = null;
    }
    if (p) out.push({ id: e.a.id, label: e.label, x: p.x, y: p.y, z: p.z, top: e.a === top, risky: needsConfirm(e.kind) });
    if (out.length >= n) break;
  }
  return out;
}

let ran: string | null = null;
let runs = 0;
export const debugAction = (s: SimState): { offered: string | null; ran: string | null; runs: number } => ({
  offered: current("E", s)?.id ?? null,
  ran,
  runs,
});

export function preferE(id: string): boolean {
  const a = actions.find((q) => q.id === id);
  if (!a) return false;
  shownE = { a, t: performance.now() / 1000 };
  return true;
}

export function current(key: ActionKey, s: SimState): ContextAction | null {
  return pick(key, s)?.a ?? null;
}

export const kindFor = (key: ActionKey, s: SimState): ActionKind | null => availableThisFrame(key, s)[0]?.kind ?? null;

let longE = false;
export const focusELongHold = (): boolean => longE;

export function promptFor(key: ActionKey, s: SimState, now = performance.now() / 1000): string {
  const top = pick(key, s, now);
  if (key === "E") longE = false;
  if (!top || (key === "E" && lastPick?.hidden)) {
    if (key === "E") shownE = null;
    return "";
  }
  if (key === "E") shownE = { a: top.a, t: now };
  const { a, label } = top;
  const parts: string[] = [];
  if (label) parts.push(a.raw ? label : `<b>${key}</b>: ${label}`);
  const hl = ownHold(a, s);
  if (hl) {
    parts.push(`<b>Hold ${key}</b>: ${hl}`);
    if (key === "E") longE = !!a.longHold?.(s);
  } else if (key === "E" && !lastPick?.stale) {
    const alt = holdAlt(a, s);
    if (alt && !(isIdleOption(alt.a) && !isIdleOption(a))) {
      parts.push(`<b>Hold E</b>: ${alt.label}`);
      longE = !!alt.hold && !!alt.a.longHold?.(s);
    }
  }
  return parts.join(" · ");
}

export class ActionKeys {
  // target is in reach (a getter), and a target that walks off during the hold must not leave hold() undefined
  private pending: {
    key: ActionKey;
    a: ContextAction;
    t0: number;
    alt?: ContextAction;
    altHold?: boolean;
    hold?: ContextAction["hold"];
    only?: boolean;
  } | null = null;
  private held: { key: ActionKey; a: ContextAction; only?: boolean } | null = null;
  latchHolds = false;
  private only = false;
  private latched = false;
  private downE = false;

  constructor(private commands: Command[]) {}

  holding(key: ActionKey): ContextAction | null {
    return this.held && this.held.key === key ? this.held.a : null;
  }

  /** Still at a hold that began with this key: the key is down, or was let go with "Key holds" on toggle. */
  goesOn(key: ActionKey, id: string, down: boolean, s: SimState): boolean {
    const a = this.holding(key);
    if (a?.id !== id) return false;
    if (down) return true;
    if (this.latched && !a.latches?.(s)) this.cancel(s);
    return this.latched;
  }

  /** A press sent during `send` runs what the key does on a hold, at the next tick, and never what it does on a tap. False when the press was refused. */
  holdOnly(send: () => void): boolean {
    this.only = true;
    try {
      send();
    } finally {
      this.only = false;
    }
    return !!this.pending?.only;
  }

  press(key: ActionKey, s: SimState, now = performance.now() / 1000): boolean {
    if (key === "E" && inPause(s)) lastTouchE = seconds();
    const down = key === "E" || this.downE;
    const only = this.only;
    const t0 = only ? -Infinity : now;
    // a hold that ended by itself (a stage finished, the item changed) no longer needs this press to end it
    if (this.latched && this.held?.key === key && this.held.a.latches?.(s)) {
      this.cancel(s);
      this.downE = down;
      return true;
    }
    this.cancel(s);
    this.downE = down;
    let list = available(key, s);
    if (key === "E") {
      const picked = pick("E", s, now);
      const disp = shownE && now - shownE.t < 0.3 ? list.find((q) => q.a === shownE!.a) : undefined;
      if (only && !disp) return false;
      const shown = disp ?? picked;
      if (!shown) return false;
      if (!disp && lastPick?.stale) list = ranked(list, s);
      else list = [shown, ...list.filter((q) => q.a !== shown.a)];
    }
    if (!list.length) return false;
    const a = list[0].a;
    a.pressed?.(s);
    const hl = a.hold && a.holdLabel ? ownHold(a, s) : undefined;
    const quietHold = !!a.hold && !!a.holdLabel && !hl && key === "E" && !!holdAlt(a, s);
    // a hold that is not on offer (holdLabel null) runs nothing: a long press is then just the tap
    if (a.hold && hl !== null && !quietHold) {
      this.pending = { key, a, t0, hold: a.hold, only };
      return true;
    }
    const alt = key === "E" ? holdAlt(a, s) : null;
    if (alt) {
      if (alt.hold) alt.a.pressed?.(s);
      this.pending = { key, a, t0, alt: alt.a, altHold: !!alt.hold, only };
      return true;
    }
    return !only && this.runFrom(list, s);
  }

  release(key: ActionKey, s: SimState): boolean {
    if (key === "E") {
      this.downE = false;
      if (inPause(s)) lastTouchE = seconds();
    }
    if (this.pending && this.pending.key === key) {
      const { a, only } = this.pending;
      this.pending = null;
      if (only) return true;
      const list = available(key, s);
      const i = list.findIndex((q) => q.a === a);
      return i >= 0 && this.runFrom(list.slice(i), s);
    } else if (this.held && this.held.key === key) {
      // a touch button keeps such a hold down by itself and says when it is over
      if (this.latchHolds && !this.latched && !this.held.only && this.held.a.latches?.(s)) {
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

  tick(s: SimState, now = performance.now() / 1000, heldAt = now): void {
    if (ladderClimbing(s)) {
      this.cancel(s);
      return;
    }
    if (this.downE || this.held?.key === "E") lastTouchE = seconds();
    pick("E", s, now);
    const p = this.pending;
    if (p && heldAt - p.t0 >= HOLD_S) {
      this.pending = null;
      if (p.alt && p.altHold && p.alt.hold) {
        this.held = { key: p.key, a: p.alt, only: p.only };
        startPause(p.alt, p.alt.kind?.(s), s);
        return void p.alt.hold.call(p.alt, s, this.commands);
      }
      const does = p.alt ?? p.a;
      startPause(does, does.kind?.(s), s);
      if (p.alt) return void p.alt.run(s, this.commands);
      this.held = { key: p.key, a: p.a, only: p.only };
      p.hold!.call(p.a, s, this.commands);
    }
  }

  cancel(s?: SimState): void {
    this.downE = false;
    this.pending = null;
    this.latched = false;
    if (this.held && s) this.held.a.release?.(s, this.commands);
    this.held = null;
  }

  private runFrom(list: Avail[], s: SimState): boolean {
    for (const { a, waits } of list) {
      if (waits) continue;
      const kind = a.kind?.(s);
      if (a.run(s, this.commands) !== false) {
        ran = a.id;
        runs++;
        startPause(a, kind, s);
        return true;
      }
    }
    return false;
  }
}
