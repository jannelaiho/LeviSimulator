import { drunkAt } from "../achievements/engine";
import { nightOf } from "../coldspot/rules";
import { ITEMS } from "../sim/items";
import { CLUB_CLOSE_H, CLUB_OPEN_H } from "../sim/clubs";
import { season } from "../season";
import type { GuideCtx, GuideEntry, Pos } from "./catalogue";
import { atNight } from "./tipRules";

export interface EveningAim {
  title: string;
  line: string;
  v?: number;
  n?: number;
}

const NIGHT_ENDS_MIN = 6 * 60;
/** game minutes for one more place: about a minute and a half of play to walk there, order and leave */
const PER_PLACE_MIN = 50;
export const CRAWL_MOST = 10;
const CRAWLS = [
  { n: CRAWL_MOST, word: "Ten" },
  { n: 6, word: "Six" },
  { n: 3, word: "Three" },
];

export const minutesLeft = (hour: number): number => (NIGHT_ENDS_MIN - hour * 60 + 1440) % 1440 || 1440;

export function crawlAim(c: GuideCtx): EveningAim | null {
  if (season().christmasEve) return null;
  const v = drunkAt(c.s).length;
  const fits = CRAWLS.find((q) => {
    const more = q.n - v;
    return more > 0 && more * PER_PLACE_MIN <= minutesLeft(c.hour) && more * ITEMS.beer.price <= c.s.stats.money;
  });
  if (!fits) return null;
  return {
    title: `${fits.word} places in one night`,
    line: "A drink in each before 06:00. Water does not count.",
    v,
    n: fits.n,
  };
}

export function nextPlace(c: GuideCtx): Pos | null {
  const been = drunkAt(c.s);
  const p = c.s.player;
  const shut = c.hour >= CLUB_CLOSE_H && c.hour < CLUB_OPEN_H;
  let best: Pos | null = null;
  let bestM = Infinity;
  for (const v of c.world.features.venues) {
    if ((v.kind !== "bar" && v.kind !== "restaurant" && (v.kind !== "club" || shut)) || been.includes(v.id)) continue;
    const m = Math.hypot(v.door[0] - p.x, v.door[1] - p.z);
    if (m < bestM) (bestM = m), (best = { x: v.door[0], z: v.door[1] });
  }
  return best;
}

export type Tonight = EveningAim & Pos & Pick<GuideEntry, "id" | "name" | "icon">;

/** What the player never did first, and another one first each time `turn` goes on. */
export function inTurn(entries: readonly GuideEntry[], turn: number, c: GuideCtx): GuideEntry[] {
  const first = turn % entries.length || 0;
  const turned = [...entries.slice(first), ...entries.slice(0, first)];
  const did = (e: GuideEntry): boolean => !!e.done?.(c);
  return [...turned.filter((q) => !did(q)), ...turned.filter(did)];
}

/** One thing that can still be done tonight, or null by day: what the player never did first, and another one first each night. */
export function pickTonight(entries: readonly GuideEntry[], c: GuideCtx, posOf: (e: GuideEntry) => Pos | null): Tonight | null {
  if (!atNight(c.hour)) return null;
  const all = entries.filter((e) => e.evening && e.begun?.(c) !== false);
  for (const e of inTurn(all, nightOf(c.s.time), c)) {
    const aim = e.evening?.(c);
    const p = aim && posOf(e);
    if (p) return { ...aim, x: p.x, z: p.z, id: e.id, name: e.name, icon: e.icon };
  }
  return null;
}
