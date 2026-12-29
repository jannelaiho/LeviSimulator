import { isInt } from "../net/checks.ts";
import { TIME_SCALE } from "../sim/timeScale";
import type { Command, SimState, SimWorld } from "../sim/types";
import { BROKEN, HELD_MAX, HOLDING, KEPT, KINDS, type PromiseKind, TRIES_MAX } from "./limits.ts";

export interface PromiseState {
  v: 1;
  /** the year the winter began in (season/winter.ts) */
  winter: number;
  /** its place in KINDS */
  kind: number;
  /** real seconds of play since it was made; stops when it is broken or kept */
  held: number;
  state: number;
  /** how many promises this player has made this winter */
  tries: number;
}

export interface PromiseCommand {
  winter: number;
  kind: number;
}

/** A whole day in the village, in real seconds. */
export const KEPT_S = 1440 / TIME_SCALE;

/** What a promise is measured against: the player as they were one step ago. */
interface Before {
  intox: number;
  crashes: number;
  money: number;
}
const before = new WeakMap<SimState, Before>();

const isWinter = (v: unknown): v is number => isInt(v, 2000, 9999);

/** Read from the save as it is, so a damaged entry, or one from a newer game, counts as none. */
export function promiseOf(s: SimState, winter: number): PromiseState | null {
  const p: Partial<PromiseState> | undefined = s.promise;
  const fits =
    !!p &&
    typeof p === "object" &&
    p.v === 1 &&
    p.winter === winter &&
    isInt(p.kind, 0, KINDS.length - 1) &&
    isInt(p.state, HOLDING, KEPT) &&
    isInt(p.tries, 1, TRIES_MAX) &&
    typeof p.held === "number" &&
    p.held >= 0 &&
    p.held <= HELD_MAX;
  return fits ? (p as PromiseState) : null;
}

const fromLater = (s: SimState): boolean => {
  const v: unknown = (s.promise as { v?: unknown } | undefined)?.v;
  return typeof v === "number" && v > 1;
};

export function mayPromise(s: SimState, winter: number): boolean {
  return !fromLater(s) && promiseOf(s, winter)?.state !== HOLDING;
}

export function applyPromiseCommand(s: SimState, cmd: PromiseCommand): void {
  if (!isWinter(cmd.winter) || !isInt(cmd.kind, 0, KINDS.length - 1) || !mayPromise(s, cmd.winter)) return;
  const tries = Math.min(TRIES_MAX, (promiseOf(s, cmd.winter)?.tries ?? 0) + 1);
  s.promise = { v: 1, winter: cmd.winter, kind: cmd.kind, held: 0, state: HOLDING, tries };
  before.delete(s);
}

function inBar(s: SimState, w: SimWorld): boolean {
  if (s.player.mode !== "inside") return false;
  for (const v of w.features.venues) if (v.id === s.player.venueId) return v.kind === "bar" || v.kind === "club";
  return false;
}

const landedHit = (c: Command): boolean => c.type === "brawl" && c.cmd.a === "landed" && c.cmd.hit;

function broken(kind: PromiseKind, s: SimState, was: Before, commands: readonly Command[], w: SimWorld): boolean {
  switch (kind) {
    case "drink":
      return s.stats.intox > was.intox;
    case "fall":
      return s.record.crashes > was.crashes;
    case "fight":
      return commands.some(landedHit);
    case "spend":
      return s.stats.money < was.money;
    case "drive":
      return s.player.mode === "drive" && (s.drive?.current ?? -1) >= 0;
    case "bar":
      return inBar(s, w);
  }
}

/** Runs last in a step. What happens while the player is passed out is not their doing. */
export function tickPromise(s: SimState, commands: readonly Command[], w: SimWorld, dt: number): void {
  const raw = s.promise;
  const p = raw && raw.state === HOLDING ? promiseOf(s, raw.winter) : null;
  if (!p) return;
  let was = before.get(s);
  if (was && !s.blackout) {
    p.held = Math.min(HELD_MAX, p.held + dt);
    if (broken(KINDS[p.kind], s, was, commands, w)) p.state = BROKEN;
    else if (p.held >= KEPT_S) p.state = KEPT;
  }
  if (!was) before.set(s, (was = { intox: 0, crashes: 0, money: 0 }));
  was.intox = s.stats.intox;
  was.crashes = s.record.crashes;
  was.money = s.stats.money;
}
