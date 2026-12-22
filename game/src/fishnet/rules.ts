import { deed } from "../sim/deeds";
import { FISH, putInCooler } from "../sim/minigames";
import type { Fish, FishSpecies } from "../sim/minigamesTypes";
import { deserialize, rand } from "../sim/state";
import type { SimState } from "../sim/types";
import { isFind, NETTED, type FindId } from "./finds";
import type { FishnetCommand, FishnetState, NetItem } from "./simTypes";

const FISH_MIN = 3;
const FISH_MAX = 7;
const FIND_CHANCE = 0.35;
export const DRY_MAX = 3;
const SMALL_FISH_BIAS = 2.6;
const FUN_SET = 3;
const FUN_FISH = 2;
const FUN_FIND = 15;
const FUN_RING = 40;

const NET_WEIGHTS: readonly (readonly [FishSpecies, number])[] = [
  ["siika", 38],
  ["ahven", 27],
  ["made", 18],
  ["hauki", 12],
  ["nieria", 3],
  ["harjus", 2],
];

export type NetPhase = "none" | "waiting" | "ready" | "lifting";

const isDay = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

function isItem(v: unknown): v is NetItem {
  if (!v || typeof v !== "object") return false;
  if ("find" in v) return isFind(v.find);
  if (!("fish" in v) || !v.fish || typeof v.fish !== "object") return false;
  const f = v.fish as Partial<Fish>;
  return typeof f.sp === "string" && Object.hasOwn(FISH, f.sp) && typeof f.kg === "number" && f.kg > 0 && Number.isFinite(f.kg);
}

const FIND_ID = /^[a-z]{1,20}$/;
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const count = (v: unknown): number => (isDay(v) && v > 0 ? v : 0);

export function cleanFishnet(s: SimState): void {
  if (s.fishnet === undefined) return;
  const raw: Partial<Record<keyof FishnetState, unknown>> = s.fishnet && typeof s.fishnet === "object" ? { ...s.fishnet } : {};
  const left = listOf(raw.left).filter(isItem);
  const ids = new Set([...listOf(raw.finds), ...listOf(raw.later)].filter((v): v is string => typeof v === "string" && FIND_ID.test(v)));
  const later = [...ids].filter((id) => !isFind(id));
  // a net already being lifted that holds nothing this version knows is an empty net, not one to roll again
  const emptied = listOf(raw.left).length > 0 && !left.length;
  s.fishnet = {
    v: 1,
    set: isDay(raw.set) && !emptied ? raw.set : null,
    left: left.length ? left : null,
    last: isItem(raw.last) ? raw.last : null,
    pulls: count(raw.pulls),
    lifted: count(raw.lifted),
    dry: count(raw.dry),
    finds: [...ids].filter(isFind),
    ...(later.length ? { later } : {}),
  };
}

export function fishnetOf(s: SimState): FishnetState {
  return (s.fishnet ??= { v: 1, set: null, left: null, last: null, pulls: 0, lifted: 0, dry: 0, finds: [] });
}

const NO_FINDS: readonly FindId[] = [];
/** A room can be laid out from a loaded save before cleanFishnet runs. */
export const findsOf = (s: SimState): readonly FindId[] => (Array.isArray(s.fishnet?.finds) ? s.fishnet.finds : NO_FINDS);

export function netPhase(n: FishnetState | undefined, today: number): NetPhase {
  if (!n) return "none";
  if (n.left) return "lifting";
  if (n.set === null) return "none";
  // a net set further ahead than tomorrow came from a wrong device clock, and must not stay down for ever
  return today > n.set || n.set > today + 1 ? "ready" : "waiting";
}

export const holdsCatch = (phase: NetPhase): boolean => phase === "ready" || phase === "lifting";

export function netLine(save: string | null, today: number): string | null {
  const s = save ? deserialize(save) : null;
  if (!s) return null;
  cleanFishnet(s);
  return holdsCatch(netPhase(s.fishnet, today)) ? "Something is in your net" : null;
}

function netFish(s: SimState): Fish {
  let r = rand(s) * NET_WEIGHTS.reduce((a, [, w]) => a + w, 0);
  const sp = NET_WEIGHTS.find(([, w]) => (r -= w) <= 0)?.[0] ?? "siika";
  const d = FISH[sp];
  return { sp, kg: Math.round((d.min + (d.max - d.min) * rand(s) ** SMALL_FISH_BIAS) * 100) / 100 };
}

function rollCatch(s: SimState, n: FishnetState): NetItem[] {
  const items: NetItem[] = [];
  const fish = FISH_MIN + Math.floor(rand(s) * (FISH_MAX - FISH_MIN + 1));
  for (let i = 0; i < fish; i++) items.push({ fish: netFish(s) });
  const missing = NETTED.filter((id) => !n.finds.includes(id) && !(id === "ring" && n.finds.includes("photo")));
  const due = n.lifted === 0 || n.dry >= DRY_MAX;
  if (missing.length && (rand(s) < FIND_CHANCE || due)) {
    const find = missing[Math.floor(rand(s) * missing.length)];
    items.splice(1 + Math.floor(rand(s) * fish), 0, { find });
    n.dry = 0;
  } else n.dry++;
  return items;
}

function pull(s: SimState, n: FishnetState, today: number): void {
  const phase = netPhase(n, today);
  if (phase === "ready") n.left = rollCatch(s, n);
  else if (phase !== "lifting") return;
  const item = n.left?.shift();
  if (!item) return;
  n.last = item;
  n.pulls++;
  if ("fish" in item) {
    putInCooler(s, item.fish);
    s.stats.fun += FUN_FISH;
  } else {
    if (!n.finds.includes(item.find)) n.finds.push(item.find);
    s.stats.fun += FUN_FIND;
  }
  if (n.left?.length) return;
  n.left = null;
  n.set = null;
  n.lifted++;
  deed(s, "net");
}

export function applyFishnetCommand(s: SimState, c: FishnetCommand): void {
  const n = fishnetOf(s);
  switch (c.a) {
    case "set":
      if (netPhase(n, c.today) !== "none") return;
      n.set = c.today;
      n.last = null;
      s.stats.fun += FUN_SET;
      return;
    case "pull":
      return pull(s, n, c.today);
    case "returnRing": {
      const i = n.finds.indexOf("ring");
      if (i < 0) return;
      n.finds.splice(i, 1);
      if (!n.finds.includes("photo")) n.finds.push("photo");
      s.stats.fun += FUN_RING;
      deed(s, "ring");
      return;
    }
  }
}
