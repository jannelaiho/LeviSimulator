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
import { DAY_RUN_ENABLED } from "../flags";
import { season } from "../season";
import { lightNight } from "../season/evening";
import { FARE, FLY_FARE } from "../heli/fares";
import { CLOSES_H, lessonsOpen, OPENS_H } from "../jobs/lesson";
import { BASE_PAY, JOB_BOARDS, PAY_PER_KM } from "../jobs/rules";
import { SLED_PRICE } from "../ownsled/rules";
import { FORT_SLOTS } from "../snowman/fortKeep";
import { workedBar } from "../sim/crime";
import { atNight } from "./tipRules";
import { crawlAim, CRAWL_MOST, type EveningAim, nextPlace } from "./evening";

export type GroupId = "slopes" | "wild" | "village" | "night" | "players" | "mischief";
export const GROUPS: { id: GroupId; name: string; line: string }[] = [
  { id: "slopes", name: "On the slopes", line: "Gravity, but scenic." },
  { id: "wild", name: "Out in the wild", line: "Nature guarantees nothing." },
  { id: "village", name: "In the village", line: "Warm-ish. Mostly legal." },
  { id: "night", name: "Nightlife", line: "Kaamos: the night is long, use it." },
  { id: "players", name: "With other players", line: "Strangers in matching jackets." },
  { id: "mischief", name: "Mischief", line: "The tourist office does not endorse this page." },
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
  coldNight: () => boolean;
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
  where: string;
  when: string;
  price: string;
  how: string;
  on?: boolean;
  /** its place moves every day, so the big map's list, which is made once, leaves it out */
  daily?: boolean;
  /** good in the evening and at night: its tip comes before the others then */
  night?: boolean;
  /** paid work, found only by chance: from the second day its tip comes first */
  job?: boolean;
  at?: (c: GuideCtx) => Pos | null;
  open?: (c: GuideCtx) => boolean;
  done?: (c: GuideCtx) => boolean;
  app?: { id: GuideApp; label: string };
  tip?: (c: GuideCtx, dist: string) => string | null;
  /** what the Today card asks for tonight, or null when it cannot be done before the night is over */
  evening?: (c: GuideCtx) => EveningAim | null;
}

