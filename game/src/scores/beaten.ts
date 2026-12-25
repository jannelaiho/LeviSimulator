import type { BoardDef } from "./boards";
import { boardOf } from "./boards";
import type { BeatenOf, BeatenReply } from "./proto";
import type { Ahead } from "./store";

type By = BeatenOf["by"][number];

export interface Beaten {
  /** the board's id, or `pisteKey` */
  key: string;
  def?: BoardDef;
  piste?: string;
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

/**
 * Who has passed the player. The server only knows when each made their best, so somebody who was ahead already and did
 * better still is told apart by the names kept from last time; without those, a newer result has to do.
 */
function passed(o: BeatenOf, last: Ahead | undefined): By[] {
  if (!last) return o.by.filter((b) => b[2]);
  const known = new Set(last.by);
  return o.by.filter((b) => !known.has(b[0]) && (b[2] || last.v !== o.v));
}

const now = (o: BeatenOf): Ahead => ({ v: o.v, by: o.by.map((b) => b[0]) });

/** What to tell, a list for each table and the most painful table first, and who is ahead on each now. In a list the nearest comes first: the one easiest to catch. */
export function findBeaten(r: BeatenReply, last: Record<string, Ahead>, h: BeatenHost): { tell: Beaten[][]; ahead: Record<string, Ahead> } {
  const tell: Beaten[][] = [];
  const ahead: Record<string, Ahead> = {};
  const look = (key: string, o: BeatenOf, what: Pick<Beaten, "def" | "piste">, may: boolean): void => {
    ahead[key] = now(o);
    if (!may) return;
    const by = passed(o, last[key])
      .filter((b) => !h.skip(b[0]))
      .map((b): Beaten => ({ key, ...what, rank: o.r, nick: b[0], value: b[1], mine: o.v, run: b[3] }))
      .filter((b) => !h.retaken(b));
    if (by.length) tell.push(by);
  };
  for (const [id, o] of Object.entries(r.boards)) {
    const def = boardOf(id);
    if (def) look(id, o, { def }, !def.quiet);
  }
  for (const [piste, o] of Object.entries(r.pistes)) look(pisteKey(piste), o, { piste }, h.hasPiste(piste));
  const wasFirst = (b: Beaten): number => Number(last[b.key]?.by.length === 0);
  tell.sort(([a], [b]) => wasFirst(b) - wasFirst(a) || Number(!!b.piste) - Number(!!a.piste) || a.rank - b.rank);
  return { tell, ahead };
}
