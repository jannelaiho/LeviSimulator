/**
 * (scores) Registry of leaderboards. One entry per board; any system may add its own boards here (mark the line
 * with your tag). The leaderboard system owns everything else in this folder.
 */
import { ACHIEVEMENTS_ENABLED } from "../achievements/flag"; // (rc) the achv.points board follows the achievements switch

export interface BoardDef {
  /** stable id, also the server key: lowercase letters, digits and dots, e.g. "hunt.biggest" */
  id: string;
  /** shown as the table title */
  title: string;
  /** unit shown after the value, e.g. "kg", "km/h", "s" */
  unit: string;
  /** "max": bigger is better (speed, weight). "min": smaller is better (race times). */
  best: "max" | "min";
  /** sanity limits: values outside are ignored by the client and rejected by the server */
  min: number;
  max: number;
  /** decimals to show */
  digits?: number;
  /** group heading in the UI, e.g. "Skiing", "Hunting", "Tours", "Nightlife" */
  group: string;
  /** (scores) optional: one line under the table on how to get on it ("Legal kills only: permit + hunting party.") */
  how?: string;
  /** (cards) no toasts for this board (personal bests, #1 / top-10 news): its own UI shows the numbers. Chat news stays. */
  quiet?: boolean;
}

export const BOARDS: BoardDef[] = [
  // ---- (scores) Skiing. speed / jump / trick come from the state watcher (src/scores/watch.ts), the rest from the events
  { id: "ski.speed", group: "Skiing", title: "Top speed on skis", unit: "km/h", best: "max", min: 20, max: 230, digits: 1, how: "Downhill skis, on the snow, held for half a second. Tuck and point it down a black run." },
  { id: "ski.jump", group: "Skiing", title: "Longest jump landed", unit: "m", best: "max", min: 3, max: 300, digits: 1, how: "Take-off to touchdown on downhill skis. Only counts if you ski away from it." },
  { id: "ski.trick", group: "Skiing", title: "Best single trick", unit: "pts", best: "max", min: 20, max: 3000, how: "One clean trick on skis. Flips and spins add up; Dutch courage multiplies." },
  { id: "ski.slalom", group: "Skiing", title: "Slalom, fastest run", unit: "s", best: "min", min: 12, max: 300, digits: 2, how: "The slalom happening on the front slope: all gates, sober enough for the jury." },
  { id: "ski.bigair", group: "Skiing", title: "Big Air, judges' total", unit: "/30", best: "max", min: 1, max: 30, digits: 1, how: "The Big Air happening: your best jump, as seen by three judges of varying mercy." },
  { id: "ski.xc", group: "Skiing", title: "Cross-country time trial", unit: "time", best: "min", min: 60, max: 3600, digits: 1, how: "The cross-country time trial: out to the turn and back, with or without Pappa Pertti." },
  // ---- (scores) Hunting & fishing: legal kills only (src/player/hunting.ts), weights per animal (src/npc/gameWeight.ts)
  { id: "hunt.moose", group: "Hunting & fishing", title: "Biggest moose", unit: "kg", best: "max", min: 80, max: 760, digits: 1, how: "Legal kills only: a moose permit share from Erä-Pöllö and a hunting party around you." },
  { id: "hunt.bear", group: "Hunting & fishing", title: "Biggest bear (self-defence)", unit: "kg", best: "max", min: 50, max: 400, digits: 1, how: "There is no bear permit. It only counts if the bear charged first. Good luck." },
  { id: "hunt.fur", group: "Hunting & fishing", title: "Heaviest hare or fox", unit: "kg", best: "max", min: 1, max: 15, digits: 2, how: "Legal kills only: hunting card + day permit. Weighed when you take the carcass (E)." },
  { id: "hunt.bird", group: "Hunting & fishing", title: "Heaviest game bird", unit: "kg", best: "max", min: 0.3, max: 7, digits: 2, how: "Capercaillie or ptarmigan, legally, with a licence. Weighed when you take it (E)." },
  { id: "fish.big", group: "Hunting & fishing", title: "Biggest fish through the ice", unit: "kg", best: "max", min: 0.05, max: 12, digits: 2, how: "Ice fishing at the hut on the lake. Pilkki-Pekka weighs everything, twice." },
  // ---- (scores) Village: happenings (src/events/rules.ts), conga (src/sim/conga.ts), the night itself (watcher)
  { id: "town.derby", group: "Village", title: "Reindeer derby, fastest heat", unit: "s", best: "min", min: 20, max: 100, digits: 2, how: "The reindeer derby happening: two laps, every marker, one opinionated reindeer." },
  { id: "town.karaoke", group: "Village", title: "Karaoke score", unit: "pts", best: "max", min: 1, max: 1000, how: "Karaoke night: one song, on the beat, in front of people." },
  { id: "town.conga", group: "Village", title: "Longest conga line led", unit: "people", best: "max", min: 3, max: 40, how: "Start a conga (emote wheel) and count the people behind you at its longest." },
  { id: "town.crawl", group: "Village", title: "Bar crawl, bars in one night", unit: "bars", best: "max", min: 2, max: 60, how: "Different venues you had a drink in between 06:00 and 06:00. Counted at dawn. Pace yourself." },
  { id: "town.fun", group: "Village", title: "Best day out", unit: "fun", best: "max", min: 25, max: 20000, how: "All the fun you earned between 06:00 and 06:00, whatever you call fun. Counted at dawn." },
  // ---- (tours) day trips from the safari base (src/tours): reported when a tour ends
  { id: "tours.husky", group: "Tours", title: "Husky safari, fastest lap", unit: "time", best: "min", min: 45, max: 900, digits: 1, how: "Drive the dog team round the forest loop. The clock runs from \"Hike!\" to the line, also while you lie in the snow." }, // (tours)
  { id: "tours.safari", group: "Tours", title: "Snowmobile safari, convoy score", unit: "/100", best: "max", min: 1, max: 100, how: "Share of the ride spent in line behind the guide, minus every telling-off. Overtaking Jorma is expensive." }, // (tours)
  { id: "tours.reindeer", group: "Tours", title: "Reindeer farm, herd fed", unit: "s", best: "min", min: 5, max: 600, digits: 1, how: "After the sleigh ride: lichen from the trough to all five reindeer. Walk. Running at reindeer sends them away." }, // (tours)
  { id: "tours.aurora", group: "Tours", title: "Aurora hunt, best photo", unit: "/100", best: "max", min: 8, max: 100, how: "On the aurora hunt, photograph the northern lights with the phone camera: strong aurora, lens to the north sky." }, // (tours)
  // ---- (cards) the bufo card album (src/cards): reported when a pack has been opened
  { id: "cards.distinct", group: "Bufo cards", title: "Bufo cards collected", unit: "cards", best: "max", min: 1, max: 2000, quiet: true, how: "Different bufo cards in your album (phone: Bufo Album). Packs come from events, records, new places, hidden packs and the shop." }, // (cards)
  { id: "cards.score", group: "Bufo cards", title: "Bufo collection score", unit: "pts", best: "max", min: 1, max: 20000, quiet: true, how: "Each different card counts once: rarity (1, 2, 5, 12 or 30 points) times its best finish (holo x1.5 up to signed x3)." }, // (cards)
  // ---- (achv) achievements (src/achievements): reported when a tier is earned; quiet: the achievement toast says it already
  // (rc) only while achievements are switched on: with ACHIEVEMENTS_ENABLED false the board does not exist (app list, watcher, worker)
  ...(ACHIEVEMENTS_ENABLED
    ? [{ id: "achv.points", group: "Achievements", title: "Achievement points", unit: "pts", best: "max", min: 1, max: 5000, quiet: true, how: "Every achievement tier earns points: 5 for the easy ones, up to 25 for gold and the hidden ones (phone: Achievements)." } satisfies BoardDef] // (achv)
    : []),
];

/** (scores) lookup by id (built on first use, so boards appended above by other systems are included) */
let byId: Map<string, BoardDef> | null = null;
export function boardOf(id: unknown): BoardDef | null {
  if (typeof id !== "string") return null;
  if (!byId || byId.size !== BOARDS.length) byId = new Map(BOARDS.map((b) => [b.id, b]));
  return byId.get(id) ?? null;
}

