/**
 * (cards) Trade-ups. Pure functions, no DOM: the album runs them, and the odds simulation (node) runs the same code.
 *
 *   up     5 spare copies of one rarity -> 1 card of the next rarity you don't own yet (legendary can't go up)
 *   down   10 spare uncommons -> 1 common you don't own yet (offered only while commons are missing)
 *
 * A spare copy is a plain-finish (base) copy beyond the one you keep: every card always keeps at least one copy,
 * and special-finish copies (holo and up) never count as spare. The oldest serials go first.
 * The new card is picked evenly among the missing ones of the target rarity and rolls a finish at the normal odds,
 * without pity: trading moves no pity counter.
 */
import { rollFinish, type Rarity } from "./odds";
import type { Copy } from "./store";

export interface TradeDef {
  from: Rarity;
  to: Rarity;
  need: number;
}
/** index = trade id */
export const TRADES: readonly TradeDef[] = [
  { from: 0, to: 1, need: 5 },
  { from: 1, to: 2, need: 5 },
  { from: 2, to: 3, need: 5 },
  { from: 3, to: 4, need: 5 },
  { from: 1, to: 0, need: 10 },
];

/** what a trade reads and writes: the copies by card id, and the serial counter */
export interface TradeCol {
  c: Record<string, Copy[]>;
  pulls: number;
}

/** The spare copies of these cards, oldest serial first: [card id, serial]. */
export function spareCopies(c: Record<string, Copy[]>, pool: readonly string[]): [string, number][] {
  const out: [string, number][] = [];
  for (const id of pool) {
    const copies = c[id];
    if (!copies || copies.length < 2) continue;
    const plain = copies.filter((x) => x[1] === 0).sort((a, b) => a[0] - b[0]);
    const n = Math.min(plain.length, copies.length - 1); // keep one copy (a special one if there is one)
    for (let k = 0; k < n; k++) out.push([id, plain[k][0]]);
  }
  return out.sort((a, b) => a[1] - b[1]);
}

export interface TradeOption {
  t: number;
  def: TradeDef;
  spare: number;
  missing: number;
}

/** The trades possible right now (enough spares, and something missing to get). byRarity = card ids per rarity. */
export function tradeOptions(c: Record<string, Copy[]>, byRarity: readonly (readonly string[])[]): TradeOption[] {
  const out: TradeOption[] = [];
  const spare = new Map<number, number>();
  TRADES.forEach((def, t) => {
    if (!spare.has(def.from)) spare.set(def.from, spareCopies(c, byRarity[def.from]).length);
    const s = spare.get(def.from)!;
    if (s < def.need) return;
    const missing = byRarity[def.to].reduce((a, id) => a + (c[id]?.length ? 0 : 1), 0);
    if (missing) out.push({ t, def, spare: s, missing });
  });
  return out;
}

export interface TradeResult {
  id: string;
  rarity: Rarity;
  finish: number;
  /** the copies given away: [card id, serial] */
  gave: [string, number][];
}

/**
 * Do trade `t` on `col` in memory, all at once: the spares go and the new card comes in the same step, so one save
 * writes both. Returns null (and changes nothing) if the trade isn't possible.
 */
export function doTrade(rng: () => number, col: TradeCol, t: number, byRarity: readonly (readonly string[])[], day: number): TradeResult | null {
  const def = TRADES[t];
  if (!def) return null;
  const spares = spareCopies(col.c, byRarity[def.from]);
  const pool = byRarity[def.to].filter((id) => !col.c[id]?.length);
  if (spares.length < def.need || !pool.length) return null;
  const gave = spares.slice(0, def.need);
  const id = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
  const finish = rollFinish(rng);
  for (const [cid, serial] of gave) {
    const copies = col.c[cid];
    copies.splice(
      copies.findIndex((x) => x[0] === serial),
      1,
    );
  }
  (col.c[id] ??= []).push([++col.pulls, finish, day]);
  return { id, rarity: def.to, finish, gave };
}
