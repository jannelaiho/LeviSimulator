import type { SimState } from "../sim";
import type { loadWorld } from "../world";
type World = Awaited<ReturnType<typeof loadWorld>>;
import type { Places } from "../events/places";
import type { CrimeSpots } from "../player/crimeSpots";
import { AURORA_SLED_EXTRA, TOURS, hourOpen, hoursText, type TourId } from "../../../places/levi/content/tours/defs";
import { xcNet } from "../sim/xcTrack";
import { T as SLED_HILL } from "../sledhill/site";
import { SKIS_KEY } from "../sim/keyNames";
import { BUY_PRICE, RENT_NIGHTS, RENT_PRICE } from "../cabins/catalogue";
import { pointAnchor } from "../place/anchors";
import { season } from "../season";
import { tinMark } from "../newyeartin/castMark";
import { winter } from "../season/winter";
import { promiseOf } from "../promises/sim";
import { lightNight } from "../season/evening";
import { FARE, FLY_FARE } from "../heli/fares";
import { CLOSES_H, lessonsOpen, OPENS_H } from "../jobs/lesson";
import { BASE_PAY, JOB_BOARDS, PAY_PER_KM } from "../jobs/rules";
import { FORT_SLOTS } from "../snowman/fortKeep";
import { workedBar } from "../sim/crime";
import { atNight } from "./tipRules";
import { crawlAim, CRAWL_MOST, type EveningAim, nextPlace } from "./evening";
import { clearedDriveway, deliveryWork, drivewayWork, lessonWork, pressWork, shiftWork, snowyDriveways, type WorkAim } from "./work";
import type { WxLive } from "../weather/state";
import { cardFull, nextStamp, PLACES, stampCount } from "../coffeecard/rules";

export type GroupId = "slopes" | "wild" | "village" | "night" | "players" | "mischief";
export const GROUPS: { id: GroupId; name: string }[] = [
  { id: "slopes", name: "On the slopes" },
  { id: "wild", name: "Out in the wild" },
  { id: "village", name: "In the village" },
  { id: "night", name: "Nightlife" },
  { id: "players", name: "With other players" },
  { id: "mischief", name: "Mischief" },
];

export interface Pos {
  x: number;
  z: number;
  /** metres that count as there, for a person out in the open; a place counts from further off */
  reach?: number;
}

const PLACE_REACH_M = 14;
export function atMark(m: Pos, p: Pos, indoors: boolean): boolean {
  if (m.reach && indoors) return false;
  return Math.hypot(m.x - p.x, m.z - p.z) < (m.reach ?? PLACE_REACH_M);
}

export interface GuideRun extends Pos {
  result: string;
}

export interface GuideCtx {
  s: SimState;
  world: World;
  hour: number;
  places: Places | null;
  tourSpot: (id: TourId) => Pos | null;
  tourDesk: Pos | null;
  ice: Pos | null;
  molkky: Pos | null;
  fightSpot: Pos | null;
  crime: CrimeSpots | null;
  fireworks: Pos | null;
  meet: Pos | null;
  lessons: () => readonly Pos[];
  helipad: () => Pos | null;
  cabins: () => readonly Pos[];
  hut: () => Pos | null;
  dayRun: () => GuideRun | null;
  coldPost: () => Pos | null;
  newsStand: () => Pos | null;
  coldNight: () => boolean;
  weather: () => WxLive["kind"];
  downhillM: () => number;
  crawlBest: () => number;
  online: boolean;
  ach: (id: string) => boolean;
  pb: (board: string) => boolean;
  seen: (id: string) => boolean;
  live: (kind: string) => boolean;
  ls: (key: string) => boolean;
}

export type GuideApp = "tours" | "ski" | "achv" | "scores" | "feed" | "friends" | "map" | "taxi" | "cabins";

