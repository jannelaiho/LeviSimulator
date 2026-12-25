import type { SceneId } from "./scenes";

/** Eighths of a bar in a round: eight bars of four quarters, and a bar to argue in. */
export const ROUND = 72;
export const EIGHTH_S = 0.21;

export type Note = readonly [start: number, midi: number];

function melody(): Note[] {
  const tune = [
    [69, 2],
    [72, 1],
    [71, 1],
    [69, 2],
    [64, 2],
    [69, 1],
    [71, 1],
    [72, 1],
    [74, 1],
    [76, 4],
    [77, 2],
    [76, 1],
    [74, 1],
    [72, 2],
    [74, 2],
    [71, 2],
    [68, 2],
    [64, 4],
    [69, 2],
    [72, 1],
    [71, 1],
    [69, 2],
    [64, 2],
    [69, 1],
    [71, 1],
    [72, 1],
    [74, 1],
    [76, 2],
    [81, 2],
    [79, 1],
    [77, 1],
    [76, 1],
    [74, 1],
    [72, 2],
    [71, 2],
    [69, 2],
    [76, 2],
    [69, 4],
  ];
  const out: Note[] = [];
  let at = 0;
  for (const [midi, long] of tune) {
    out.push([at, midi]);
    at += long;
  }
  return out;
}

const AM = [57, 60, 64];
const DM = [57, 62, 65];
const E7 = [56, 62, 64];
const BARS = [AM, AM, DM, E7, AM, AM, E7, AM];
const ROOTS = [45, 45, 38, 40, 45, 45, 40, 45];

export const PARTS: Partial<Record<SceneId, { sound: number; notes: readonly Note[]; tempo: number; late: number }>> = {
  savelpolku: { sound: 2, notes: melody(), tempo: 1.07, late: 3 },
  sointutie: { sound: 1, notes: BARS.flatMap((c, b) => [2, 6].flatMap((e) => c.map((m): Note => [b * 8 + e, m]))), tempo: 0.9, late: 11 },
  nuottitie: {
    sound: 0,
    notes: ROOTS.flatMap((r, b): Note[] => [
      [b * 8, r],
      [b * 8 + 4, r - 5],
    ]),
    tempo: 0.8,
    late: 26,
  },
};

/** Eighths since the start of the day. Apart, each keeps a time of their own; together, all three keep the same. */
export function eighthsAt(seconds: number, part: { tempo: number; late: number }, together: boolean): number {
  return together ? seconds / EIGHTH_S : (seconds * part.tempo) / EIGHTH_S + part.late;
}

/** Whether a note that starts `start` into the round begins after `from` and by `to`. */
export function begins(start: number, from: number, to: number): boolean {
  const next = Math.floor((from - start) / ROUND) * ROUND + ROUND + start;
  return next <= to;
}
