/**
 * Rows a feature adds to a counter's menu, and the picks it handles itself, so a feature file can sell at a counter
 * without main.ts constructing or calling it. main.ts runs these after its own systems' rows and before the till.
 */
import type { MenuEntry } from "../sim/items";

export interface CounterExtra {
  /** extra rows for the counter whose subtitle is `sub` (for example "rental counter") */
  rows(sub: string): MenuEntry[];
  /** true when this extra handled the pick, so nothing else charges for it */
  pick(e: MenuEntry): boolean;
}

const extras: CounterExtra[] = [];

export function addCounterExtra(x: CounterExtra): () => void {
  extras.push(x);
  return () => {
    const i = extras.indexOf(x);
    if (i >= 0) extras.splice(i, 1);
  };
}

export function withCounterExtras(sub: string, rows: MenuEntry[]): MenuEntry[] {
  if (!extras.length) return rows;
  const out = [...rows];
  for (const x of extras) out.push(...x.rows(sub));
  return out;
}

export function pickCounterExtra(e: MenuEntry): boolean {
  for (const x of extras) if (x.pick(e)) return true;
  return false;
}
