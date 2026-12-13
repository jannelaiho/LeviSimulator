/**
 * The avanto dare: the sauna-goers dare the player into the ice hole and the last one still in wins. Pure rules,
 * no three.js. The rivals' limits are drawn from the sim RNG state when the dare starts, so one state always gives
 * the same dare; the win itself reaches the sim as the "avantoWin" act. Cold forces everyone out at MAX_STAY.
 */
import { hash01 } from "../npc/rng";

export const MAX_STAY = 45;
/** the player counts as out when they stray this far from where they went in (metres) */
export const STRAY = 2.2;
export const RIVALS = ["Veikko", "Pirjo", "Matti"] as const;

export interface Dare {
  t: number;
  /** seconds each rival lasts */
  limits: number[];
  x: number;
  z: number;
}

/** Rival limits: 9 to 47 s. The cold cut-off is 45 s, so a rival can outlast it and the dare can be lost. */
export function startDare(seed: number, x: number, z: number): Dare {
  return { t: 0, limits: RIVALS.map((_, i) => 9 + hash01(seed, i + 1, 77) * 38), x, z };
}

/** Rivals still in the water. */
export function rivalsIn(d: Dare): number {
  let n = 0;
  for (const l of d.limits) if (d.t < l) n++;
  return n;
}

/** The rival who climbed out last (the one the player has to beat). */
export function lastRival(d: Dare): { name: string; at: number } {
  let k = 0;
  for (let i = 1; i < d.limits.length; i++) if (d.limits[i] > d.limits[k]) k = i;
  return { name: RIVALS[k], at: d.limits[k] };
}

/** Whether staying `t` seconds (capped by the cold) beats every rival. */
export function wins(d: Dare, t: number): boolean {
  return Math.min(t, MAX_STAY) > lastRival(d).at;
}

/** The prompt line while the dare runs. */
export function darePrompt(d: Dare): string {
  const n = rivalsIn(d);
  const who = n === 0 ? "You are the last one in" : n === 1 ? "One Finn still in" : `${n} Finns still in`;
  return `🧊 ${Math.floor(d.t)} s · ${who} · <b>E</b>: Climb out`;
}
