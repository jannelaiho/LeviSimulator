import { hash01 } from "../npc/rng";

export const HOUSES = 4;
export const REACH_M = 3.5;
export const STEP_REACH_M = 2.6;
export const KNOCK_S = 5;
export const HIDE_M = 10;
export const ROCKETS = 3;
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
  id: string;
  delivered: number;
  unseen: number;
  paid: boolean;
}

const metres = (a: HouseDoor, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Homes for today's parcels, in an order that makes a sensible walk. */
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

export const saveRound = (r: Round): string => [r.id, r.delivered, r.unseen, r.paid ? 1 : 0].join("|");

export function loadRound(text: string): Round | null {
  const [id, delivered, unseen, paid] = text.split("|");
  const mask = Number(delivered);
  const count = Number(unseen);
  if (!id || !Number.isInteger(mask) || mask < 0 || mask >= 1 << HOUSES) return null;
  if (!Number.isInteger(count) || count < 0 || count > HOUSES) return null;
  return { id, delivered: mask, unseen: count, paid: paid === "1" };
}

export const LINES = {
  sit: [
    '"Fourteen houses. Fourteen glasses. It would have been rude."',
    '"The reindeer went home at noon. They have a better union."',
    '"I can see the next house. I can see two of it."',
  ],
  start: 'Joulupukki gives you the sack. "Four left, the houses with no candle lit. Knock and run. Nobody may see who brings them."',
  after: ['"Zzz. No thank you. Just a small one."', '"Hyvää joulua." He is not looking at you, but he means it.'],
  unseen: [
    '"Isä! There is a parcel and NOBODY there!"',
    '"He was here! Look, no footprints! Well, some footprints."',
    '"Äiti, he came! He came and we were in the sauna!"',
  ],
  seen: ['"Äiti, Joulupukki is wearing ski boots."', '"You are not Joulupukki. You were in the bar yesterday."', '"He is smaller than on television."'],
  done: (eur: number) => `The sack is empty, except for €${eur} and three rockets with a note: "For New Year. Not indoors."`,
} as const;
