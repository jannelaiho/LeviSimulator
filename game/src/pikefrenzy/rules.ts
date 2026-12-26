import { hash01 } from "../npc/rng";

export const WON_KEY = "levi.pike.won";
/** in the save, beside the money: the room and the room's day of the last pike paid online */
export const ROOM_WON_KEY = "levi.pike.room";
export const FRENZY_MIN = 300;
export const FIRST_DAY = 2;
export const DAY_ODDS = 0.45;
const START_FROM = 9 * 60;
const START_SPAN = 240;
export const GIANT_ODDS = 0.22;
export const GIANT_KG: [number, number] = [14.5, 19.5];
export const PRIZE_EURO = 400;
export const PRIZE_FUN = 40;
export const HOLD_S = 1.6;
export const ALERT_MIN = 30;
export const REMIND_S = 20;
export const SAVE_AGAIN_S = 20;
/** real seconds after the frenzy in which a claim made at its very end is still answered: the hold, a slow line and clocks that differ */
export const SETTLE_S = 10;

const SEED = 0x91c3;

export interface Window {
  day: number;
  start: number;
  end: number;
}

export function windowAt(t: number): Window | null {
  const day = Math.floor(t / 1440) + 1;
  if (day < FIRST_DAY || hash01(day, SEED) >= DAY_ODDS) return null;
  const start = (day - 1) * 1440 + START_FROM + Math.floor(hash01(day, SEED, 1) * START_SPAN);
  return t >= start && t < start + FRENZY_MIN ? { day, start, end: start + FRENZY_MIN } : null;
}

export const giantKg = (r: number): number => Math.round((GIANT_KG[0] + (GIANT_KG[1] - GIANT_KG[0]) * r) * 100) / 100;

const MINE = -1;

export class Claims {
  private winner = new Map<number, number>();
  private mine = new Map<number, number>();

  rehold(day: number, now: number): void {
    if (this.mine.has(day)) this.mine.set(day, now);
  }

  land(day: number, self: number, now: number): boolean {
    if (this.winner.has(day) || this.mine.has(day)) return false;
    this.mine.set(day, now);
    return true;
  }

  /** settled: the sender has already won, which beats any claim still on hold, whoever has the lower id */
  heard(day: number, id: number, self: number, settled = false): boolean {
    if (id === self) return false;
    const at = this.winner.get(day);
    if (settled) {
      if (at === MINE) return false;
      const news = at === undefined;
      this.mine.delete(day);
      this.winner.set(day, id);
      return news;
    }
    if (at !== undefined && at <= id) return false;
    if (this.mine.has(day) && self < id) return false;
    this.mine.delete(day);
    this.winner.set(day, id);
    return true;
  }

  settle(day: number, now: number): boolean {
    const t = this.mine.get(day);
    if (t === undefined || now - t < HOLD_S) return false;
    this.mine.delete(day);
    this.winner.set(day, MINE);
    return true;
  }

  /** another room has its own pike, but one player lands only one a day */
  changeRoom(): void {
    for (const [day, id] of this.winner) if (id !== MINE) this.winner.delete(day);
  }

  restore(day: number): void {
    this.mine.delete(day);
    this.winner.set(day, MINE);
  }

  forget(day: number): void {
    this.winner.delete(day);
  }

  won(day: number): boolean {
    return this.winner.get(day) === MINE;
  }

  decided(day: number): boolean {
    return this.winner.has(day) || this.mine.has(day);
  }

  winnerOf(day: number): number {
    return this.winner.get(day) ?? 0;
  }
}
