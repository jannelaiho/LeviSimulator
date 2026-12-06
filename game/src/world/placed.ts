/**
 * (things) Where yard props ended up: src/world/yards.ts reports every placement here (one line in Yards.put), so
 * features can interact with them (src/things: mailboxes, outhouses, woodpiles, grills, shovel piles, leaning skis,
 * kotas, fire pits). Plain data, deterministic (same seeded placement on all clients). No three.js.
 */

import { THINGS_ENABLED } from "../flags";

export interface PlacedProp {
  /** yards.ts item name: "mailboxes", "outhouses", "woodpiles", "grills", "shovelPiles", "leaningSkis", "kotas", "firePits"… */
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** index of the proto variant (firePits: 0 = the lit one) */
  variant: number;
  /** stable id: name + rounded position */
  id: string;
}

const list: PlacedProp[] = [];
const CELL = 24;
const grid = new Map<number, PlacedProp[]>();
const key = (i: number, j: number) => j * 100003 + i;
const listeners: ((p: PlacedProp) => void)[] = [];

export function placedYard(name: string, x: number, y: number, z: number, yaw: number, variant = 0): void {
  if (!THINGS_ENABLED) return; // (things) flag off: inert
  const p: PlacedProp = { name, x, y, z, yaw, variant, id: `${name}:${Math.round(x * 10)}:${Math.round(z * 10)}` };
  list.push(p);
  const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
  const l = grid.get(k);
  if (l) l.push(p);
  else grid.set(k, [p]);
  for (const f of listeners) f(p);
}

/** Every placement so far, then each new one as it comes. */
export function onPlaced(f: (p: PlacedProp) => void): void {
  for (const p of list) f(p);
  listeners.push(f);
}

export const placedList = (): readonly PlacedProp[] => list;

/** Nearest placed prop of these names within r of (x, z). */
export function placedNear(x: number, z: number, r: number, names: readonly string[]): PlacedProp | null {
  let best: PlacedProp | null = null,
    bd = r;
  const i0 = Math.floor((x - r) / CELL),
    i1 = Math.floor((x + r) / CELL);
  const j0 = Math.floor((z - r) / CELL),
    j1 = Math.floor((z + r) / CELL);
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const l = grid.get(key(i, j));
      if (l)
        for (const p of l) {
          if (!names.includes(p.name)) continue;
          const d = Math.hypot(p.x - x, p.z - z);
          if (d < bd) {
            bd = d;
            best = p;
          }
        }
    }
  return best;
}
