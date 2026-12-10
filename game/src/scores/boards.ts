/**
 * Registry of leaderboards. One entry per board; any system may add its own boards here (mark the line
 * with your tag). The leaderboard system owns everything else in this folder.
 */
import { ACHIEVEMENTS_ENABLED } from "../flags";
import { JOIN_ENABLED } from "../flags";
import { DAILY_ENABLED } from "../flags";

export interface BoardDef {
  id: string;
  title: string;
  unit: string;
  best: "max" | "min";
  min: number;
  max: number;
  digits?: number;
  group: string;
  how?: string;
  quiet?: boolean;
}

export const BOARDS: BoardDef[] = [
  {
    id: "ski.speed",
    group: "Skiing",
    title: "Top speed on skis",
    unit: "km/h",
    best: "max",
    min: 20,
    max: 230,
    digits: 1,
    how: "Downhill skis, straight down a black run.",
  },
  {
    id: "ski.jump",
    group: "Skiing",
    title: "Longest jump landed",
    unit: "m",
    best: "max",
    min: 3,
    max: 300,
    digits: 1,
    how: "Downhill skis, take-off to landing. Ski away clean.",
  },
  {
    id: "ski.trick",
    group: "Skiing",
    title: "Best single trick",
    unit: "pts",
    best: "max",
    min: 20,
    max: 3000,
    how: "One trick on skis. Flips and spins add up.",
  },
  {
    id: "ski.slalom",
    group: "Skiing",
    title: "Slalom, fastest run",
    unit: "s",
    best: "min",
    min: 12,
    max: 300,
    digits: 2,
    how: "The slalom happening on the front slope.",
  },
  {
    id: "ski.bigair",
    group: "Skiing",
    title: "Big Air, judges' total",
    unit: "/30",
    best: "max",
    min: 1,
    max: 30,
    digits: 1,
    how: "The Big Air happening: three judges, your best jump.",
  },
  {
    id: "ski.xc",
    group: "Skiing",
    title: "Cross-country time trial",
    unit: "time",
    best: "min",
    min: 60,
    max: 3600,
    digits: 1,
    how: "The cross-country time trial: out to the turn and back.",
  },
  {
    id: "hunt.moose",
    group: "Hunting & fishing",
    title: "Biggest moose",
    unit: "kg",
    best: "max",
    min: 80,
    max: 760,
    digits: 1,
    how: "Moose permit from Erä-Pöllö, with a hunting party.",
  },
  {
    id: "hunt.bear",
    group: "Hunting & fishing",
    title: "Biggest bear (self-defence)",
    unit: "kg",
    best: "max",
    min: 50,
    max: 400,
    digits: 1,
    how: "There is no bear permit. Counts only if it charged first.",
  },
  {
    id: "hunt.fur",
    group: "Hunting & fishing",
    title: "Heaviest hare or fox",
    unit: "kg",
    best: "max",
    min: 1,
    max: 15,
    digits: 2,
    how: "Hunting card and day permit. Take the catch with E.",
  },
  {
    id: "hunt.bird",
    group: "Hunting & fishing",
    title: "Heaviest game bird",
    unit: "kg",
    best: "max",
    min: 0.3,
    max: 7,
    digits: 2,
    how: "Capercaillie or ptarmigan, with a licence.",
  },
  {
    id: "fish.big",
    group: "Hunting & fishing",
    title: "Biggest fish through the ice",
    unit: "kg",
    best: "max",
    min: 0.05,
    max: 12,
    digits: 2,
    how: "Ice fishing at the hut on the lake.",
  },
  {
    id: "town.derby",
    group: "Village",
    title: "Reindeer derby, fastest heat",
    unit: "s",
    best: "min",
    min: 20,
    max: 100,
    digits: 2,
    how: "The reindeer derby happening: two laps, every marker.",
  },
  { id: "town.karaoke", group: "Village", title: "Karaoke score", unit: "pts", best: "max", min: 1, max: 1000, how: "Karaoke night: one song, on the beat." },
  {
    id: "town.conga",
    group: "Village",
    title: "Longest conga line led",
    unit: "people",
    best: "max",
    min: 3,
    max: 40,
    how: "Start a conga (hold Y), count who follows.",
  },
  {
    id: "town.crawl",
    group: "Village",
    title: "Bar crawl, bars in one night",
    unit: "bars",
    best: "max",
    min: 2,
    max: 60,
    how: "Different bars with a drink, 06:00 to 06:00.",
  },
  { id: "town.fun", group: "Village", title: "Best day out", unit: "fun", best: "max", min: 25, max: 20000, how: "All the fun you had, 06:00 to 06:00." },
  {
    id: "town.reindeer",
    group: "Village",
    title: "Longest reindeer ride",
    unit: "m",
    best: "max",
    min: 50,
    max: 20000,
    how: "Ride a reindeer (E next to one). Metres before you get off or get thrown.",
  },
  {
    id: "sled.speed",
    group: "Sled hill",
    title: "Sled hill speed trap",
    unit: "km/h",
    best: "max",
    min: 5,
    max: 120,
    digits: 1,
    how: "Kelkkamäki east of Lastenmaa: a toboggan or tube from the top of a lane, through the speed check.",
  },
  {
    id: "sled.dist",
    group: "Sled hill",
    title: "Longest sled run-out",
    unit: "m",
    best: "max",
    min: 1,
    max: 70,
    digits: 1,
    how: "From the speed check to a clean stop, still on the sled.",
  },
  {
    id: "town.snowball",
    group: "Village",
    title: "Snowball fight, most hits in a match",
    unit: "hits",
    best: "max",
    min: 1,
    max: 200,
    how: "Lumisota at the village square (E at the LUMISOTA sign).",
  },
  {
    id: "town.snowman",
    group: "Village",
    title: "Tallest snowman built",
    unit: "m",
    best: "max",
    min: 0.5,
    max: 3,
    digits: 2,
    how: "Hold E on open snow: base, middle, head. Walk the base along to make it bigger.",
  },
  ...(JOIN_ENABLED
    ? [
        {
          id: "event.torch",
          group: "Village",
          title: "Torchlight descent, time in formation",
          unit: "%",
          best: "max",
          min: 1,
          max: 100,
          how: "Take a torch at the top before the descent starts and stay in the line.",
        } satisfies BoardDef,
      ]
    : []),
  {
    id: "tours.husky",
    group: "Tours",
    title: "Husky safari, fastest lap",
    unit: "time",
    best: "min",
    min: 45,
    max: 900,
    digits: 1,
    how: 'Husky safari: the forest loop, "Hike!" to the line.',
  },
  {
    id: "tours.safari",
    group: "Tours",
    title: "Snowmobile safari, convoy score",
    unit: "/100",
    best: "max",
    min: 1,
    max: 100,
    how: "Snowmobile safari: stay in line behind the guide.",
  },
  {
    id: "tours.reindeer",
    group: "Tours",
    title: "Reindeer farm, herd fed",
    unit: "s",
    best: "min",
    min: 5,
    max: 600,
    digits: 1,
    how: "Reindeer farm: feed all five. Walk, don't run.",
  },
  {
    id: "tours.aurora",
    group: "Tours",
    title: "Aurora hunt, best photo",
    unit: "/100",
    best: "max",
    min: 8,
    max: 100,
    how: "Aurora hunt: phone camera at the north sky.",
  },
  ...(ACHIEVEMENTS_ENABLED
    ? [
        {
          id: "achv.points",
          group: "Achievements",
          title: "Achievement points",
          unit: "pts",
          best: "max",
          min: 1,
          max: 5000,
          quiet: true,
          how: "Points from achievement tiers.",
        } satisfies BoardDef,
      ]
    : []),
  ...(DAILY_ENABLED && ACHIEVEMENTS_ENABLED
    ? [
        {
          id: "daily.streak",
          group: "Achievements",
          title: "Daily challenge streak",
          unit: "days",
          best: "max",
          min: 1,
          max: 3650,
          quiet: true,
          how: "Days in a row with all three daily challenges done.",
        } satisfies BoardDef,
      ]
    : []),
];

let byId: Map<string, BoardDef> | null = null;
export function boardOf(id: unknown): BoardDef | null {
  if (typeof id !== "string") return null;
  if (!byId || byId.size !== BOARDS.length) byId = new Map(BOARDS.map((b) => [b.id, b]));
  return byId.get(id) ?? null;
}
