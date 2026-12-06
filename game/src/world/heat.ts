/**
 * (things) Heat sources in the world: fire baskets, fire circles, kotas, laavus, a lit grill, a hot tub.
 *
 * One registry any feature can add to (registerHeat). Plain data, no three.js: the sim reads it
 * (src/things/sim.ts tickThings: coat chill, XC sweat chill, wet clothes, the singe gag). Positions come from
 * deterministic world placement, so every client has the same list. What is *lit right now* is either the time of
 * day (`hours`) or local, per-player state (a grill you lit, a log you fed: src/things/sim.ts, local only).
 *
 * Call from anywhere:
 *   import { registerHeat } from "../world/heat";
 *   registerHeat({ id: "basket:123:456", kind: "basket", x, z, r: 3.5, power: 1 });
 */

import { THINGS_ENABLED } from "../flags";

export type HeatKind = "basket" | "firepit" | "kota" | "laavu" | "grill" | "tub" | "heater";

export interface HeatSource {
  /** stable id (same on all clients): kind + rounded position is fine */
  id: string;
  kind: HeatKind;
  x: number;
  z: number;
  /** radius (m) where the warmth fades to 0 */
  r: number;
  /** 0..~2: warmth at the centre (1 = a fire basket) */
  power: number;
  /** burning between these game hours [from, to) (wraps past midnight); absent = always */
  hours?: [number, number];
  /** only burns when something local lit it (grills): see src/things/sim.ts */
  manual?: boolean;
  /** an open flame you can singe yourself on (not a hot tub) */
  flame?: boolean;
}

const list: HeatSource[] = [];
const ids = new Set<string>();
/** 32 m grid of indices for quick lookups */
const CELL = 32;
const grid = new Map<number, number[]>();
const key = (i: number, j: number) => j * 100003 + i;

export function registerHeat(h: HeatSource): void {
  if (!THINGS_ENABLED) return; // (things) flag off: the registry stays empty
  if (ids.has(h.id) || !Number.isFinite(h.x) || !Number.isFinite(h.z)) return;
  ids.add(h.id);
  const n = list.push(h) - 1;
  const i0 = Math.floor((h.x - h.r) / CELL),
    i1 = Math.floor((h.x + h.r) / CELL);
  const j0 = Math.floor((h.z - h.r) / CELL),
    j1 = Math.floor((h.z + h.r) / CELL);
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const k = key(i, j);
      const l = grid.get(k);
      if (l) l.push(n);
      else grid.set(k, [n]);
    }
}

export const heatSources = (): readonly HeatSource[] => list;

export function burningAt(h: HeatSource, hour: number): boolean {
  if (!h.hours) return true;
  const [a, b] = h.hours;
  const t = ((hour % 24) + 24) % 24;
  return a <= b ? t >= a && t < b : t >= a || t < b;
}

export interface HeatHit {
  /** summed warmth 0..~2 at the point */
  heat: number;
  /** the nearest burning source and how far its centre is */
  near: HeatSource | null;
  dist: number;
}
const HIT: HeatHit = { heat: 0, near: null, dist: Infinity };

/**
 * Warmth at (x, z) at this game hour. `boost(id)` = local multiplier for a source (fed log, lit grill: 0 = not lit).
 * Falloff: smooth (1 - d/r)^2 * power. Returns a shared object (copy what you keep).
 */
export function heatAt(x: number, z: number, hour: number, boost?: (h: HeatSource) => number): HeatHit {
  HIT.heat = 0;
  HIT.near = null;
  HIT.dist = Infinity;
  const l = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!l) return HIT;
  for (const n of l) {
    const h = list[n];
    let k = h.manual ? 0 : burningAt(h, hour) ? 1 : 0;
    const b = boost ? boost(h) : 0;
    if (b > k) k = b;
    if (!k) continue;
    const r = h.r * (k > 1 ? 1 + (k - 1) * 0.5 : 1);
    const d = Math.hypot(h.x - x, h.z - z);
    if (d >= r) continue;
    const f = 1 - d / r;
    HIT.heat += h.power * k * f * f;
    if (d < HIT.dist) {
      HIT.dist = d;
      HIT.near = h;
    }
  }
  return HIT;
}

/** Nearest registered source (lit or not) within r of (x, z), optionally of some kinds. */
export function heatNear(x: number, z: number, r: number, kinds?: HeatKind[]): HeatSource | null {
  let best: HeatSource | null = null,
    bd = r;
  const i0 = Math.floor((x - r) / CELL),
    i1 = Math.floor((x + r) / CELL);
  const j0 = Math.floor((z - r) / CELL),
    j1 = Math.floor((z + r) / CELL);
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const l = grid.get(key(i, j));
      if (l)
        for (const n of l) {
          const h = list[n];
          if (kinds && !kinds.includes(h.kind)) continue;
          const d = Math.hypot(h.x - x, h.z - z);
          if (d < bd) {
            bd = d;
            best = h;
          }
        }
    }
  return best;
}

/** tests / hot reload */
export function clearHeat(): void {
  list.length = 0;
  ids.clear();
  grid.clear();
}
