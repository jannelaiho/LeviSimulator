import { placedList } from "../features/place";
import type { MenuEntry } from "../sim/items";

export interface CounterExtra {
  rows(sub: string): MenuEntry[];
  pick(e: MenuEntry): boolean;
}

const extras = placedList<CounterExtra>();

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