export interface GuideEntry {
  id: string;
  group: GroupId;
  icon: string;
  name: string;
  pitch: string;
  /** only for a row without a place of its own: the map and the distance say it for the others */
  where?: string;
  when?: string;
  price?: string;
  how?: string;
  on?: boolean;
  /** its place moves, so the big map's list, which is made once, leaves it out */
  daily?: boolean;
  /** good in the evening and at night: its tip comes before the others then */
  night?: boolean;
  /** here for a few days of the year: its tip comes first, and the Today card names it until it is done */
  passing?: boolean;
  /** paid work, found only by chance: from the second day its tip comes first */
  job?: boolean;
  at?: (c: GuideCtx) => Pos | null;
  open?: (c: GuideCtx) => boolean;
  done?: (c: GuideCtx) => boolean;
  app?: { id: GuideApp; label: string };
  /** shown on its page above everything else */
  picture?: "coffeecard";
  tip?: (c: GuideCtx, dist: string) => string | null;
  /** what the Today card asks for tonight, or null when it cannot be done before the night is over */
  evening?: (c: GuideCtx) => EveningAim | null;
  /** what the Today card offers as paid work, or null when it cannot be done now */
  work?: (c: GuideCtx) => WorkAim | null;
  /** a goal that takes its turn among the evenings only once the player has begun it */
  begun?: (c: GuideCtx) => boolean;
}

const venue = (w: World, re: RegExp, kind?: string): Pos | null => {
  const v = w.features.venues.find((q) => (!kind || q.kind === kind) && re.test(q.name));
  return v ? { x: v.door[0], z: v.door[1] } : null;
};
const venueNear = (c: GuideCtx, kind: string): World["features"]["venues"][number] | null => {
  const [sx, sz] = c.world.stats.square;
  let best: World["features"]["venues"][number] | null = null,
    bd = Infinity;
  for (const v of c.world.features.venues) {
    if (v.kind !== kind || /^(bar|club|restaurant|cafe|hotel|shop|sauna|rental)$/i.test(v.name)) continue;
    const d = Math.hypot(v.door[0] - sx, v.door[1] - sz);
    if (d < bd) (bd = d), (best = v);
  }
  return best;
};
const kindNear = (c: GuideCtx, kind: string): Pos | null => pt(venueNear(c, kind)?.door);
const pt = (p: readonly number[] | null | undefined): Pos | null => (p ? { x: p[0], z: p[1] } : null);
const nearSquare = (c: GuideCtx, spots: readonly Pos[]): Pos | null => {
  const [sx, sz] = c.world.stats.square;
  const far = (p: Pos) => Math.hypot(p.x - sx, p.z - sz);
  return spots.reduce<Pos | null>((best, p) => (best && far(best) <= far(p) ? best : p), null);
};
const jobDoors = (c: GuideCtx): Pos[] =>
  JOB_BOARDS.flatMap((b) => {
    const v = c.world.features.venues.find((q) => q.id === b.venue);
    return v ? [{ x: v.door[0], z: v.door[1] }] : [];
  });
const rental = (c: GuideCtx) => venue(c.world, /./, "rental");
const between = (h: number, a: number, b: number) => (a <= b ? h >= a && h < b : h >= a || h < b);
const tour = (id: TourId, icon: string, pitch: string): GuideEntry =>
  !TOURS[id]
    ? {
        id: `tour.${id}`,
        group: "wild",
        icon,
        name: id,
        pitch,
        at: () => null,
        open: () => false,
        done: () => false,
        on: false,
      }
    : {
        id: `tour.${id}`,
        group: "wild",
        icon,
        name: TOURS[id].name,
        pitch,
        when: `${hoursText(TOURS[id])} · free shuttle from the square`,
        price: `€${TOURS[id].price}`,
        at: (c) => c.tourSpot(id),
        open: (c) => hourOpen(TOURS[id], c.hour),
        done: (c) => !!c.s.tours?.done?.[id] || c.ach(`tour_${id}`),
        app: { id: "tours", label: "Book (Safaris)" },
        tip: (c, d) => `${TOURS[id].name} runs until ${String(TOURS[id].to).padStart(2, "0")}:00. The base is ${d}.`,
      };

const AURORA_SLED_PRICE = (TOURS.aurora?.price ?? 0) + AURORA_SLED_EXTRA;

const exceptChristmasEve = (when: string): string => (season().christmasEve ? "Not on Christmas Eve" : when);

/** metres on skis that make a first run rather than a try of the bindings by the hut */
const FIRST_RUN_M = 300;

