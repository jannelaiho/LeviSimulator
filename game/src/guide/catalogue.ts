/**
 * (guide) The one table behind "Visit Sirkka": every activity a visitor can do, grouped like a tourist-office
 * brochure. A new activity = one entry. Entries whose feature flag is off hide themselves (`on: false`).
 *
 * Positions are computed at runtime from the same sources the features use (venues, tour sites, minigame sites…),
 * so the guide never disagrees with the world. `at` null = anywhere / no start point (no map icon, no taxi).
 */
import type { SimState } from "../sim";
import type { loadWorld } from "../world";
type World = Awaited<ReturnType<typeof loadWorld>>;
import type { Places } from "../events/places";
import type { CrimeSpots } from "../player/crimeSpots";
import { TOURS, hourOpen, hoursText, type TourId } from "../tours/defs";
import { TOURS_ENABLED } from "../flags";
import { xcNet } from "../sim/xcTrack";
import { XC_ENABLED } from "../flags";
import { SLEDHILL_ENABLED } from "../flags";
import { T as SLED_HILL } from "../sledhill/site";
import { SNOWBALL_ENABLED } from "../flags";
import { RIDE_ENABLED } from "../flags";
import { CLIMB_ENABLED } from "../flags";
import { SEASON_ENABLED } from "../flags";
import { TUIKKU_ENABLED } from "../flags";
import { SOCIAL_ENABLED } from "../flags";
import { SKIROB_ENABLED } from "../flags";
import { VOICE_ENABLED } from "../flags";
import { CARDS_ENABLED } from "../flags";
import { ACHIEVEMENTS_ENABLED } from "../flags";
import { DAILY_ENABLED } from "../flags";
import { SCORES_ENABLED } from "../flags";
import { RADIO_ENABLED } from "../flags";
import { JOIN_ENABLED } from "../flags";
import { LOOT_ENABLED } from "../flags";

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
}

/** what the entries can read (src/guide/index.ts fills it once per use) */
export interface GuideCtx {
  s: SimState;
  world: World;
  /** game hour 0..24 */
  hour: number;
  places: Places | null;
  tourSpot: (id: TourId) => Pos | null;
  tourDesk: Pos | null;
  ice: Pos | null;
  molkky: Pos | null;
  fightSpot: Pos | null;
  crime: CrimeSpots | null;
  fireworks: Pos | null;
  /** (guide) Kokoustila Poro's street door (src/interiors/meetroom.ts) */
  meet: Pos | null;
  online: boolean;
  /** an achievement earned (any tier) by the character being played */
  ach: (id: string) => boolean;
  /** a personal best on a leaderboard exists */
  pb: (board: string) => boolean;
  /** a standing prompt was ever shown (levi.prompt.seen) */
  seen: (id: string) => boolean;
  /** a happening of this kind is on right now */
  live: (kind: string) => boolean;
  /** localStorage flag set */
  ls: (key: string) => boolean;
}

/** phone apps an entry can open */
export type GuideApp = "tours" | "ski" | "cards" | "achv" | "scores" | "feed" | "friends" | "map" | "taxi";