const venue = (w: World, re: RegExp, kind?: string): Pos | null => {
  const v = w.features.venues.find((q) => (!kind || q.kind === kind) && re.test(q.name));
  return v ? { x: v.door[0], z: v.door[1] } : null;
};
const kindNear = (c: GuideCtx, kind: string): Pos | null => {
  const [sx, sz] = c.world.stats.square;
  let best: Pos | null = null,
    bd = Infinity;
  for (const v of c.world.features.venues) {
    if (v.kind !== kind || /^(bar|club|restaurant|cafe|hotel|shop|sauna|rental)$/i.test(v.name)) continue;
    const d = Math.hypot(v.door[0] - sx, v.door[1] - sz);
    if (d < bd) (bd = d), (best = { x: v.door[0], z: v.door[1] });
  }
  return best;
};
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
        where: "",
        when: "",
        price: "",
        how: "",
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
        where: "Safari base, 1 km west of the square. Free shuttle from the kiosk by the square.",
        when: hoursText(TOURS[id]),
        price: `€${TOURS[id].price}`,
        how: "Book in the Safaris app or at the kiosk, then follow the arrow.",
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
    where: "Ski Rental north of the hotels, or a SkiBuddy hut at any lift base.",
    when: "All day. Whiteouts put the upper lifts on hold.",
    price: "Skis €30 per trip · lift pass €40 per day",
    how: `${SKIS_KEY} skis on/off · E at a lift · W pole · A/D carve · S plough · Space jump`,
    at: rental,
    done: (c) => c.downhillM() >= FIRST_RUN_M || c.ach("lifts"),
    app: { id: "ski", label: "SkiBuddy delivery" },
  },
  {
    id: "xc",
    group: "slopes",
    icon: "🎿",
    name: "Cross-country (latu)",
    pitch: "The Finnish way to suffer outdoors. Lit tracks, a kota with a fire, a time trial.",
    where: "The latu start by the kota (blue dashed lines on the map).",
    when: "Always. The lit loop is the one to do in the dark.",
    price: "Track free · XC skis €20–22",
    how: "Hold W to ski (tap it on the beat for a bit more speed) · Space double-pole · E at the start: time trial",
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
    pitch: "Gates, a clock, and €150 and a reindeer for whoever misses the fewest.",
    where: "Race office at the top of the course.",
    when: "Daily 13:00–15:00",
    price: "Free · prize €150 and your first win a reindeer",
    how: "E at the race office · ski through the gates",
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
    where: "Judges' table at the Fun Park kicker.",
    get when() {
      return exceptChristmasEve("Daily 15:30–17:00");
    },
    price: "Free · prize €200",
    how: "E at the judges' table · in the air: S/W flip, A/D spin",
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
    where: "East of Lastenmaa. Sleds on the rack at the bottom.",
    when: "Always · floodlit 14:30–21:45",
    price: "Free",
    how: "E take a sled (hold E: tube) · E sit · A/D lean · S brake",
    at: () => ({ x: SLED_HILL.x, z: SLED_HILL.z }),
    done: (c) => c.pb("sled.speed") || c.pb("sled.dist") || c.ls("levi.sled.hint"),
    tip: (c, d) => (c.hour >= 9 && c.hour < 21.5 ? `Kelkkamäki, the sled hill, is ${d}. Sleds are free. Dignity is not.` : null),
  },
  {
    id: "dayrun",
    group: "slopes",
    icon: "🏁",
    name: "Run of the day",
    pitch: "One course, one odd rule, one try that counts. Everybody gets the same one. So nobody can blame the hill.",
    where: "A new start every day: the top of a piste, or a village street on kick sled days.",
    when: "Always · the course changes at midnight, Finnish time",
    price: "Free",
    how: "E at the start, standing still on your skis · on a kick sled: hold E",
    on: DAY_RUN_ENABLED,
    daily: true,
    at: (c) => c.dayRun(),
    done: (c) => !!c.dayRun()?.result,
  },
  {
    id: "race",
    group: "slopes",
    icon: "🏆",
    name: "Race down a piste",
    pitch: "Challenge whoever is online. If nobody is, the villagers will do it, and they grew up here.",
    where: "The top of any longer piste. Children's slopes are too short.",
    when: "Always",
    price: "Free",
    how: "Skis on, stop at the top · E: call a race, or join one",
    done: (c) => c.ach("race"),
  },
  {
    id: "lesson",
    job: true,
    group: "slopes",
    icon: "🎿",
    name: "Teach a ski class",
    pitch: "Three children follow you down and copy everything you do. Nobody asked to see your certificate.",
    where: "The yellow SKI INSTRUCTOR WANTED boards by the beginners' lifts.",
    when: `Daily ${String(OPENS_H).padStart(2, "0")}:00–${CLOSES_H}:00`,
    price: "Pays per class · tips if nobody falls",
    how: "Bring skis · E at the board · meet the class at the top · lead them down slowly",
    at: (c) => nearSquare(c, c.lessons()),
    open: (c) => lessonsOpen(c.hour * 60),
    done: (c) => c.ach("lesson"),
    tip: (c, d) => (lessonsOpen(c.hour * 60) ? `The ski school is short of an instructor. The board is ${d}. Standards are low.` : null),
  },
  tour("husky", "🐕", "Drive your own dog team round the forest loop. Six dogs, one opinion each."),
  tour("safari", "🏍", "A guided snowmobile convoy to the lean-to. Stay behind Jorma. Sausage included."),
  tour("reindeer", "🦌", "A slow sleigh lap behind Tauno, lichen for the herd, hot juice in the kota."),
  {
    night: true,
    ...tour("aurora", "🌌", "Out to the dark lake shore to wait for the northern lights. Nature guarantees nothing."),
    tip: (c, d) => (between(c.hour, 17, 6) && !lightNight(season().sun) ? `The aurora hunt runs tonight until 06:00. The base is ${d}.` : null),
    evening: (c) =>
      TOURS.aurora && between(c.hour, 17, 5) && !lightNight(season().sun) && c.s.stats.money >= AURORA_SLED_PRICE
        ? { title: TOURS.aurora.name, line: `Out to the dark lake shore by snowmobile sled, €${AURORA_SLED_PRICE}. Leaves until 06:00.` }
        : null,
  },
  {
    id: "hunt",
    group: "wild",
    icon: "🦆",
    name: "Hunting",
    pitch: "Join the local hunters and their spitz. Licence first, or it is poaching with snow on it.",
    where: "Licence + guns: Erä-Pöllö, the back counter of the Ski Rental. Hunters roam the woods outside the village.",
    when: "Hunters are out about 08:00–16:30, mostly late morning",
    price: "Hunting card €25 (once) + day permit €15 · moose share €60 · shotgun €110, rifle €160",
    how: "Hold I: draw · G/right mouse aim · Q/left mouse fire · E on a hunter: join · E on the kill: take it",
    at: rental,
    open: (c) => c.hour >= 8 && c.hour < 16.5,
    done: (c) => c.ach("hunt") || !!c.s.hunt?.card,
    tip: (c, d) => (c.hour >= 8 && c.hour < 15 ? `Hunting season is open. Licences at Erä-Pöllö (Ski Rental back counter), ${d}.` : null),
  },
  {
    id: "cold",
    group: "wild",
    icon: "🌡️",
    name: "The coldest hollow",
    pitch: "Cold air runs downhill and lies down in the hollows. Go and lie down with it, briefly.",
    where: "The tall thermometer by the village square. The cold itself is somewhere low, flat and quiet.",
    when: "Still, clear nights",
    price: "Free · the week's coldest reading hangs in the village with your name",
    how: "E at the tall thermometer: take the small one · stop anywhere outdoors · Q: look at it · Q again: write it down",
    at: (c) => c.coldPost(),
    open: (c) => c.coldNight(),
    done: (c) => c.pb("town.cold"),
    tip: (c, d) => (c.coldNight() ? `The night is still and clear. The thermometer hangs by the square, ${d}, and the cold is in the hollows.` : null),
    evening: (c) =>
      c.coldNight() && between(c.hour, 18, 3)
        ? { title: "Find the coldest hollow", line: "The night is still. Borrow the thermometer by the square and carry it somewhere low and quiet." }
        : null,
  },
  {
    id: "fish",
    group: "wild",
    icon: "🐟",
    name: "Ice fishing",
    pitch: "Drill a hole, jig, wait, question your choices. Pilkki-Pekka rents the gear.",
    where: "Pilkki-Pekka's hut on the lake nearest the village.",
    when: "Always (thick ice only)",
    price: "Gear €12",
    how: "E at the hut · drill a hole · tap W/Space to jig, hold to reel",
    at: (c) => c.ice,
    done: (c) => c.ach("fish") || (c.s.minigames?.caught ?? 0) > 0,
    tip: (c, d) => `Pilkki-Pekka's ice-fishing hut is ${d}. The perch are bored too.`,
  },
  {
    id: "net",
    group: "wild",
    icon: "🐟",
    name: "A net under the ice",
    pitch: "Set it today, lift it tomorrow. Mostly fish. Sometimes something somebody has been looking for.",
    where: "The hole in the ice near Pilkki-Pekka's hut.",
    when: "Set it any time · ready after midnight, Finnish time",
    price: "Free",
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
    pitch: "Far out on the fell and never locked. Whoever was there last may have left you dry wood, or an excuse.",
    where: "On the open fell, more than a kilometre from the nearest lift.",
    when: "Always · the guest book has news the day after you sign it",
    price: "Free, but chop some wood",
    how: "E at the block: chop · inside, E at the box, the stove and the guest book",
    at: (c) => c.hut(),
    done: (c) => c.ach("hutwood"),
    tip: (c, d) => (c.s.hut?.signed ? null : `There is an open hut on the fell, ${d}. Somebody may have left wood in the box.`),
  },
  {
    id: "heli",
    group: "wild",
    icon: "🚁",
    name: "Fly a helicopter",
    pitch: "The pilot will hand you the controls for money. The pilot has a second job for a reason.",
    where: "The helipad by the front slope.",
    when: "Always · sober, if you want to fly it yourself",
    price: `€${FLY_FARE} to fly it yourself · €${FARE.pad} to be flown to the fell top`,
    how: "Skis off · E at the pad, then pick who flies · land it gently: dents are billed",
    at: (c) => c.helipad(),
    done: (c) => c.ach("heli"),
  },
  {
    id: "ride",
    group: "wild",
    icon: "🦌",
    name: "Ride a reindeer",
    pitch: "They all belong to someone. Some of them let you anyway.",
    where: "Any herd by the roads, or the paddock at the safari base (Antti charges €25 if you ride off with one).",
    when: "Always",
    price: "Free (mostly)",
    how: "E mount · W walk · Shift gallop · S whoa · Q pat",
    at: (c) => c.tourSpot("reindeer"),
    done: (c) => c.pb("town.reindeer") || c.seen("ride:off"),
  },
  {
    id: "climb",
    group: "wild",
    icon: "🧗",
    name: "Climbing",
    pitch: "Rocks, walls, sheds, other people's balconies. Finnish law is unclear. So are we.",
    where: "Anywhere with something to hold on to.",
    when: "Always",
    price: "Free",
    how: "Space next to a wall or rock · W pull up · S let go",
  },
  {
    id: "drive",
    group: "wild",
    icon: "🚙",
    name: "Borrow a vehicle",
    pitch: "Pickups, snowmobiles, kick sleds. Keys are often in them. This is not advice.",
    where: "Parked around the village (a pickup at the village start).",
    when: "Always · not after drinking",
    price: "Free until it isn't",
    how: "E at a vehicle · W/S throttle · A/D steer · Q horn, which also warns others of reindeer",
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
    pitch: "Frozen pike, hockey sticks, headlamps, lost wallets. Lying around. Whoever finds it first keeps it.",
    where: "Fire sites, woodpiles, behind bars, lift huts, lakes, roofs.",
    when: "New finds every day",
    price: "Free",
    how: "Look for a sparkle · E pick up · Q swing · hold Q throw",
    done: (c) => (c.s.loot?.taken.length ?? 0) > 0 || (c.s.loot?.pocket.length ?? 0) > 0,
  },
  {
    id: "sauna",
    group: "village",
    icon: "♨",
    name: "Sauna + avanto",
    pitch: "Sit in the heat, then jump through a hole in the ice. Repeat until Finnish.",
    where: "Public Sauna, south of the square.",
    when: "Always · sauna marathon some days 15:30",
    price: "Free",
    how: "E at the door · E on the bench · E at the avanto",
    at: (c) => (c.places?.sauna ? pt(c.places.sauna.door) : venue(c.world, /./, "sauna")),
    done: (c) => c.ach("sauna") || c.ach("avanto"),
    tip: (c, d) => `The public sauna is ${d}. Free heat, mandatory silence.`,
  },
  {
    id: "molkky",
    group: "village",
    icon: "🪵",
    name: "Mölkky",
    pitch: "Throw a stick at numbered sticks. Exactly fifty wins. Locals take bets.",
    where: "The pitch by the square.",
    when: "Always",
    price: "Bets €5–20",
    how: "E at the pitch · A/D aim · W/S power · Space throw",
    at: (c) => c.molkky,
    done: (c) => c.ach("molkky") || (c.s.minigames?.molkky?.played ?? 0) > 0,
    tip: (c, d) => `Mölkky by the square, ${d}. Somebody's uncle wants your money.`,
  },
  {
    id: "snowball",
    group: "village",
    icon: "❄",
    name: "Snowballs + Lumisota",
    pitch: "Scoop anywhere. Or join the organised two-team snowball war at a LUMISOTA sign.",
    where: "The square (and two other LUMISOTA signs).",
    when: "Snowballs always · the big fight 12:30–17:00",
    price: "Free · winners split €40",
    how: "R scoop · hold R big ball · R/left mouse throw · E at the sign: join",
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
    where: "Any open snow.",
    when: "Always",
    price: "Free",
    how: "Hold E on open snow, three times",
    done: (c) => c.pb("town.snowman"),
  },
  {
    id: "fort",
    group: "village",
    icon: "🧱",
    name: "Build a snow fort",
    pitch: "Something to hide behind while you throw things at your friends. They can knock it down. They will.",
    where: "Flat open snow, off the roads and pistes.",
    when: "Always",
    price: "Free",
    how: `Skis off · scoop a snowball · E: pack it into the wall · ${FORT_SLOTS} make a whole one`,
  },
  {
    id: "delivery",
    group: "village",
    icon: "🍕",
    name: "Delivery runs",
    pitch: "Pizza, groceries, somebody's skis. The customer is hungry, the clock is running, the road is ice.",
    where: "The yellow boards outside Pitsa Factory, Ä-market and the Ski Rental.",
    when: "Always",
    price: `Pays €${BASE_PAY} + €${PAY_PER_KM} per km · tips for speed`,
    how: "E at a board: take a run · follow the arrow · E at the door: hand it over",
    at: (c) => nearSquare(c, jobDoors(c)),
    done: (c) => c.ach("delivery"),
    tip: (_c, d) => `There is a delivery board ${d}. It pays by the run, and tips for speed.`,
  },
  {
    id: "cabin",
    group: "village",
    icon: "🛖",
    name: "A cabin of your own",
    pitch: "Four log cabins, key under the mat. Hang up antlers, invite friends, and once it is yours, park your own snowmobile outside.",
    where: "The log cabins a short walk from the hotel.",
    when: "Always",
    price: `€${RENT_PRICE} for ${RENT_NIGHTS} nights · €${BUY_PRICE} to keep · then a snowmobile for €${SLED_PRICE}`,
    how: "E at a cabin door: rent or buy",
    at: (c) => nearSquare(c, c.cabins()),
    done: (c) => c.ach("cabin"),
    app: { id: "cabins", label: "Open Cabins" },
  },
  {
    id: "happenings",
    group: "village",
    icon: "★",
    name: "Today in Levi",
    pitch: "Reindeer races, ice sculptures, a torch run, fireworks. The schedule is on the map.",
    where: "Gold stars on the map (M).",
    when: "All day, different every day",
    price: "Mostly free",
    how: "M: the schedule · point the arrow at the next one",
    done: (c) => c.ach("happenings"),
    app: { id: "map", label: "Open the schedule" },
  },
  {
    id: "quests",
    group: "village",
    icon: "!",
    name: "Strangers with problems",
    pitch: "Lost boots, lost tourists, lost dignity. Look for the ! on the map.",
    where: "People marked ! on the map and minimap.",
    when: "Always",
    price: "They pay you",
    how: "E on someone with a !",
    done: (c) => ((c.s as { quests?: { total?: number } }).quests?.total ?? 0) > 0 || c.ach("quests"),
  },
  {
    id: "fireworks",
    group: "village",
    icon: "🎆",
    name: "Buy fireworks",
    pitch: "The red hut by the square sells rockets. Legal on New Year. Fun on any year.",
    where: "The fireworks stand by the square.",
    when: "All season · the big show around New Year",
    price: "A few euros a rocket",
    how: "E at the stand · E to light one",
    at: (c) => c.fireworks,
  },
  {
    id: "tuikku",
    group: "village",
    icon: "🍽",
    name: "Tuikkuu on the fell",
    pitch: "The panorama restaurant up the hill. Food, a bar, a DJ corner and the whole valley below.",
    where: "On the fell, by the upper lifts.",
    when: "Always",
    price: "Menu prices",
    how: "E at the door",
    at: (c) => venue(c.world, /tuikku/i),
  },
  {
    id: "transport",
    group: "village",
    icon: "🚕",
    name: "Taxi + ski bus",
    pitch: "Ruber takes you anywhere for a fee. The ski bus is €4, free with a lift pass.",
    where: "Ruber: the phone. Ski bus: any stop when the coach is there.",
    when: "Always · taxi night surcharge after 22:00",
    price: "Taxi from €9 · bus €4",
    how: "Phone → Ruber · E at a bus stop",
    done: (c) => c.ach("taxi") || c.ach("ski_bus"),
    app: { id: "taxi", label: "Open Ruber" },
  },
  {
    id: "radio",
    group: "village",
    icon: "📻",
    name: "Radio Poronkusema",
    pitch: "Local radio in every car with a roof and in some bars. The DJ has opinions about reindeer.",
    where: "Any vehicle with a cab.",
    when: "Always",
    price: "Free",
    how: "K: volume",
  },
  {
    id: "bar",
    group: "night",
    icon: "🍺",
    name: "Bars: darts + arm wrestling",
    pitch: "Every bar has a games room. Bet on yourself. Lose to a forestry worker, or to a friend.",
    where: "The back room of any bar.",
    when: "Always · busiest after 15:00 (après-ski)",
    price: "Bets €0–20",
    how: "E at the dartboard or the table",
    at: (c) => kindNear(c, "bar"),
    done: (c) => c.ach("darts") || c.ach("arm"),
    tip: (c, d) => (c.hour >= 15 || c.hour < 2 ? `Après-ski is on. The nearest bar with darts is ${d}.` : null),
  },
  {
    id: "crawl",
    group: "night",
    icon: "🍻",
    name: "Bar crawl",
    pitch: "Ten places, ten drinks, one night. Nobody has asked you to. That has never stopped anybody.",
    where: "Any bar, club or restaurant. The marker shows the nearest one you have not been to tonight.",
    get when() {
      return exceptChristmasEve("06:00 to 06:00 · clubs close at 03:30");
    },
    price: "A drink in each",
    how: "E at the counter: order a drink. Water does not count.",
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
    id: "shift",
    job: true,
    group: "night",
    icon: "🍸",
    name: "Work a bar shift",
    pitch: "Five customers who mumble. Pour what they meant. The manager has already decided you are staff.",
    where: "Behind the counter of any bar or club.",
    when: "Always · clubs close at 03:30",
    price: "Pays €15 + tips · more if you are quick",
    how: "E at the counter: Bartending shift · serve what they ask for",
    at: (c) => kindNear(c, "bar"),
    done: (c) => workedBar(c.s),
    tip: (_c, d) => `The bars are short of hands. Ask at the counter for a shift: €15 and the tips. The nearest is ${d}.`,
  },
  {
    id: "shotski",
    group: "night",
    icon: "🥃",
    name: "Shot ski",
    pitch: "Four glasses glued to a ski. Everyone drinks on KIPPIS. Nobody remembers who paid.",
    where: "Any bar counter, or the outdoor après bars.",
    when: "Bar hours",
    price: "Per glass",
    how: "Order at the bar · Space on KIPPIS",
    at: (c) => kindNear(c, "bar"),
    done: (c) => c.ach("shotski"),
  },
  {
    id: "karaoke",
    group: "night",
    icon: "🎤",
    name: "Karaoke night",
    pitch: "A rhythm game where the crowd is the jury. The jury is drunk.",
    where: "The karaoke bar by the square.",
    when: "Nightly 19:00–22:30",
    price: "Free",
    how: "E at the KARAOKE sign · ← ↓ ↑ → on the beat",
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
    pitch: "Disco, techno or the lodge. The bouncer judges your sobriety, not your outfit.",
    where: "Hullu Porsas, Taiga, Hissi.",
    when: "Best after 22:00 · close about 03:30",
    price: "Coat check €3",
    how: "E at the door · E on the dance floor",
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
    where: "Bars, clubs, the square at night.",
    when: "Afternoons and nights",
    price: "Free",
    how: "Hold Y: emotes → Start a conga · E at a line's tail: join · Space kick",
    done: (c) => c.ach("conga"),
  },
  {
    id: "gig",
    group: "night",
    icon: "🎸",
    name: "Live at the Areena",
    pitch: "A band at the concert hall. Mosh responsibly.",
    where: "Hullu Porsas Areena.",
    get when() {
      return exceptChristmasEve("Nightly 21:00–01:00");
    },
    price: "Free",
    how: "E at the door",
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
    pitch: "See who's online, where they are, ping 'meet me here', take a taxi to a friend.",
    where: "Phone → WhatsSnow.",
    when: "When playing online",
    price: "Free",
    how: "Phone → WhatsSnow · ping · tap a friend: taxi",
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
    pitch: "Hold E on anyone: hand over a drink, a cigarette, your last euro. Bribing the police almost never works.",
    where: "Anyone, anywhere.",
    when: "Always",
    price: "Whatever you give",
    how: "Hold E on a person: talk menu",
  },
  {
    id: "frosta",
    group: "players",
    icon: "📸",
    name: "Frostagram",
    pitch: "Selfies with reindeer, emotes, filters, likes from strangers.",
    where: "Phone → Frostagram.",
    when: "Always (the feed needs a connection)",
    price: "Free",
    how: "Phone → Frostagram · C camera · Space snap",
    done: (c) => c.ach("fg_posts"),
    app: { id: "feed", label: "Open Frostagram" },
  },
  {
    id: "achv",
    group: "players",
    icon: "🏅",
    name: "Achievements + daily challenges",
    pitch: "Three challenges a day, rewards waiting in the app.",
    where: "Phone → Achievements.",
    when: "New challenges every day",
    price: "Free",
    how: "Phone → Achievements",
    app: { id: "achv", label: "Open Achievements" },
  },
  {
    id: "scores",
    group: "players",
    icon: "🏆",
    name: "Kunniataulu (leaderboards)",
    pitch: "Fastest skier, biggest perch, longest sled run. Your name, next to strangers' names.",
    where: "Phone → Kunniataulu.",
    when: "Always",
    price: "Free",
    how: "Phone → Kunniataulu",
    app: { id: "scores", label: "Open Kunniataulu" },
  },
  {
    id: "meet",
    group: "players",
    icon: "📊",
    name: "Kokoustila Poro (meeting room)",
    pitch: "A conference room in your hotel. Hold a stand-up on holiday. Your manager would be proud. Nobody else.",
    where: "Your hotel's conference wing, its own street door.",
    when: "Always",
    price: "Free",
    how: "E at the door · E on the wall screen: meeting clock · speakerphone: open mic",
    at: (c) => c.meet,
  },
  {
    id: "voice",
    group: "players",
    icon: "🎙",
    name: "Voice chat",
    pitch: "Talk out loud. Everyone near you hears it. So do the reindeer.",
    where: "Anywhere, online.",
    when: "When playing online",
    price: "Free",
    how: "Hold T to talk (touch: the TALK pill) · chat stays on Enter",
    open: (c) => c.online,
  },
  {
    id: "calls",
    group: "players",
    icon: "📞",
    name: "Phone calls",
    pitch: "Call a friend across the valley. Do not disturb is also an option. A good one.",
    where: "Phone → WhatsSnow → Calls.",
    when: "When playing online",
    price: "Free (roaming not included)",
    how: "Phone → WhatsSnow → Calls · pick a player",
    open: (c) => c.online,
    app: { id: "friends", label: "Open WhatsSnow" },
  },
  {
    id: "fight",
    group: "mischief",
    icon: "👊",
    name: "Bar fights",
    pitch: "Punch, shove, kick. The bouncers will help you leave.",
    where: "Anywhere, sadly.",
    when: "Always",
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
    where: "Behind anyone in a crowd.",
    when: "Always",
    price: "Poliisi interest",
    how: "E behind someone · E on someone knocked down",
    done: (c) => (c.s.crime?.wallets ?? 0) > 0,
  },
  {
    id: "busk",
    group: "mischief",
    icon: "🎻",
    name: "Busking + odd jobs",
    pitch: "Play for coins outside a bar, shovel snow, return bottles. Honest-ish money.",
    where: "The pavement outside the busiest bars.",
    when: "Best in the evening",
    price: "Earns money",
    how: "E at the busking spot",
    at: (c) => (c.crime?.busk[0] ? { x: c.crime.busk[0].x, z: c.crime.busk[0].z } : null),
    done: (c) => c.ach("busk"),
  },
  {
    id: "fence",
    group: "mischief",
    icon: "📦",
    name: "The fence",
    pitch: "A man behind the shop buys what you shouldn't have. No questions. Low prices.",
    where: "Round the back of the shop, by the bins.",
    when: "Always",
    price: "He sets them",
    how: "E at the bins",
    at: (c) => (c.crime?.fence ? { x: c.crime.fence.x, z: c.crime.fence.z } : null),
  },
  {
    id: "skirob",
    group: "mischief",
    icon: "🎿",
    name: "Ski robbery",
    pitch: "A skier fell over. Their skis didn't. Very bad manners. Very possible.",
    where: "Any piste, any fallen skier.",
    when: "Always",
    price: "Poliisi interest",
    how: "E on a downed skier · hold E: snatch",
  },
  {
    id: "bum",
    group: "mischief",
    icon: "🚬",
    name: "Bum a cigarette",
    pitch: "Out of smokes? Smokers stand outside every bar. Ask nicely. Or don't.",
    where: "Next to anyone smoking outdoors.",
    when: "When you're out of cigarettes",
    price: "Free (socially expensive)",
    how: "E next to a smoker",
  },
  {
    id: "pee",
    group: "mischief",
    icon: "💧",
    name: "Yellow snow",
    pitch: "Lamp posts, a contest, a lot of steam. The village committee has written letters.",
    where: "Anywhere outdoors.",
    when: "When nature calls",
    price: "Possibly a fine",
    how: "E (when you need to go)",
    done: (c) => (c.s.pee?.n ?? 0) > 0,
  },
];

export const activeEntries = (): GuideEntry[] => ENTRIES.filter((e) => e.on !== false);
