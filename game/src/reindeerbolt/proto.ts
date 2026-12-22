import type { Bolter } from "./sim";

export const BOLT_QID = "bolt";

const MAX_DAY = 1e7;
const MAX_CENTISECS = 360_000;
const FIELD_CM = 20_000;
const MRAD = 6284;
const PACK_PANICS = 1000;
const MAX_PANICS = 99;

const LIMITS: Record<string, readonly (readonly [number, number])[]> = {
  prog: [
    [0, MAX_DAY - 1],
    [0, MAX_CENTISECS],
    [-FIELD_CM, FIELD_CM],
    [-FIELD_CM, FIELD_CM],
    [0, MRAD],
    [0, 2000],
    [0, MRAD],
    [0, (MAX_PANICS + 1) * PACK_PANICS - 1],
  ],
  done: [
    [0, MAX_DAY - 1],
    [0, MAX_CENTISECS],
    [0, 1e7],
    [0, MAX_PANICS],
  ],
};

/**
 * On the quest relay: the deer as its keeper has it, and the news that it is caught.
 *   prog [day, centisecs into the bolt, s cm, l cm, heading mrad, speed cm/s, loop mrad, panics * 1000 + panic centisecs * 2 + jink]
 *   done [day, centisecs into the bolt, id of the player who drove it most (0 nobody), panics]
 */
export function validBolt(op: string, d: readonly unknown[]): d is number[] {
  const limits = Object.hasOwn(LIMITS, op) ? LIMITS[op] : null;
  if (!limits || d.length !== limits.length) return false;
  return limits.every(([lo, hi], i) => Number.isInteger(d[i]) && (d[i] as number) >= lo && (d[i] as number) <= hi);
}

const TAU = Math.PI * 2;
const mrad = (a: number): number => Math.round((((a % TAU) + TAU) % TAU) * 1000);
const cm = (m: number): number => Math.round(m * 100);
export const packPanics = (n: number): number => Math.min(MAX_PANICS, n);

export const encodeDeer = (day: number, centisecs: number, b: Bolter): number[] => [
  day,
  centisecs,
  cm(b.s),
  cm(b.l),
  mrad(b.dir),
  cm(b.v),
  mrad(b.loop),
  packPanics(b.panics) * PACK_PANICS + cm(b.panicT) * 2 + (b.jink > 0 ? 1 : 0),
];

export function decodeDeer(d: readonly number[], b: Bolter): void {
  b.age = d[1] / 100;
  b.s = d[2] / 100;
  b.l = d[3] / 100;
  b.dir = d[4] / 1000;
  b.v = d[5] / 100;
  b.loop = d[6] / 1000;
  const p = d[7] % PACK_PANICS;
  b.panics = Math.floor(d[7] / PACK_PANICS);
  b.panicT = (p >> 1) / 100;
  b.jink = p & 1 ? 1 : -1;
}
