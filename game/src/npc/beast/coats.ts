import { Color } from "three";

/** Colours for the slots a body is painted with: back, flank, pale, face, leg, dark, horn, nose. */
export type Coat = readonly Color[];
export const coat = (...hex: string[]): Coat => hex.map((h) => new Color(h));

export const REINDEER_COATS: readonly Coat[] = [
  coat("#6a5a4d", "#8b7b6c", "#d5cbbb", "#54463c", "#4d4036", "#1d1815", "#a08a68", "#1d1815"),
  coat("#54483f", "#75675b", "#c3b8a8", "#40362f", "#3d332c", "#191512", "#8f7a5c", "#191512"),
  coat("#8a7a69", "#a99a88", "#e2dacb", "#6f5f51", "#665748", "#221c18", "#b39c78", "#221c18"),
  coat("#33291f", "#463a30", "#8a7c6c", "#261f1a", "#251e19", "#120f0d", "#7f6b50", "#120f0d"),
  coat("#d9d3c8", "#e6e1d8", "#f2efe8", "#cfc6b8", "#c9bfb0", "#4a3a33", "#c0ab88", "#b08c80"),
];

export const reindeerCoat = (tint: number): Coat => REINDEER_COATS[Math.max(0, Math.min(REINDEER_COATS.length - 1, tint | 0))];

/** The coats of the named reindeer at the farm, in the order they stand in its herd. */
const FARM_TINTS = [1, 2, 0, 4, 3];
export const farmTint = (i: number): number => FARM_TINTS[i % FARM_TINTS.length];

const RED_NOSE = new Color("#c01818");
/** Santa's and the races' reindeer. */
export const RED_NOSED_COATS: readonly Coat[] = REINDEER_COATS.map((c) => [...c.slice(0, 7), RED_NOSE]);

/** A coat for a new animal from a random 0..1: white and nearly black ones are rare, as in a real herd. */
export const reindeerTintOf = (roll: number): number => [0.42, 0.62, 0.82, 0.93, 1].findIndex((k) => roll < k);
