import { hash01 } from "../npc/rng";

export const HOUSES = 4;
export const REACH_M = 3.5;
export const STEP_REACH_M = 2.6;
export const KNOCK_S = 5;
export const HIDE_M = 10;
export const ROCKETS = 3;
export const START_H = 14;
export const END_H = 24;
const GRACE_MIN = 180;
const FEE = 40;
const UNSEEN_TIP = 10;
const NEAREST_M = 60;
const FARTHEST_M = 260;
const APART_M = 30;
const CHOICES = 3;

export interface HouseDoor {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

export interface Round {
  day: number;
  delivered: number;
  unseen: number;
  paid: boolean;
}

const metres = (a: HouseDoor, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

export function pickHouses(homes: readonly HouseDoor[], from: { x: number; z: number }, seed: number): HouseDoor[] {
  const left = homes.filter((h) => metres(h, from) >= NEAREST_M && metres(h, from) <= FARTHEST_M);
  const out: HouseDoor[] = [];
  let at = from;
  while (out.length < HOUSES) {
    const near = left.filter((h) => out.every((o) => metres(h, o) >= APART_M)).sort((a, b) => metres(a, at) - metres(b, at));
    if (!near.length) break;
    const next = near[Math.floor(hash01(seed, out.length, 0x9a4) * Math.min(CHOICES, near.length))];
    out.push(next);
    at = next;
  }
  return out;
}

export const isDelivered = (r: Round, house: number): boolean => (r.delivered & (1 << house)) !== 0;

export function deliveredCount(r: Round): number {
  let n = 0;
  for (let i = 0; i < HOUSES; i++) if (isDelivered(r, i)) n++;
  return n;
}

export const pay = (unseen: number): number => FEE + UNSEEN_TIP * Math.min(HOUSES, unseen);

export const gotAway = (metresFromDoor: number): boolean => metresFromDoor >= HIDE_M;

export const newRound = (day: number): Round => ({ day, delivered: 0, unseen: 0, paid: false });

const isCount = (v: unknown, below: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < below;

export function readRound(saved: unknown): Round | null {
  if (typeof saved !== "object" || saved === null) return null;
  const { day, delivered, unseen, paid } = saved as Partial<Record<keyof Round, unknown>>;
  if (!isCount(day, Number.MAX_SAFE_INTEGER) || !isCount(delivered, 1 << HOUSES) || !isCount(unseen, HOUSES + 1)) return null;
  return { day, delivered, unseen, paid: paid === true };
}

/** `now` is the shared world's clock in game minutes, so the answer does not depend on today's plan or on the season. */
export function isUnderWay(r: Round | null, now: number): boolean {
  if (!r || r.paid) return false;
  const start = (r.day - 1) * 1440 + START_H * 60;
  return now >= start && now < start + (END_H - START_H) * 60 + GRACE_MIN;
}

/** Before the client is connected its clock shows the character's own day, so a round of the shared world is looked up by the real time. */
export const waitsForSharedClock = (r: Round | null, clockShared: boolean, sharedNow: number): boolean =>
  !!r && !clockShared && sharedNow >= (r.day - 1) * 1440 && sharedNow < r.day * 1440 + GRACE_MIN;

export const LINES = {
  sit: [
    '"Fourteen houses. Fourteen glasses. It would have been rude."',
    '"The reindeer went home at noon. They have a better union."',
    '"I can see the next house. I can see two of it."',
  ],
  start: 'Joulupukki gives you the sack. "The four houses with no candle. Knock and run, nobody may see you."',
  after: ['"Zzz. No thank you. Just a small one."', '"Hyvää joulua." He is not looking at you, but he means it.'],
  unseen: [
    '"Isä! There is a parcel and NOBODY there!"',
    '"He was here! Look, no footprints! Well, some footprints."',
    '"Äiti, he came! He came and we were in the sauna!"',
  ],
  seen: ['"Äiti, Joulupukki is wearing ski boots."', '"You are not Joulupukki. You were in the bar yesterday."', '"He is smaller than on television."'],
  done: (eur: number) => `The sack is empty, except for €${eur} and three rockets with a note: "For New Year. Not indoors."`,
} as const;
