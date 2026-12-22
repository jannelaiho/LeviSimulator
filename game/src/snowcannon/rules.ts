import { TIME_SCALE } from "../sim/timeScale";
import type { HeapPlace } from "../world/snowHeaps";

export interface CannonPose {
  x: number;
  z: number;
  yaw: number;
}

export const OPENS_H = 20;
export const CLOSES_H = 5;
export const MORNING_H = 7;
export const KNOCKS = 6;
export const JAM_S = 0.7;
export const PAY = 60;
export const TIP = 30;
export const SLIP_COST = 5;
const EARLY = 0.08;
const LATE = 0.34;
const SEEDLING = 0.08;
const DAY_H = 24;
const SHIFT_H = MORNING_H + DAY_H - OPENS_H;

export const hoursIntoShift = (hour: number): number => (((hour - OPENS_H) % DAY_H) + DAY_H) % DAY_H;
export const onShift = (hour: number): boolean => hoursIntoShift(hour) < SHIFT_H;
export const hiring = (hour: number): boolean => hoursIntoShift(hour) < CLOSES_H + DAY_H - OPENS_H;

export type Knock = "hit" | "slip" | "none";

export class ThawJob {
  hits = 0;
  slips = 0;
  found = false;
  private lastCough = -1;
  private jamUntil = -1;

  constructor(
    readonly sick: number,
    readonly heard: boolean[],
  ) {}

  get thawed(): boolean {
    return this.hits >= KNOCKS;
  }

  listen(i: number): void {
    this.heard[i] = true;
    if (i === this.sick) this.found = true;
  }

  /** `coughs` counts the cannon's coughs, with the fraction telling how long ago the last one began. */
  knock(coughs: number, now: number): Knock {
    if (!this.found || this.thawed || now < this.jamUntil) return "none";
    const cough = Math.floor(coughs + EARLY);
    if (coughs + EARLY - cough > EARLY + LATE) {
      this.jamUntil = now + JAM_S;
      this.slips++;
      return "slip";
    }
    if (cough === this.lastCough) return "none";
    this.lastCough = cough;
    this.hits++;
    return "hit";
  }
}

export const tipFor = (slips: number): number => Math.max(0, TIP - slips * SLIP_COST);

/** Times are real milliseconds, so the heap survives a reload and a change between the own and the shared clock. */
export interface HeapRecord {
  place: HeapPlace;
  cannon: CannonPose;
  made: number;
  ready: number;
  until: number;
  /** When it was last seen in the player's own offline day, which stands still while the game is closed. */
  seenOffline?: number;
}

export const realMs = (gameMinutes: number): number => (gameMinutes / TIME_SCALE) * 1000;

export function newHeap(place: HeapPlace, { x, z, yaw }: CannonPose, hour: number, now: number): HeapRecord {
  const into = hoursIntoShift(hour);
  return { place, cannon: { x, z, yaw }, made: now, ready: now + realMs(Math.max(0, SHIFT_H - into) * 60), until: now + realMs((DAY_H - into) * 60) };
}

export function heapGrown(h: HeapRecord, now: number): number {
  if (now >= h.until) return 0;
  if (now >= h.ready) return 1;
  return SEEDLING + (1 - SEEDLING) * Math.max(0, (now - h.made) / (h.ready - h.made));
}

export function shiftHeap(h: HeapRecord, ms: number): void {
  h.made += ms;
  h.ready += ms;
  h.until += ms;
}

/** A jump of the own clock this big (sleep, a long stay on the title screen) is saved at once, not at the next tick. */
const JUMP_MS = 30_000;

export interface OwnFrame {
  shared: boolean;
  lastShared: boolean;
  newState: boolean;
  /** how far the game clock ran past the real one since the last frame, in real ms, negated */
  drift: number;
}

/** Keeps the heap to the player's own offline day; true when it moved far enough to be saved now. */
export function keepOwnDay(h: HeapRecord, now: number, { shared, lastShared, newState, drift }: OwnFrame): boolean {
  let moved = 0;
  if (!shared && newState) moved = h.seenOffline === undefined ? 0 : now - h.seenOffline;
  else if (!shared && !lastShared) moved = drift;
  shiftHeap(h, moved);
  h.seenOffline = shared ? undefined : now;
  return Math.abs(moved) > JUMP_MS;
}

const finite = (...n: unknown[]): boolean => n.every(Number.isFinite);

export function readHeap(raw: string | null, now: number): HeapRecord | null {
  if (!raw) return null;
  try {
    const h = JSON.parse(raw) as Partial<HeapRecord> | null;
    if (!h?.place || !h.cannon) return null;
    const { place, cannon, made, ready, until } = h as HeapRecord;
    if (!finite(place.x, place.z, place.dx, place.dz, cannon.x, cannon.z, cannon.yaw, made, ready, until)) return null;
    const read: HeapRecord = { place, cannon, made, ready, until };
    if (finite(h.seenOffline)) {
      shiftHeap(read, Math.max(0, now - (h.seenOffline as number)));
      read.seenOffline = now;
    }
    if (now >= read.until || made > ready || read.until - now > realMs(DAY_H * 60)) return null;
    return read;
  } catch {
    return null;
  }
}
