import type { QuestData, WireState } from "../net/protocol";
import { MODES } from "../net/protocol";

/**
 * Reindeer warnings between drivers, on the quest relay with questId "tokkatutka". Old clients ignore the id and old
 * servers relay it unchecked:
 *   mark [xCm, zCm, 0, bits]     the sender, who is driving, has just sounded the horn at reindeer
 *   prog [xCm, zCm, ageS, bits]  the same for somebody who has just come in
 *   join []                      a player who has just come in asks for the warnings of the others
 *   done [id, doubted 0/1]       the sender's bell rang for a warning of player `id`
 * Versions with a button of its own could also warn of nothing (bits without REAL) and lose their trust (DOUBTED).
 */
export const TOKKA_QID = "tokkatutka";
export const LIFE_S = 3600;
const REAL = 1;
const DOUBTED = 2;
const DRIVE = MODES.indexOf("drive");
const HONK_REACH_CM = 15_000;
const MAX_CM = 1_000_000;

export interface Told {
  x: number;
  z: number;
  ageS: number;
  real: boolean;
  doubted: boolean;
}

export const encodeTold = (w: Told): number[] => [
  Math.round(w.x * 100),
  Math.round(w.z * 100),
  Math.min(LIFE_S, Math.max(0, Math.round(w.ageS))),
  (w.real ? REAL : 0) | (w.doubted ? DOUBTED : 0),
];

const whole = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

export function decodeTold(data: readonly unknown[]): Told | null {
  const [x, z, age, bits] = data;
  if (data.length !== 4 || !whole(x, -MAX_CM, MAX_CM) || !whole(z, -MAX_CM, MAX_CM)) return null;
  if (!whole(age, 0, LIFE_S) || !whole(bits, 0, REAL | DOUBTED)) return null;
  return { x: x / 100, z: z / 100, ageS: age, real: (bits & REAL) !== 0, doubted: (bits & DOUBTED) !== 0 };
}

export function validTokka(op: string, d: QuestData, s: WireState | null): boolean {
  if (op === "join") return d.length === 0;
  if (op === "done") return d.length === 2 && whole(d[0], 1, 1e7) && whole(d[1], 0, 1);
  if (!s || !decodeTold(d)) return false;
  if (op === "prog") return true;
  if (op !== "mark" || d[2] !== 0 || s[11] || s[4] !== DRIVE || s[9] <= 0) return false;
  return Math.hypot((d[0] as number) - s[0], (d[1] as number) - s[2]) <= HONK_REACH_CM;
}
