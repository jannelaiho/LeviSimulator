import type { BoardDef } from "./boards";
import { boardOf } from "./boards";
import type { BeatenOf, BeatenReply } from "./proto";
import type { CharScores } from "./store";

export type Seen = CharScores["seen"];

export interface Beaten {
  /** where the last known place is kept, in `seen` */
  key: string;
  def?: BoardDef;
  piste?: string;
  /** the last place the player was told, if any */
  was?: number;
  rank: number;
  nick: string;
  value: number;
  mine: number;
  run?: string;
}

export const pisteKey = (piste: string): string => `ghost:${piste}`;

export interface BeatenHost {
  skip: (nick: string) => boolean;
  /** the player has already done better than `value` */
  retaken: (b: Beaten) => boolean;
  hasPiste: (piste: string) => boolean;
}

function closest(o: BeatenOf, newer: number, skip: BeatenHost["skip"]): BeatenOf["by"][number] | null {
  let best: BeatenOf["by"][number] | null = null;
  for (const b of o.by.slice(0, newer)) if (!skip(b[0]) && (!best || Math.abs(b[1] - o.v) < Math.abs(best[1] - o.v))) best = b;
  return best;
}

/** Sorts the server's answer into what to tell, the most painful first, and places to remember without a word. */
export function findBeaten(r: BeatenReply, seen: Seen, h: BeatenHost): { tell: Beaten[]; quiet: [key: string, rank: number][] } {
  const tell: Beaten[] = [];
  const quiet: [string, number][] = [];
  const look = (key: string, o: BeatenOf, what: Pick<Beaten, "def" | "piste">, may: boolean): void => {
    const was = seen[key]?.a;
    const by = may ? closest(o, was ? Math.max(0, o.r - was) : o.by.length, h.skip) : null;
    const b = by && { key, ...what, was, rank: o.r, nick: by[0], value: by[1], mine: o.v, run: by[2] };
    if (b && !h.retaken(b)) tell.push(b);
    else quiet.push([key, o.r]);
  };
  for (const [id, o] of Object.entries(r.boards)) {
    const def = boardOf(id);
    if (def) look(id, o, { def }, !def.quiet);
  }
  for (const [piste, o] of Object.entries(r.pistes)) look(pisteKey(piste), o, { piste }, h.hasPiste(piste));
  tell.sort((a, b) => Number(b.was === 1) - Number(a.was === 1) || Number(!!b.piste) - Number(!!a.piste) || a.rank - b.rank);
  return { tell, quiet };
}

/** Remembers the places just told, except where the player has moved since they were asked for. */
export function markTold(seen: Seen, told: readonly Beaten[]): void {
  for (const b of told) {
    const at = (seen[b.key] ??= {});
    if (at.a === b.was) at.a = b.rank;
  }
}