export const ENTRIES: GuideEntry[] = [
  {
    id: "ski",
    group: "slopes",
    icon: "⛷",
    name: "Downhill skiing",
    pitch: "Dozens of lifts, one mountain, a great deal of falling over.",
    price: "Skis €30 · lift pass €40 a day",
    how: `${SKIS_KEY} skis on/off · W pole · A/D carve · S plough · Space jump`,
    at: rental,
    done: (c) => c.downhillM() >= FIRST_RUN_M || c.ach("lifts"),
    app: { id: "ski", label: "SkiBuddy delivery" },
  },
  {
    id: "xc",
    group: "slopes",
    icon: "🎿",
    name: "Cross-country (latu)",
    pitch: "Uphill as well.",
    price: "XC skis €20–22",
    how: "Hold W to ski · Space double-pole",
    at: (c) => {
      const k = xcNet(c.world.features).course?.start;
      return k ? { x: k.x, z: k.z } : null;
    },
    done: (c) => c.ach("xc_km") || c.ach("xc_trial"),
  },
  {
    id: "slalom",
    group: "slopes",
    icon: "🚩",
    name: "Slalom race",
    pitch: "€150 for the fastest through the gates, and a reindeer for your first win.",
    when: "Daily 13:00–15:00",
    how: "Ski through the gates",
    at: (c) => pt(c.places?.slalom.office),
    open: (c) => c.live("slalom"),
    done: (c) => c.ach("slalom"),
    tip: (c, d) => (c.live("slalom") ? `The slalom race is on until 15:00. The race office is ${d}.` : null),
  },
  {
    id: "bigair",
    group: "slopes",
    icon: "🛹",
    name: "Big air contest",
    pitch: "Three jumps, three judges, one kicker. Land upright for €200.",
    get when() {
      return exceptChristmasEve("Daily 15:30–17:00");
    },
    how: "In the air: S/W flip, A/D spin",
    at: (c) => pt(c.places?.kicker.table),
    open: (c) => c.live("bigair"),
    done: (c) => c.ach("bigair"),
    tip: (c, d) => (c.live("bigair") ? `Big air is on until 17:00. The judges' table is ${d}.` : null),
  },
  {
    id: "sled",
    group: "slopes",
    icon: "🛷",
    name: "Sled hill (Kelkkamäki)",
    pitch: "Plastic sleds, inner tubes, children who are faster than you.",
    how: "A/D lean · S brake",
    at: () => ({ x: SLED_HILL.x, z: SLED_HILL.z }),
    done: (c) => c.pb("sled.speed") || c.pb("sled.dist") || c.ls("levi.sled.hint"),
    tip: (c, d) => (c.hour >= 9 && c.hour < 21.5 ? `Kelkkamäki, the sled hill, is ${d}. Sleds are free. Dignity is not.` : null),
  },
  {
    id: "dayrun",
    group: "slopes",
    icon: "🏁",
    name: "Run of the day",
    pitch: "One course, one odd rule, one try that counts.",
    when: "New course at midnight, Finnish time",
    how: "E at the start, standing still on your skis · on a kick sled: hold E",
    daily: true,
    at: (c) => c.dayRun(),
    done: (c) => !!c.dayRun()?.result,
  },
  {
    id: "race",
    group: "slopes",
    icon: "🏆",
    name: "Race down a piste",
    pitch: "Challenge whoever is online, or the villagers. They grew up here.",
    where: "The top of any longer piste",
    how: "Skis on, stop at the top · E: call a race, or join one",
    done: (c) => c.ach("race"),
  },
  {
    id: "lesson",
    job: true,
    group: "slopes",
    icon: "🎿",
    name: "Teach a ski class",
    pitch: "Three children copy everything you do. Nobody asked to see your certificate.",
    when: `Daily ${String(OPENS_H).padStart(2, "0")}:00–${CLOSES_H}:00`,
    price: "Pays per class",
    how: "Bring skis · lead them down slowly",
    at: (c) => nearSquare(c, c.lessons()),
    open: (c) => lessonsOpen(c.hour * 60),
    work: lessonWork,
    done: (c) => c.ach("lesson"),
    tip: (c, d) => (lessonsOpen(c.hour * 60) ? `The ski school is short of an instructor. The board is ${d}. Standards are low.` : null),
  },
  tour("husky", "🐕", "Drive your own dog team. Six dogs, one opinion each."),
  tour("safari", "🏍", "A snowmobile convoy to the lean-to. Stay behind Jorma."),
  tour("reindeer", "🦌", "A slow sleigh lap behind Tauno, hot juice in the kota."),
  {
    night: true,
    ...tour("aurora", "🌌", "Wait for the northern lights. Nature guarantees nothing."),
    tip: (c, d) => (between(c.hour, 17, 6) && !lightNight(season().sun) ? `The aurora hunt runs tonight until 06:00. The base is ${d}.` : null),
    evening: (c) =>
      TOURS.aurora && between(c.hour, 17, 5) && !lightNight(season().sun) && c.s.stats.money >= AURORA_SLED_PRICE
        ? { title: TOURS.aurora.name, line: `By snowmobile sled, €${AURORA_SLED_PRICE}. Leaves until 06:00.` }
        : null,
  },
  {
    id: "hunt",
    group: "wild",
    icon: "🦆",
    name: "Hunting",
    pitch: "Licence first, or it is poaching with snow on it.",
    when: "08:00–16:30",
    price: "Card €25 (once) · permit €15 a day · guns from €110",
    how: "Buy at the Ski Rental's back counter · E on a hunter: join · Hold I: draw · G/right mouse aim · Q/left mouse fire",
    at: rental,
    open: (c) => c.hour >= 8 && c.hour < 16.5,
    done: (c) => c.ach("hunt") || !!c.s.hunt?.card,
    tip: (c, d) => (c.hour >= 8 && c.hour < 15 ? `Hunting season is open. Licences at the Ski Rental, ${d}.` : null),
  },
  {
    id: "cold",
    group: "wild",
    icon: "🌡️",
    name: "The coldest hollow",
    pitch: "Cold air lies down in the hollows. Go and lie down with it, briefly.",
    when: "Still, clear nights",
    how: "Take the small thermometer · stop in a hollow · Q: look at it · Q again: write it down",
    at: (c) => c.coldPost(),
    open: (c) => c.coldNight(),
    done: (c) => c.pb("town.cold"),
    tip: (c, d) => (c.coldNight() ? `The night is still and clear. The thermometer by the square is ${d}.` : null),
    evening: (c) =>
      c.coldNight() && between(c.hour, 18, 3)
        ? { title: "Find the coldest hollow", line: "Carry the thermometer by the square somewhere low and quiet." }
        : null,
  },
  {
    id: "fish",
    group: "wild",
    icon: "🐟",
    name: "Ice fishing",
    pitch: "Drill a hole, jig, wait, question your choices.",
    price: "Gear €12",
    how: "Drill a hole · tap W/Space to jig, hold to reel",
    at: (c) => c.ice,
    done: (c) => c.ach("fish") || (c.s.minigames?.caught ?? 0) > 0,
    tip: (c, d) => `Pilkki-Pekka's ice-fishing hut is ${d}. The perch are bored too.`,
  },
  {
    id: "net",
    group: "wild",
    icon: "🐟",
    name: "A net under the ice",
    pitch: "Set it today, lift it tomorrow. Mostly fish.",
    when: "Ready after midnight, Finnish time",
    how: "Skis off · E at the hole: set the net · come back tomorrow · E again and again: pull it up",
    at: (c) => c.ice,
    done: (c) => c.ach("net") || (c.s.fishnet?.lifted ?? 0) > 0,
    tip: (c, d) => (c.s.fishnet?.set == null ? `There is a net to borrow by Pilkki-Pekka's hut, ${d}. It fishes while you sleep.` : null),
  },
  {
    id: "hut",
    group: "wild",
    icon: "🪵",
    name: "The open hut",
    pitch: "Never locked. Whoever was there last may have left you dry wood, or an excuse.",
    how: "Chop some wood for the next one",
    at: (c) => c.hut(),
    done: (c) => c.ach("hutwood"),
    tip: (c, d) => (c.s.hut?.signed ? null : `There is an open hut on the fell, ${d}. Somebody may have left wood in the box.`),
  },
  {
    id: "heli",
    group: "wild",
    icon: "🚁",
    name: "Fly a helicopter",
    pitch: "The pilot will hand you the controls for money.",
    price: `€${FLY_FARE} to fly it yourself · €${FARE.pad} to the fell top`,
    how: "Skis off · fly sober · dents are billed",
    at: (c) => c.helipad(),
    done: (c) => c.ach("heli"),
  },
  {
    id: "ride",
    group: "wild",
    icon: "🦌",
    name: "Ride a reindeer",
    pitch: "They all belong to someone. Some of them let you anyway.",
    price: "€25 if you take one from the safari base",
    how: "Any herd will do · W walk · Shift gallop · S whoa · Q pat",
    at: (c) => c.tourSpot("reindeer"),
    done: (c) => c.pb("town.reindeer") || c.seen("ride:off"),
  },
  {
    id: "climb",
    group: "wild",
    icon: "🧗",
    name: "Climbing",
    pitch: "Rocks, walls, other people's balconies.",
    how: "Space next to a wall or rock · W pull up · S let go",
  },
  {
    id: "drive",
    group: "wild",
    icon: "🚙",
    name: "Borrow a vehicle",
    pitch: "Keys are often in them. This is not advice.",
    when: "Not after drinking",
    how: "W/S throttle · A/D steer · Q horn",
    at: (c) => {
      const v = c.world.features.spawns.find((q) => q.id === "village");
      return v ? { x: v.x, z: v.z } : null;
    },
    done: (c) => c.ach("drive") || c.ach("snowmobile") || c.ach("kicksled"),
  },
  {
    id: "loot",
    group: "wild",
    icon: "🔦",
    name: "Finders keepers",
    pitch: "Frozen pike, hockey sticks, lost wallets. Whoever finds it first keeps it.",
    where: "Fire sites, woodpiles, lift huts, lakes, roofs",
    how: "Look for a sparkle · Q swing · hold Q throw",
    done: (c) => (c.s.loot?.taken.length ?? 0) > 0 || (c.s.loot?.pocket.length ?? 0) > 0,
  },
  {
    id: "sauna",
    group: "village",
    icon: "♨",
    name: "Sauna + avanto",
    pitch: "Sit in the heat, then jump through a hole in the ice.",
    at: (c) => (c.places?.sauna ? pt(c.places.sauna.door) : venue(c.world, /./, "sauna")),
    done: (c) => c.ach("sauna") || c.ach("avanto"),
    tip: (c, d) => `The public sauna is ${d}. Free heat.`,
  },
  {
    id: "newyeartin",
    group: "village",
    icon: "🥄",
    name: "New Year's tin",
    pitch: "Melt a tin horseshoe, tip it in cold water and read the shadow.",
    when: "Until 6 January",
    get on() {
      return season().id === "nye";
    },
    passing: true,
    at: () => pointAnchor("newyear.tin"),
    done: (c) => c.ls(tinMark()),
    tip: (_, d) => `Tin-Tuula casts New Year's tin by the square until 6 January, ${d}.`,
  },
  {
    id: "promises",
    group: "village",
    icon: "📌",
    name: "New Year's promises",
    pitch: "Pin a promise on the board. The whole village sees how long it lasts.",
    when: "Until 6 January",
    get on() {
      return season().id === "nye";
    },
    passing: true,
    at: () => pointAnchor("newyear.promises"),
    done: (c) => !!promiseOf(c.s, winter()),
    tip: (_, d) => `There is a board for New Year's promises by the square until 6 January, ${d}.`,
  },
  {
    id: "molkky",
    group: "village",
    icon: "🪵",
    name: "Mölkky",
    pitch: "Throw a stick at numbered sticks. Exactly fifty wins.",
    price: "Bets €5–20",
    how: "A/D aim · W/S power · Space throw",
    at: (c) => c.molkky,
    done: (c) => c.ach("molkky") || (c.s.minigames?.molkky?.played ?? 0) > 0,
    tip: (c, d) => `Mölkky by the square, ${d}. Somebody's uncle wants your money.`,
  },
  {
    id: "snowball",
    group: "village",
    icon: "❄",
    name: "Snowballs + Lumisota",
    pitch: "Scoop anywhere, or join the two-team war at a LUMISOTA sign.",
    when: "The big fight 12:30–17:00",
    price: "Winners split €40",
    how: "R scoop · hold R big ball · R/left mouse throw",
    at: (c) => c.fightSpot,
    open: (c) => c.hour >= 12.5 && c.hour < 17,
    done: (c) => c.pb("town.snowball"),
    tip: (c, d) => (c.live("snowfight") ? `Lumisota is on at the square (${d}). Pick a team. Pick a target.` : null),
  },
  {
    id: "snowman",
    group: "village",
    icon: "⛄",
    name: "Build a snowman",
    pitch: "Three balls, one carrot, eternal glory until it thaws in May.",
    how: "Hold E on open snow, three times",
    done: (c) => c.pb("town.snowman"),
  },
  {
    id: "fort",
    group: "village",
    icon: "🧱",
    name: "Build a snow fort",
    pitch: "Your friends can knock it down. They will.",
    where: "Flat open snow, off the roads and pistes",
    how: `Skis off · scoop a snowball · E: pack it into the wall · ${FORT_SLOTS} make a whole one`,
  },
  {
    id: "delivery",
    group: "village",
    icon: "🍕",
    name: "Delivery runs",
    pitch: "The customer is hungry, the clock is running, the road is ice.",
    price: `Pays €${BASE_PAY} + €${PAY_PER_KM} per km · tips for speed`,
    how: "Take a run at the yellow board · follow the arrow",
    at: (c) => nearSquare(c, jobDoors(c)),
    done: (c) => c.ach("delivery"),
    tip: (_c, d) => `There is a delivery board ${d}. It pays by the run, and tips for speed.`,
    work: deliveryWork,
  },
  {
    id: "cabin",
    group: "village",
    icon: "🛖",
    name: "A cabin of your own",
    pitch: "The key is under the mat. Once it is yours, park your own snowmobile outside.",
    price: `€${RENT_PRICE} for ${RENT_NIGHTS} nights · €${BUY_PRICE} to keep`,
    at: (c) => nearSquare(c, c.cabins()),
    done: (c) => c.ach("cabin"),
    app: { id: "cabins", label: "Open Cabins" },
  },
  {
    id: "happenings",
    group: "village",
    icon: "★",
    name: "Today in Levi",
    pitch: "Reindeer races, ice sculptures, fireworks. Different every day.",
    where: "Gold stars on the map",
    done: (c) => c.ach("happenings"),
    app: { id: "map", label: "Open the schedule" },
  },
  {
    id: "quests",
    group: "village",
    icon: "!",
    name: "Strangers with problems",
    pitch: "Lost boots, lost tourists, lost dignity.",
    where: "People marked ! on the map",
    price: "They pay you",
    done: (c) => ((c.s as { quests?: { total?: number } }).quests?.total ?? 0) > 0 || c.ach("quests"),
  },
  {
    id: "fireworks",
    group: "village",
    icon: "🎆",
    name: "Buy fireworks",
    pitch: "Legal on New Year. Fun on any year.",
    price: "A few euros a rocket",
    at: (c) => c.fireworks,
  },
  {
    id: "tuikku",
    group: "village",
    icon: "🍽",
    name: "Tuikkuu on the fell",
    pitch: "Food, a bar, a DJ corner and the whole valley below.",
    at: (c) => venue(c.world, /tuikku/i),
  },
  {
    id: "coffee",
    on: PLACES.length > 0,
    group: "village",
    icon: "☕",
    name: "Coffee card",
    pitch: `${PLACES.length} bars, cafés and hotels. Each has a stamp of its own.`,
    how: "Order anything at the counter",
    daily: true,
    at: (c) => {
      const v = nextStamp(c.s, c.world.features.venues);
      return v && { x: v.door[0], z: v.door[1] };
    },
    done: (c) => cardFull(c.s),
    picture: "coffeecard",
    begun: (c) => stampCount(c.s) > 0,
    evening: (c) =>
      !cardFull(c.s)
        ? { title: "Fill the coffee card", line: "The nearest place without a stamp. Order anything.", v: stampCount(c.s), n: PLACES.length }
        : null,
  },
  {
    id: "transport",
    group: "village",
    icon: "🚕",
    name: "Taxi + ski bus",
    pitch: "Ruber takes you anywhere for a fee. The ski bus takes its time.",
    price: "Taxi from €9 · bus €4, free with a lift pass",
    how: "E at a bus stop",
    done: (c) => c.ach("taxi") || c.ach("ski_bus"),
    app: { id: "taxi", label: "Open Ruber" },
  },
  {
    id: "radio",
    group: "village",
    icon: "📻",
    name: "Radio Poronkusema",
    pitch: "The DJ has opinions about reindeer.",
    where: "Any car with a roof, and some bars",
  },
  {
    id: "bar",
    group: "night",
    icon: "🍺",
    name: "Bars: darts + arm wrestling",
    pitch: "Every bar has a games room. Bet on yourself. Lose to a forestry worker.",
    price: "Bets €0–20",
    at: (c) => kindNear(c, "bar"),
    done: (c) => c.ach("darts") || c.ach("arm"),
    tip: (c, d) => (c.hour >= 15 || c.hour < 2 ? `Après-ski is on. The nearest bar with darts is ${d}.` : null),
  },
  {
    id: "crawl",
    group: "night",
    icon: "🍻",
    name: "Bar crawl",
    pitch: "Ten places, ten drinks, one night. Nobody has asked you to.",
    get when() {
      return exceptChristmasEve("Until 06:00 · clubs close at 03:30");
    },
    how: "Water does not count",
    night: true,
    daily: true,
    at: nextPlace,
    open: (c) => crawlAim(c) !== null,
    done: (c) => c.crawlBest() >= CRAWL_MOST,
    tip: (c, d) => {
      const n = atNight(c.hour) && crawlAim(c)?.n;
      return n ? `The locals say nobody manages a drink in ${n} places in one night. The nearest is ${d}.` : null;
    },
    evening: crawlAim,
  },
  {
    id: "press",
    job: true,
    group: "village",
    icon: "📰",
    name: "Pictures for the paper",
    pitch: "Sirkan Sanomat has a front page and no photographer.",
    price: "Up to €180 a picture",
    how: "Photograph animals, falls, fights and events with the phone · E at the newspaper case",
    at: (c) => c.newsStand(),
    done: (c) => !!c.s.press?.sales,
    tip: (_c, d) => `The paper buys pictures. Today's wish is in its case, ${d}.`,
    work: pressWork,
  },
  {
    id: "shift",
    job: true,
    group: "night",
    icon: "🍸",
    name: "Work a bar shift",
    pitch: "Five customers who mumble. Pour what they meant.",
    price: "Pays €15 + tips",
    how: "E at the counter: Bartending shift",
    at: (c) => kindNear(c, "bar"),
    done: (c) => workedBar(c.s),
    tip: (_c, d) => `The bars are short of hands: €15 and the tips. The nearest is ${d}.`,
    work: (c) => shiftWork(c, venueNear(c, "bar")?.id),
  },
  {
    id: "driveways",
    daily: true,
    group: "village",
    icon: "❄️",
    name: "Clear driveways",
    pitch: "Four orange stakes, one heap of snow, and an owner watching from the window.",
    price: "Pays €8 to €16 each",
    how: "Take a snow shovel from beside a door · Q: shovel the heap between the stakes",
    at: (c) => nearSquare(c, snowyDriveways(c)),
    done: clearedDriveway,
    work: drivewayWork,
  },
  {
    id: "shotski",
    group: "night",
    icon: "🥃",
    name: "Shot ski",
    pitch: "Four glasses glued to a ski. Nobody remembers who paid.",
    how: "Order at the bar · Space on KIPPIS",
    at: (c) => kindNear(c, "bar"),
    done: (c) => c.ach("shotski"),
  },
  {
    id: "karaoke",
    group: "night",
    icon: "🎤",
    name: "Karaoke night",
    pitch: "The crowd is the jury. The jury is drunk.",
    when: "Nightly 19:00–22:30",
    how: "← ↓ ↑ → on the beat",
    night: true,
    at: (c) => pt(c.places?.karaoke?.door),
    open: (c) => c.live("karaoke"),
    done: (c) => c.ach("karaoke"),
    tip: (c, d) => (c.live("karaoke") ? `Karaoke night is on at ${c.places?.karaoke?.name ?? "the bar"}, ${d}.` : null),
  },
  {
    id: "club",
    group: "night",
    icon: "🪩",
    name: "Clubs",
    pitch: "The bouncer judges your sobriety, not your outfit.",
    when: "Best after 22:00 · close about 03:30",
    price: "Coat check €3",
    at: (c) => kindNear(c, "club"),
    night: true,
    open: (c) => c.hour >= 21 || c.hour < 3.5,
    done: (c) => c.ach("kippis") || c.ach("legend"),
    tip: (_c, d) => `The clubs are open until half past three. The nearest is ${d}, and so is its queue.`,
  },
  {
    id: "conga",
    group: "night",
    icon: "💃",
    name: "Start a conga",
    pitch: "One person dancing is weird. Ten people dancing in a line is culture.",
    where: "Bars, clubs, the square at night",
    how: "Hold Y: emotes → Start a conga · Space kick",
    done: (c) => c.ach("conga"),
  },
  {
    id: "gig",
    group: "night",
    icon: "🎸",
    name: "Live at the Areena",
    pitch: "A band at the concert hall. Mosh responsibly.",
    get when() {
      return exceptChristmasEve("Nightly 21:00–01:00");
    },
    night: true,
    at: (c) => pt(c.places?.arena?.door),
    open: (c) => c.live("live"),
    tip: (c, d) => (c.live("live") ? `There's a live gig at the Areena right now, ${d}.` : null),
  },
  {
    id: "chat",
    group: "players",
    icon: "📍",
    name: "Meet people (WhatsSnow)",
    pitch: "See who is online, and take a taxi to them.",
    on: true,
    open: (c) => c.online,
    done: (c) => c.ach("ping") || c.ach("mp_online"),
    app: { id: "friends", label: "Open WhatsSnow" },
  },
  {
    id: "give",
    group: "players",
    icon: "🎁",
    name: "Give, chat, bribe",
    pitch: "A drink, a cigarette, your last euro. Bribing the police almost never works.",
    how: "Hold E on a person",
  },
  {
    id: "frosta",
    group: "players",
    icon: "📸",
    name: "Frostagram",
    pitch: "Selfies with reindeer, likes from strangers.",
    done: (c) => c.ach("fg_posts"),
    app: { id: "feed", label: "Open Frostagram" },
  },
  {
    id: "achv",
    group: "players",
    icon: "🏅",
    name: "Achievements + daily challenges",
    pitch: "Three challenges a day.",
    app: { id: "achv", label: "Open Achievements" },
  },
  {
    id: "scores",
    group: "players",
    icon: "🏆",
    name: "Kunniataulu (leaderboards)",
    pitch: "Your name, next to strangers' names.",
    app: { id: "scores", label: "Open Kunniataulu" },
  },
  {
    id: "meet",
    group: "players",
    icon: "📊",
    name: "Kokoustila Poro (meeting room)",
    pitch: "Hold a stand-up on holiday. Your manager would be proud.",
    at: (c) => c.meet,
  },
  {
    id: "voice",
    group: "players",
    icon: "🎙",
    name: "Voice chat",
    pitch: "Everyone near you hears it. So do the reindeer.",
    how: "Hold T to talk",
    open: (c) => c.online,
  },
  {
    id: "calls",
    group: "players",
    icon: "📞",
    name: "Phone calls",
    pitch: "Call a friend across the valley. Do not disturb is also an option.",
    open: (c) => c.online,
    app: { id: "friends", label: "Open WhatsSnow" },
  },
  {
    id: "fight",
    group: "mischief",
    icon: "👊",
    name: "Bar fights",
    pitch: "The bouncers will help you leave.",
    price: "Fines and bans",
    how: "F punch (hold: haymaker) · G shove/guard · V kick",
    done: (c) => c.ach("knockdowns") || c.ach("bounced"),
  },
  {
    id: "pickpocket",
    group: "mischief",
    icon: "👛",
    name: "Pickpocketing",
    pitch: "Wallets walk around in jackets. Police walk around too.",
    price: "Poliisi interest",
    how: "E behind someone in a crowd",
    done: (c) => (c.s.crime?.wallets ?? 0) > 0,
  },
  {
    id: "busk",
    group: "mischief",
    icon: "🎻",
    name: "Busking + odd jobs",
    pitch: "Play for coins, return bottles. Honest-ish money.",
    when: "Best in the evening",
    at: (c) => (c.crime?.busk[0] ? { x: c.crime.busk[0].x, z: c.crime.busk[0].z } : null),
    done: (c) => c.ach("busk"),
  },
  {
    id: "fence",
    group: "mischief",
    icon: "📦",
    name: "The fence",
    pitch: "A man behind the shop buys what you shouldn't have. Low prices.",
    at: (c) => (c.crime?.fence ? { x: c.crime.fence.x, z: c.crime.fence.z } : null),
  },
  {
    id: "skirob",
    group: "mischief",
    icon: "🎿",
    name: "Ski robbery",
    pitch: "A skier fell over. Their skis didn't.",
    price: "Poliisi interest",
    how: "Hold E on a fallen skier",
  },
  {
    id: "bum",
    group: "mischief",
    icon: "🚬",
    name: "Bum a cigarette",
    pitch: "Smokers stand outside every bar. Ask nicely. Or don't.",
    how: "E next to a smoker",
  },
  {
    id: "pee",
    group: "mischief",
    icon: "💧",
    name: "Yellow snow",
    pitch: "The village committee has written letters.",
    price: "Possibly a fine",
    how: "E, when you need to go",
    done: (c) => (c.s.pee?.n ?? 0) > 0,
  },
];

export const activeEntries = (): GuideEntry[] => ENTRIES.filter((e) => e.on !== false);
export const arrivedText = (e: GuideEntry): string => (e.how ? `${e.name}. ${e.how}` : `${e.name}: you're here.`);
