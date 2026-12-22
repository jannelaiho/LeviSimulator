import { cleanNick } from "../net/protocol";
import { REINDEER_TINTS, reindeerTintOf } from "../npc/beast/tints";
import { rand } from "../sim/state";
import type { SimState } from "../sim/types";
import { MARKS } from "./earmark";
import type { PrizeDeerCommand, PrizeDeerState } from "./simTypes";

const FUN_WIN = 25;
const FUN_NAME = 10;

export const cleanDeerName = cleanNick;

const within = (v: unknown, count: number): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < count ? v : 0);

export function cleanPrizeDeer(s: SimState): void {
  if (s.prizeDeer === undefined) return;
  const raw: unknown = s.prizeDeer;
  if (!raw || typeof raw !== "object") {
    delete s.prizeDeer;
    return;
  }
  const d = raw as Partial<Record<keyof PrizeDeerState, unknown>>;
  s.prizeDeer = { ...d, v: 1, name: cleanDeerName(d.name) || null, tint: within(d.tint, REINDEER_TINTS), mark: within(d.mark, MARKS) };
}

export function applyPrizeDeerCommand(s: SimState, c: PrizeDeerCommand): void {
  if (c.a === "win") {
    if (s.prizeDeer) return;
    s.prizeDeer = { v: 1, name: null, tint: reindeerTintOf(rand(s)), mark: Math.floor(rand(s) * MARKS) };
    s.stats.fun += FUN_WIN;
    return;
  }
  const name = cleanDeerName(c.name);
  if (!s.prizeDeer || !name) return;
  if (!s.prizeDeer.name) s.stats.fun += FUN_NAME;
  s.prizeDeer.name = name;
}
