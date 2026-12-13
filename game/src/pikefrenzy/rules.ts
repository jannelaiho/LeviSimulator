/**
 * Rules of the giant pike frenzy: on some days a rumour of a giant pike in the frozen lake runs for a while. Everyone
 * in the room sees the same window (it is a pure function of the shared world clock), and the first to land the pike
 * wins; the rest keep a very big fish. Plain numbers, no three.js, so a Node test can run it.
 */
import { hash01 } from "../npc/rng";

/** minutes of the world clock the rumour runs (a world minute is a real second): time to walk out and reel a big fish in */
export const FRENZY_MIN = 300;
/** the first day with a frenzy, and the share of later days that have one */
export const FIRST_DAY = 2;
export const DAY_ODDS = 0.45;
/** the rumour starts between these minutes of the day (09:00 to 13:00) */
const START_FROM = 9 * 60;
const START_SPAN = 240;
/** the chance that a strike during the frenzy is the giant pike */
export const GIANT_ODDS = 0.22;
/** the giant pike's weight in kg: well past the lake record of 13.7 */
export const GIANT_KG: [number, number] = [14.5, 19.5];
export const PRIZE_EURO = 400;
export const PRIZE_FUN = 40;
/** seconds a claim waits for a rival's claim before it counts */
export const HOLD_S = 1.6;
/** the alert fires only this many minutes into a window, so a reload or clock jump mid-window stays quiet */
export const ALERT_MIN = 30;

const SEED = 0x91c3;

export interface Window {
  day: number;
  start: number;
  end: number;
}

/** The frenzy running at world minute `t` (Day 1 00:00 = 0, the room's shared day), or null. */
export function windowAt(t: number): Window | null {
  const day = Math.floor(t / 1440) + 1;
  if (day < FIRST_DAY || hash01(day, SEED) >= DAY_ODDS) return null;
  const start = (day - 1) * 1440 + START_FROM + Math.floor(hash01(day, SEED, 1) * START_SPAN);
  return t >= start && t < start + FRENZY_MIN ? { day, start, end: start + FRENZY_MIN } : null;
}

export const giantKg = (r: number): number => Math.round((GIANT_KG[0] + (GIANT_KG[1] - GIANT_KG[0]) * r) * 100) / 100;

/**
 * Who landed the pike first. A player claims the day's pike when they land it; if a rival's claim reaches them before
 * HOLD_S has passed, the lower player id wins on every screen. A claim that arrives after the winner has been paid is
 * too late, which is the one gap of a room with no referee (the rival keeps a big fish).
 */
export class Claims {
  private winner = new Map<number, number>();
  private mine = new Map<number, number>();

  /** The claim on `day` was not announced until now: its hold starts again. */
  rehold(day: number, now: number): void {
    if (this.mine.has(day)) this.mine.set(day, now);
  }

  /** I landed the pike on `day`. True when my claim stands for now; false when somebody has it already. */
  land(day: number, self: number, now: number): boolean {
    if (this.winner.has(day) || this.mine.has(day)) return false;
    this.mine.set(day, now);
    return true;
  }

  /** a rival's claim: the lower id keeps the day. True when it took the day from my pending claim or from nobody. */
  heard(day: number, id: number, self: number): boolean {
    if (id === self) return false;
    const at = this.winner.get(day);
    if (at !== undefined && at <= id) return false;
    if (this.mine.has(day) && self < id) return false;
    this.mine.delete(day);
    this.winner.set(day, id);
    return true;
  }

  /** My claim on `day` is settled and I am paid: true once, HOLD_S after the landing, if no rival beat it. */
  settle(day: number, now: number): boolean {
    const t = this.mine.get(day);
    if (t === undefined || now - t < HOLD_S) return false;
    this.mine.delete(day);
    this.winner.set(day, -1);
    return true;
  }

  /** whether somebody (or I) have won `day` */
  decided(day: number): boolean {
    return this.winner.has(day) || this.mine.has(day);
  }

  /** the winner's id, -1 for me, or 0 while nobody has won */
  winnerOf(day: number): number {
    return this.winner.get(day) ?? 0;
  }
}
