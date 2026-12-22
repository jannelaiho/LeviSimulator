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

/** Slows the village cars at believed warnings and calls a herd to the nearest true one. */
export function tellVillage(board: Board, x: number, z: number, warned: number[], called: { on: boolean; x: number; z: number }): void {
  warned.length = 0;
  called.on = false;
  let nearest = VILLAGE_M;
  for (const w of board.all) {
    const d = dist2(w.x - x, w.z - z);
    if (d >= VILLAGE_M) continue;
    if (!w.doubted) warned.push(w.x, w.z);
    if (!w.real || d >= nearest) continue;
    nearest = d;
    called.on = true;
    called.x = w.x;
    called.z = w.z;
  }
}
