import { isInt } from "../net/checks.ts";
import { fortuneOf } from "./cast";
import type { SimState } from "../sim/types";
import { SEED_MAX } from "./limits.ts";

export interface TinState {
  v: 1;
  /** the year the winter began in (season/winter.ts) */
  winter: number;
  seed: number;
}

export interface TinCommand {
  winter: number;
  seed: number;
}

const isWinter = (v: unknown): v is number => isInt(v, 2000, 9999);

/** Read from the save as it is, so a damaged entry counts as none. */
export function keptTin(s: SimState): TinState | null {
  const t: Partial<TinState> | undefined = s.tin;
  return t && typeof t === "object" && isWinter(t.winter) && isInt(t.seed, 0, SEED_MAX) ? (t as TinState) : null;
}

/** A lump cast under a date moved by hand is kept only where the game runs on the player's own machine. */
export const keepsUnderDate = (moved: boolean, host: string | undefined): boolean => !moved || host === "localhost" || host === "127.0.0.1";

/** An entry written by a newer game is left for that game. */
const fromLater = (s: SimState): boolean => {
  const v: unknown = (s.tin as { v?: unknown } | undefined)?.v;
  return typeof v === "number" && v > 1;
};

/** The first lump of a winter is the one that is kept; a later winter's first takes its place. */
export function wouldKeepTin(s: SimState, cmd: TinCommand): boolean {
  if (!isWinter(cmd.winter) || !isInt(cmd.seed, 0, SEED_MAX) || fromLater(s)) return false;
  const kept = keptTin(s);
  return !kept || kept.winter < cmd.winter;
}

export function applyTinCommand(s: SimState, cmd: TinCommand): void {
  if (wouldKeepTin(s, cmd)) s.tin = { v: 1, winter: cmd.winter, seed: cmd.seed };
}

/** New Year's tin tells the year that begins in the middle of its winter. */
export const tinLine = (t: TinState): string => `Your tin for ${t.winter + 1}. ${fortuneOf(t.seed)}`;

/** For a cabin guest: 0 for no lump, so that a missing number means the same. */
export function tinToWire(s: SimState): number {
  const t = keptTin(s);
  return t ? t.seed + 1 : 0;
}

export const tinFromWire = (v: unknown): number => (isInt(v, 1, SEED_MAX + 1) ? v : 0);

const TOKEN = /^tin(\d{1,8})$/;
export const tinToken = (wire: number): string => `tin${wire}`;

/** The seed in a shelf's list of things, or null. */
export function seedOfToken(word: string): number | null {
  const m = TOKEN.exec(word);
  const wire = m ? tinFromWire(Number(m[1])) : 0;
  return wire ? wire - 1 : null;
}