export interface GuideEntry {
  id: string;
  group: GroupId;
  /** map icon (canvas glyph; the phone strips it) */
  icon: string;
  name: string;
  pitch: string;
  where: string;
  when: string;
  price: string;
  /** controls, one short line */
  how: string;
  /** feature flag: false hides the entry everywhere */
  on?: boolean;
  /** start point (null = anywhere / nowhere fixed) */
  at?: (c: GuideCtx) => Pos | null;
  /** open right now? (undefined = always) */
  open?: (c: GuideCtx) => boolean;
  /** done at least once (undefined = we cannot tell) */
  done?: (c: GuideCtx) => boolean;
  /** an app that is the real front door */
  app?: { id: GuideApp; label: string };
  /** a suggestion line when it is relevant now; `dist` = "1.2 km west" style. null = no suggestion */
  tip?: (c: GuideCtx, dist: string) => string | null;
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
const rental = (c: GuideCtx) => venue(c.world, /./, "rental");
const between = (h: number, a: number, b: number) => (a <= b ? h >= a && h < b : h >= a || h < b);
const tour = (id: TourId, icon: string, pitch: string): GuideEntry => ({
  id: `tour.${id}`,
  group: "wild",
  icon,
  name: TOURS[id].name,
  pitch,
  where: "Safari base, 1 km west of the square. Free shuttle from the kiosk by the square.",
  when: hoursText(TOURS[id]),
  price: `€${TOURS[id].price}`,
  how: "Book in the Safaris app or at the kiosk, then follow the arrow.",
  on: TOURS_ENABLED,
  at: (c) => c.tourSpot(id),
  open: (c) => hourOpen(TOURS[id], c.hour),
  done: (c) => !!c.s.tours?.done?.[id] || c.ach(`tour_${id}`),
  app: { id: "tours", label: "Book (Safaris)" },
  tip: (c, d) => `${TOURS[id].name} runs until ${String(TOURS[id].to).padStart(2, "0")}:00. The base is ${d}.`,
});

export const ENTRIES: GuideEntry[] = [
  // ---------------------------------------------------------------- on the slopes
  {
    id: "ski",
    group: "slopes",
    icon: "⛷",
    name: "Downhill skiing",
    pitch: "Dozens of lifts, one mountain, a great deal of falling over.",
    where: "Ski Rental north of the hotels, or a SkiBuddy hut at any lift base.",
    when: "All day. Whiteouts put the upper lifts on hold.",
    price: "Skis €45 per trip · lift pass €62 per day",
    how: "Q skis on/off · E at a lift · W pole · A/D carve · S plough · Space jump",
    at: rental,
    done: (c) => c.ach("km_down") || c.ach("lifts"),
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
    price: "Track free · XC skis €29–32",
    how: "Tap W in rhythm · Space double-pole · E at the start: time trial",
    on: XC_ENABLED,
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
    pitch: "Gates, a clock and €150 for whoever misses the fewest.",
    where: "Race office at the top of the course.",
    when: "Daily 13:00–15:00",
    price: "Free · prize €150",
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
    when: "Daily 15:30–17:00",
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
    on: SLEDHILL_ENABLED,
    at: () => ({ x: SLED_HILL.x, z: SLED_HILL.z }),
    done: (c) => c.pb("sled.speed") || c.pb("sled.dist") || c.ls("levi.sled.hint"),
    tip: (c, d) => (c.hour >= 9 && c.hour < 21.5 ? `Kelkkamäki, the sled hill, is ${d}. Sleds are free. Dignity is not.` : null),
  },
  // ---------------------------------------------------------------- out in the wild
  tour("husky", "🐕", "Drive your own dog team round the forest loop. Six dogs, one opinion each."),
  tour("safari", "🏍", "A guided snowmobile convoy to the lean-to. Stay behind Jorma. Sausage included."),
  tour("reindeer", "🦌", "A slow sleigh lap behind Tauno, lichen for the herd, hot juice in the kota."),
  {
    ...tour("aurora", "🌌", "Out to the dark lake shore to wait for the northern lights. Nature guarantees nothing."),
    tip: (c, d) => (between(c.hour, 17, 6) ? `The aurora hunt runs tonight until 06:00. The base is ${d}.` : null),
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
    how: "Hold I: draw · G/right mouse aim · F/left mouse fire · E on a hunter: join · E on the kill: take it",
    at: rental,
    open: (c) => c.hour >= 8 && c.hour < 16.5,
    done: (c) => c.ach("hunt") || c.ls("levisim.hunt"),
    tip: (c, d) => (c.hour >= 8 && c.hour < 15 ? `Hunting season is open. Licences at Erä-Pöllö (Ski Rental back counter), ${d}.` : null),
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
    id: "ride",
    group: "wild",
    icon: "🦌",
    name: "Ride a reindeer",
    pitch: "They all belong to someone. Some of them let you anyway.",
    where: "Any herd by the roads, or the paddock at the safari base (Antti charges €25 if you ride off with one).",
    when: "Always",
    price: "Free (mostly)",
    how: "E mount · W walk · Shift gallop · S whoa · Q pat",
    on: RIDE_ENABLED,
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
    on: CLIMB_ENABLED,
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
    how: "E at a vehicle · W/S throttle · A/D steer · Q horn",
    at: (c) => {
      const v = c.world.features.spawns.find((q) => q.id === "village");
      return v ? { x: v.x, z: v.z } : null;
    },
    done: (c) => c.ach("drive") || c.ach("snowmobile") || c.ach("kicksled"),
  },
  {
    // (loot) findable items (src/loot)
    id: "loot",
    group: "wild",
    icon: "🔦",
    name: "Finders keepers",
    pitch: "Frozen pike, hockey sticks, headlamps, lost wallets. Lying around. Whoever finds it first keeps it.",
    where: "Fire sites, woodpiles, behind bars, lift huts, lakes, roofs.",
    when: "New finds every day",
    price: "Free",
    how: "Look for a sparkle · E pick up · Q put down",
    on: LOOT_ENABLED,
    done: (c) => (c.s.loot?.taken.length ?? 0) > 0 || (c.s.loot?.pocket.length ?? 0) > 0,
  },
  // ---------------------------------------------------------------- in the village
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
    price: "Free · winners get Bufo packs",
    how: "R scoop · hold R big ball · R/left mouse throw · E at the sign: join",
    on: SNOWBALL_ENABLED,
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
    id: "happenings",
    group: "village",
    icon: "★",
    name: "Today in Levi",
    pitch: "Reindeer races, Santa, ice sculptures, a torch run, fireworks. The schedule is on the map.",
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
    on: SEASON_ENABLED,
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
    on: TUIKKU_ENABLED,
    at: (c) => venue(c.world, /tuikku/i),
  },
  {
    id: "transport",
    group: "village",
    icon: "🚕",
    name: "Taxi + ski bus",
    pitch: "Ruber takes you anywhere for a fee. The ski bus is €4, free with a lift pass.",
    where: "Ruber: the phone. Ski bus: any stop when the coach is there.",
    when: "Always · taxi night surcharge after 22",
    price: "Taxi from €9 · bus €4",
    how: "Phone → Ruber · E at a bus stop",
    on: JOIN_ENABLED,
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
    on: RADIO_ENABLED,
  },
  // ---------------------------------------------------------------- nightlife
  {
    id: "bar",
    group: "night",
    icon: "🍺",
    name: "Bars: darts + arm wrestling",
    pitch: "Every bar has a games room. Bet on yourself. Lose to a forestry worker.",
    where: "The back room of any bar.",
    when: "Always · busiest after 15:00 (après-ski)",
    price: "Bets €0–20",
    how: "E at the dartboard or the table",
    at: (c) => kindNear(c, "bar"),
    done: (c) => c.ach("darts") || c.ach("arm"),
    tip: (c, d) => (c.hour >= 15 || c.hour < 2 ? `Après-ski is on. The nearest bar with darts is ${d}.` : null),
  },
  {
    id: "shotski",
    group: "night",
    icon: "🥃",
    name: "Shotski",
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
    open: (c) => c.hour >= 21 || c.hour < 3.5,
    done: (c) => c.ach("kippis") || c.ach("legend"),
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
    how: "Hold Y: emote wheel → Start a conga · E at a line's tail: join · Space kick",
    done: (c) => c.ach("conga"),
  },
  {
    id: "gig",
    group: "night",
    icon: "🎸",
    name: "Live at the Areena",
    pitch: "Tonight's band at the concert hall. Mosh responsibly.",
    where: "Hullu Porsas Areena.",
    when: "Nightly 21:00–02:00",
    price: "Free",
    how: "E at the door",
    at: (c) => pt(c.places?.arena?.door),
    open: (c) => c.live("live"),
    tip: (c, d) => (c.live("live") ? `There's a live gig at the Areena right now, ${d}.` : null),
  },
  // ---------------------------------------------------------------- with other players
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
    on: SOCIAL_ENABLED,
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
    id: "cards",
    group: "players",
    icon: "🐸",
    name: "Bufo cards",
    pitch: "Collect, rip packs, trade with other players. Packs come from contests and achievements.",
    where: "Phone → Bufo Album.",
    when: "Always",
    price: "Packs are earned",
    how: "Phone → Bufo Album",
    on: CARDS_ENABLED,
    done: (c) => c.ach("packs") || c.ach("cards"),
    app: { id: "cards", label: "Open the album" },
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
    on: ACHIEVEMENTS_ENABLED || DAILY_ENABLED,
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
    on: SCORES_ENABLED,
    app: { id: "scores", label: "Open Kunniataulu" },
  },
  {
    // (guide) the meeting room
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
    // (guide) voice: shown whenever VOICE_ENABLED is on (live), hidden in builds where it is off
    id: "voice",
    group: "players",
    icon: "🎙",
    name: "Voice chat",
    pitch: "Talk out loud. Everyone near you hears it. So do the reindeer.",
    where: "Anywhere, online.",
    when: "When playing online",
    price: "Free",
    how: "Hold T to talk (touch: the TALK pill) · chat stays on Enter",
    on: VOICE_ENABLED,
    open: (c) => c.online,
  },
  {
    // (guide)
    id: "calls",
    group: "players",
    icon: "📞",
    name: "Phone calls",
    pitch: "Call a friend across the valley. Do not disturb is also an option. A good one.",
    where: "Phone → WhatsSnow → Calls.",
    when: "When playing online",
    price: "Free (roaming not included)",
    how: "Phone → WhatsSnow → Calls · pick a player",
    on: VOICE_ENABLED,
    open: (c) => c.online,
    app: { id: "friends", label: "Open WhatsSnow" },
  },
  // ---------------------------------------------------------------- mischief
  {
    id: "fight",
    group: "mischief",
    icon: "👊",
    name: "Bar fights",
    pitch: "Punch, shove, kick. The bouncers will help you leave.",
    where: "Anywhere, sadly.",
    when: "Always",
    price: "Fines, bans, a night in the putka",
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
    price: "Heat",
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
    price: "Heat",
    how: "E on a downed skier · hold E: snatch",
    on: SKIROB_ENABLED,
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

/** the entries whose feature is on */
export const activeEntries = (): GuideEntry[] => ENTRIES.filter((e) => e.on !== false);
