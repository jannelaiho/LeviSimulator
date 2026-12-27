import { keptTin, tinLine } from "../newyeartin/kept";
import type { SimState } from "../sim/types";
import { FINDS, type FindId, NETTED } from "./finds";
import { findsOf } from "./rules";

/** What the action at the shelf is called, or null for a shelf with nothing on it. */
export function shelfTitle(s: SimState): string | null {
  const have = findsOf(s).length;
  if (have) return `Look at the finds (${have} of ${NETTED.length})`;
  return keptTin(s) ? "Look at your New Year's tin" : null;
}

export interface ShelfThing {
  line: string;
  find: FindId | null;
}

/** The thing after the one at `at`, finds first in their own order and a kept New Year's tin last. */
export function nextOnShelf(s: SimState, at: number): { at: number; thing: ShelfThing } | null {
  const finds = FINDS.filter((f) => findsOf(s).includes(f.id));
  const tin = keptTin(s);
  const things = finds.length + (tin ? 1 : 0);
  if (!things) return null;
  const next = (at + 1) % things;
  const f = finds[next];
  return { at: next, thing: f ? { line: f.line, find: f.id } : { line: tinLine(tin!), find: null } };
}
