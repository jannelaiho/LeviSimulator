import type { Path } from "../events/path";
import type { Pt } from "../types";

export const ELVES = 4;
export const ELF_MPS = 1.1;
const WALK_S = 20;
const WAVE_S = 8;
const APART_S = 7;
const APART_M = (APART_S / (WALK_S + WAVE_S)) * WALK_S * ELF_MPS;
const LOOK_M = 1.2;

export interface ElfStep {
  x: number;
  z: number;
  yaw: number;
  walking: boolean;
}

const here = [0, 0, 0, 0];
const ahead = [0, 0, 0, 0];

/** Where elf `i` is after `seconds` of real time: a stretch along the loop, then a wave to the middle of the square. */
export function elfStep(loop: Path, seconds: number, i: number, middle: Pt, out: ElfStep): ElfStep {
  const turns = (seconds + i * APART_S) / (WALK_S + WAVE_S);
  const walked = Math.min(1, (turns % 1) * (1 + WAVE_S / WALK_S));
  const along = (Math.floor(turns) + walked) * WALK_S * ELF_MPS + i * (loop.total / ELVES - APART_M);
  loop.at(along % loop.total, here);
  loop.at((along + LOOK_M) % loop.total, ahead);
  out.x = here[0];
  out.z = here[1];
  out.walking = walked < 1;
  const toX = out.walking ? ahead[0] : middle[0];
  const toZ = out.walking ? ahead[1] : middle[1];
  out.yaw = Math.atan2(out.x - toX, out.z - toZ);
  return out;
}
