export const DAY_TOP = 5;
export const DAY_GHOSTS = 4;
export const DAY_RUNS_FAST = 6;
export const DAY_RUNS_NEW = 8;
export const DAY_ROWS_MAX = 2000;
export const DAY_KEEP_DAYS = 14;

export type DayRow = [place: number, nick: string, score: number, mine: 0 | 1];
export type DayGhost = [nick: string, time: number, run: string];

export interface DayReply {
  day: number;
  id: string;
  n: number;
  me: { place: number; score: number } | null;
  rows: DayRow[];
  ghosts: DayGhost[];
}
