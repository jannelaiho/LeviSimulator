import { TIME_SCALE } from "../sim/timeScale";

export interface Turn {
  /** Whose turn it is, from 0. */
  n: number;
  /** Real seconds since that turn began. */
  t: number;
}

/** The turn that is on at `now` in a contest that began at `start`, both in game minutes, when one begins `every` real seconds. */
export function turnAt(now: number, start: number, every: number, out: Turn): Turn {
  const since = (now - start) / TIME_SCALE;
  out.n = Math.floor(since / every);
  out.t = since - out.n * every;
  return out;
}
