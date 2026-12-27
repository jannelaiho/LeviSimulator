import { clamp, smooth } from "../math.ts";
import { hash01 } from "../npc/rng";
import { SEED_MAX } from "./limits";
import { SHAPES, type ShapeId } from "./shapes";

export { SEED_MAX };
export const MELT_S = 6;
export const POUR_S = 1.1;
export const SPLASH_S = 0.55;
export const DIP_S = 1.9;
export const GRAB_S = 2.5;
export const HOOK_S = 3.4;
export const READ_S = 10;
export const HANGS_S = 120;
const TURNS = 5;

export interface Cast {
  seed: number;
  /** the friend who casts it, 0 for this player */
  by: number;
  /** seconds in the ladle */
  melt: number;
  /** seconds since it was tipped out, below 0 while it is still in the ladle */
  out: number;
}

export const melted = (c: Cast): number => smooth(clamp((c.melt - 1) / (MELT_S - 1), 0, 1));
export const isReady = (c: Cast): boolean => c.out < 0 && c.melt >= MELT_S;
export const isBusy = (c: Cast): boolean => c.out < HOOK_S;
export const isRead = (c: Cast): boolean => c.out >= READ_S;

/** The thread unwinds: how far the lump still has to turn before its shadow makes sense. */
export function turnLeft(out: number): number {
  const k = clamp((out - HOOK_S) / (READ_S - 0.8 - HOOK_S), 0, 1);
  return TURNS * 2 * Math.PI * (1 - k) ** 2.4;
}

const LINES: Record<ShapeId, readonly string[]> = {
  reindeer: [
    "A reindeer. It will stand on the road, and you will be the one who waits.",
    "Antlers. Somebody you overtake in March will remember you.",
    "A reindeer, and it looks pleased. Hide your carrots.",
  ],
  fish: [
    "A pike. You will sit by a hole in the ice for hours and call it sport.",
    "A fish. The one that got away grows ten centimetres every time you tell it.",
    "A fish. Check the net, not the phone.",
  ],
  key: ["A key. You will find the right cabin on the second try.", "A key. Look in the other glove.", "A key. A car will be left open. Leave it be."],
  froth: [
    "Froth means money. It does not say whose.",
    "All bubbles. That is money, or a very long night in the hot tub.",
    "Froth. You will be rich until the bar opens.",
  ],
  bottle: [
    "A bottle. Your jacket will spend a night at the bar without you.",
    "A bottle. You will sing karaoke, and it will be filmed.",
    "A bottle. Buy the second round, never the fifth.",
  ],
  gondola: [
    "A gondola. It will stop halfway, and the stranger will have egg sandwiches.",
    "A gondola. This year you will go up more often than you fall down.",
    "A gondola. Your glove rides on without you.",
  ],
  heart: ["A heart. Or a potato. You will know by the weekend.", "A heart. Say moi to somebody in the lift queue.", "A heart. It is the sauna, it always was."],
  fell: [
    "The fell. You will go up for the view and stand inside a cloud.",
    "The fell, flag and all. Go up early, before the tracks.",
    "A mountain. It is only 531 metres, but your knees will argue.",
  ],
  star: [
    "A star. The best northern lights come on the night you go to bed early.",
    "A star. Look up more. Not while skiing.",
    "A star. Fifteen minutes of fame, all on a webcam.",
  ],
  boot: [
    "A ski boot. One size too small, and you will say it is fine.",
    "A boot. You will walk home, and it will be further than you think.",
    "A boot. The buckle opens on the steepest bit.",
  ],
  skis: [
    "Skis, crossed. One of yours goes down the hill before you do.",
    "Two skis. Wax them once and tell everybody.",
    "Crossed skis. You will meet a snow cannon up close.",
  ],
};

const SHAPE_IDS = Object.keys(SHAPES) as ShapeId[];
const pickBy = <T>(list: readonly T[], seed: number, salt: number): T => list[Math.floor(hash01(seed, salt, 0x71) * list.length)];

export const shapeOf = (seed: number): ShapeId => pickBy(SHAPE_IDS, seed, 1);
export const fortuneOf = (seed: number): string => pickBy(LINES[shapeOf(seed)], seed, 2);

/** A seed whose lump looks like none of `seen`. */
export function freshSeed(seen: readonly ShapeId[], random: () => number): number {
  let seed = 0;
  for (let i = 0; i < 40; i++) {
    seed = Math.floor(random() * SEED_MAX);
    if (!seen.includes(shapeOf(seed))) break;
  }
  return seed;
}

export const HOST = {
  name: "Tin-Tuula",
  invite: ["New Year's tin! Melt one and see what comes.", "Come and cast your year. The bucket is cold enough."],
  melt: "Hold it over the fire. The horseshoe goes first at the edges.",
  ready: "That is ready. In one go, and don't lean over it.",
  again: "The first one was the real one. But go on.",
  hang: "Now wait until it stops.",
  skis: "Skis off first. I have seen how that ends.",
  hands: "Empty your hands first, the ladle needs one.",
  keep: "Take it with you. The year's first one is the one that counts.",
  shelf: "It goes on your cabin shelf. The year's first one is the one that counts.",
  recall: "I remember yours.",
} as const;
