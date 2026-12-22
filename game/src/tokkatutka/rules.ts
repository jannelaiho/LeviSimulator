import { dist2 } from "../sim/dist";
import type { Board } from "./board";
import { KNOWN, pressLine, SAID } from "./lines";
import { doubted, remembered } from "./trust";
import type { Told } from "./wire";

const VILLAGE_M = 600;

export interface Pressed {
  line: string;
  lies: number;
  told: Told | null;
}

/** `x`, `z` is where the reindeer stand, or the vehicle when there are none. */
export function pressed(board: Board, lies: number, real: boolean, x: number, z: number): Pressed {
  if (real && board.known(x, z)) return { line: KNOWN, lies, told: null };
  // the same animals win trust back only once
  const again = real && board.saidTruly(x, z);
  if (again && doubted(lies)) return { line: SAID, lies, told: null };
  const after = again ? lies : remembered(lies, real);
  return { line: pressLine(real, lies, after), lies: after, told: { x, z, ageS: 0, real, doubted: doubted(real ? lies : after) } };
}

/** Both lists hold x, z pairs. */
export function tellVillage(board: Board, x: number, z: number, warned: number[], called: number[]): void {
  warned.length = 0;
  called.length = 0;
  for (const w of board.all) {
    if (dist2(w.x - x, w.z - z) >= VILLAGE_M) continue;
    if (!w.doubted) warned.push(w.x, w.z);
    if (w.real) called.push(w.x, w.z);
  }
}
