/**
 * (achv) The achievement catalogue: plain data, no DOM, no three.js.
 *
 * Every achievement reads ONE metric (src/achievements/metrics.ts says where each metric comes from) and is earned when
 * the metric reaches its threshold. Tiered ones have up to three thresholds (bronze / silver / gold); each tier is
 * earned, scored and rewarded on its own. `n` may be a string: a count only known from the world data (all lifts,
 * all venues), resolved through Targets.
 *
 * Features behind a flag only get their achievements when the flag is on (`on`), so nothing unreachable is listed.
 */
import { TOURS_ENABLED } from "../flags";
import { CARDS_ENABLED } from "../flags";
import { SCORES_ENABLED } from "../flags";
import { XC_ENABLED } from "../flags";
import { FOREST_LIFE } from "../npc/forestLife";

export type Group =
  | "Slopes"
  | "Cross-country"
  | "Après-ski"
  | "Village life"
  | "Wilderness and hunting"
  | "Fishing"
  | "Vehicles"
  | "Trouble with the law"
  | "Tours"
  | "Collecting"
  | "Multiplayer"
  | "Frostagram" // (frosta)
  | "Secrets";

export const GROUPS: Group[] = [
  "Slopes",
  "Cross-country",
  "Après-ski",
  "Village life",
  "Wilderness and hunting",
  "Fishing",
  "Vehicles",
  "Trouble with the law",
  "Tours",
  "Collecting",
  "Multiplayer",
  "Frostagram",
  "Secrets",
]; // (frosta) Frostagram

/** What a tier hands over when claimed in the app. */
export interface Reward {
  /** bufo card packs (src/cards; the unopened-pack cap applies: what doesn't fit waits) */
  packs?: number;
  /** euros into the wallet */
  money?: number;
  /** a day lift pass (only handed over when you don't already hold one) */
  pass?: boolean;
  /** an outfit id (src/sim/progress.ts REWARDS / src/profiles/look.ts REWARD_LOOKS), worn from the Profile app */
  look?: string;
}

export interface AchDef {
  id: string;
  group: Group;
  name: string;
  /** one line; "{n}" is replaced by the tier's threshold (shown with `unit` / `scale`) */
  desc: string;
  /** metric key (metrics.ts) */
  m: string;
  /** threshold(s): one = a single achievement, two or three = tiers */
  n: (number | string)[];
  /** points per tier (the achievement-points leaderboard) */
  pts: number[];
  /** reward per tier */
  rw: Reward[];
  /** shown as "???" until earned */
  hidden?: boolean;
  /** the game already announces this moment with its own "★" toast (party / happenings / quests): no second toast */
  echo?: boolean;
  /** display: metric value × scale, with this unit ("km", "km/h") */
  unit?: string;
  scale?: number;
  /** the feature it belongs to is switched on */
  on?: boolean;
}

/** counts only known from the world (resolved by the glue from world data; tests pass their own) */
export interface Targets {
  lifts: number;
  venues: number;
}

export const TIER_NAMES = ["Bronze", "Silver", "Gold"];

// ---- reward scale: easy / medium / hard / very hard
const E: Reward = { money: 25 };
const M: Reward = { packs: 1, money: 40 };
const H: Reward = { packs: 2, money: 100 };
const X: Reward = { packs: 3, money: 200 };
const T3 = [5, 10, 25];
const R3 = [E, M, X];

/** outfit unlocks (ids also listed in src/sim/progress.ts REWARDS and src/profiles/look.ts REWARD_LOOKS) */
export const ACH_LOOKS = [
  "achv_gold_skis",
  "achv_gold_beanie",
  "achv_bib",
  "achv_aurora_scarf",
  "achv_sauna_hat",
  "achv_poro_parka",
  "achv_hivis",
  "achv_midnight",
];

const DEFS: AchDef[] = [
  // ------------------------------------------------------------------ Slopes
  {
    id: "km_down",
    group: "Slopes",
    name: "Vertical Tourist",
    desc: "Ski {n} on downhill skis. The lifts did the climbing; you take the credit.",
    m: "km_down",
    n: [5000, 25000, 100000],
    unit: "km",
    scale: 0.001,
    pts: T3,
    rw: [E, M, { ...X, look: "achv_gold_skis" }],
  },
  {
    id: "black",
    group: "Slopes",
    name: "Black Is the New Blue",
    desc: "Ski 200 m of a black run without asking if it is too late to turn back.",
    m: "black_m",
    n: [200],
    pts: [10],
    rw: [M],
  },
  { id: "pistes", group: "Slopes", name: "Piste Collector", desc: "Ski {n} different downhill runs.", m: "pistes", n: [5, 15, 40], pts: T3, rw: R3 },
  {
    id: "lifts",
    group: "Slopes",
    name: "Lift Spotter",
    desc: "Ride {n} different lifts. Magic carpets count. Pride does not.",
    m: "lifts",
    n: [3, 12, "lifts"],
    pts: T3,
    rw: [{ pass: true, money: 10 }, M, { ...X, look: "achv_poro_parka" }],
  },
  {
    id: "speed",
    group: "Slopes",
    name: "Terminal Tourist",
    desc: "Hold {n} on skis for half a second. Tuck, point, hope.",
    m: "b:ski.speed",
    n: [40, 70, 100],
    unit: "km/h",
    pts: T3,
    rw: [E, M, { ...X, look: "achv_gold_beanie" }],
    on: SCORES_ENABLED,
  },
  {
    id: "jump",
    group: "Slopes",
    name: "Frequent Flyer",
    desc: "Land a {n} jump on downhill skis and ski away from it.",
    m: "b:ski.jump",
    n: [10, 25, 50],
    unit: "m",
    pts: T3,
    rw: R3,
    on: SCORES_ENABLED,
  },
  {
    id: "trick",
    group: "Slopes",
    name: "Style Points",
    desc: "Land a single trick worth {n}.",
    m: "b:ski.trick",
    n: [100, 250, 500],
    unit: "pts",
    pts: T3,
    rw: R3,
    on: SCORES_ENABLED,
  },
  {
    id: "combo",
    group: "Slopes",
    name: "Chain Reaction",
    desc: "Build a trick combo worth 1 000 points before anything goes wrong.",
    m: "combo",
    n: [1000],
    pts: [25],
    rw: [H],
  },
  {
    id: "yard",
    group: "Slopes",
    name: "Yard Sale",
    desc: "Crash on skis {n}. Skis here, poles there, dignity somewhere uphill.",
    m: "crashes",
    n: [1, 25, 100],
    unit: "×",
    pts: T3,
    rw: [E, { pass: true, money: 20 }, H],
  },
  {
    id: "butt",
    group: "Slopes",
    name: "Bum Run",
    desc: "Slide 200 m down the hill on your backside. Technically skiing.",
    m: "butt_m",
    n: [200],
    pts: [10],
    rw: [M],
  },
  {
    id: "liftdrop",
    group: "Slopes",
    name: "Early Exit",
    desc: "Leave a lift before the top station does it for you.",
    m: "liftdrop",
    n: [1],
    pts: [10],
    rw: [M],
  },
  {
    id: "slalom",
    group: "Slopes",
    name: "Gate Expectations",
    desc: "Finish the slalom happening. All the gates, roughly.",
    m: "r:ski.slalom",
    n: [1],
    pts: [10],
    rw: [M],
  },
  {
    id: "bigair",
    group: "Slopes",
    name: "Send It",
    desc: "Score 20 or more from the Big Air judges.",
    m: "b:ski.bigair",
    n: [20],
    pts: [25],
    rw: [{ packs: 2, money: 60, look: "achv_bib" }],
  },

  // ------------------------------------------------------------------ Cross-country
  {
    id: "xc_km",
    group: "Cross-country",
    name: "Sisu Mileage",
    desc: "Cover {n} on cross-country skis. Nobody is watching. That is the point.",
    m: "km_xc",
    n: [3000, 15000, 50000],
    unit: "km",
    scale: 0.001,
    pts: T3,
    rw: R3,
    on: XC_ENABLED,
  },
  {
    id: "xc_trial",
    group: "Cross-country",
    name: "Out and Back",
    desc: "Finish the cross-country time trial.",
    m: "xc_done",
    n: [1],
    pts: [5],
    rw: [E],
    on: XC_ENABLED,
  },
  {
    id: "xc_pappa",
    group: "Cross-country",
    name: "Overtaking Pappa",
    desc: "Beat Pappa Pertti in the time trial. He will blame his wax.",
    m: "xc_pappa",
    n: [1],
    pts: [25],
    rw: [H],
    on: XC_ENABLED,
  },

  // ------------------------------------------------------------------ Après-ski
  {
    id: "drinks",
    group: "Après-ski",
    name: "Hydration Strategy",
    desc: "Have {n} over your stay. Not all of them water.",
    m: "drinks",
    n: [10, 50, 200],
    unit: "drinks",
    pts: T3,
    rw: R3,
  },
  {
    id: "legend",
    group: "Après-ski",
    name: "Certified Lapland Legend",
    desc: "Ten drinks in one game day. The locals whisper your name, mostly to each other.",
    m: "party:d10",
    n: [1],
    pts: [10],
    rw: [M],
    echo: true,
  },
  {
    id: "contest",
    group: "Après-ski",
    name: "Honorary Local",
    desc: "Win a drinking contest against a Finn. Do not try this at home.",
    m: "party:contest",
    n: [1],
    pts: [25],
    rw: [H],
    echo: true,
  },
  {
    id: "regular",
    group: "Après-ski",
    name: "Part of the Furniture",
    desc: "Drink twelve times at the same place. They named a stool after you.",
    m: "party:reg12",
    n: [1],
    pts: [10],
    rw: [M],
    echo: true,
  },
  {
    id: "crawl",
    group: "Après-ski",
    name: "Bar Crawl",
    desc: "Drink at {n} different venues between 06:00 and 06:00.",
    m: "crawl",
    n: [3, 6, 10],
    unit: "venues",
    pts: T3,
    rw: [E, M, H],
  },
  {
    id: "shotski",
    group: "Après-ski",
    name: "Shot Ski",
    desc: "Finish {n}. Synchronised drinking is a team sport.",
    m: "shotski",
    n: [1, 10],
    unit: "shot ski rounds",
    pts: [5, 10],
    rw: [E, M],
  },
  { id: "conga", group: "Après-ski", name: "Conga Commander", desc: "Lead a conga line of {n}.", m: "conga", n: [5, 12, 25], unit: "people", pts: T3, rw: R3 },
  {
    id: "karaoke",
    group: "Après-ski",
    name: "Main Character",
    desc: "Sing karaoke. The room will remember, unfortunately.",
    m: "karaoke",
    n: [1],
    pts: [5],
    rw: [E],
  },
  {
    id: "kippis",
    group: "Après-ski",
    name: "A Round for the House",
    desc: "Buy a round for the whole bar. Fourteen new best friends.",
    m: "kippis",
    n: [1],
    pts: [10],
    rw: [M],
  },
  {
    id: "blackout",
    group: "Après-ski",
    name: "Horizontal Après",
    desc: "Black out {n} and wake up somewhere you did not plan to.",
    m: "blackout",
    n: [1, 5],
    unit: "×",
    pts: [5, 10],
    rw: [E, M],
  },

  // ------------------------------------------------------------------ Village life
  { id: "venues", group: "Village life", name: "Door to Door", desc: "Step inside {n} different venues.", m: "venues", n: [5, 15, "venues"], pts: T3, rw: R3 },
  { id: "sauna", group: "Village life", name: "Löyly Initiate", desc: "Take a sauna. Top bench, if you dare.", m: "sauna", n: [1], pts: [5], rw: [E] },
  {
    id: "avanto",
    group: "Village life",
    name: "Ice-hole Habit",
    desc: "Dip into the avanto {n}. The heart restarts every time.",
    m: "avanto",
    n: [1, 10],
    unit: "×",
    pts: [5, 25],
    rw: [M, { packs: 2, money: 80, look: "achv_sauna_hat" }],
  },
  {
    id: "quests",
    group: "Village life",
    name: "Odd-Job Tourist",
    desc: "Finish {n} for the villagers.",
    m: "quests",
    n: [1, 10, 30],
    unit: "quests",
    pts: T3,
    rw: R3,
  },
  {
    id: "all_quests",
    group: "Village life",
    name: "Honorary Sirkka Local",
    desc: "Help every single person in the village.",
    m: "quest:__all",
    n: [1],
    pts: [25],
    rw: [X],
    echo: true,
  },
  {
    id: "happenings",
    group: "Village life",
    name: "Joiner",
    desc: "Turn up to {n} different kinds of happening.",
    m: "hap_kinds",
    n: [1, 5, 10],
    unit: "kinds",
    pts: T3,
    rw: R3,
  },
  { id: "darts", group: "Village life", name: "Pub League Material", desc: "Win a game of darts against a local.", m: "darts", n: [1], pts: [10], rw: [M] },
  { id: "arm", group: "Village life", name: "Forearm Diplomacy", desc: "Win an arm-wrestling match.", m: "arm", n: [1], pts: [10], rw: [M] },
  { id: "molkky", group: "Village life", name: "Mölkky Menace", desc: "Win {n} of mölkky.", m: "molkky", n: [1, 5], unit: "games", pts: [5, 10], rw: [E, M] },
  {
    id: "busk",
    group: "Village life",
    name: "Street Performer",
    desc: "Earn a coin busking. Art is never free; it is about €1.",
    m: "busk",
    n: [1],
    pts: [5],
    rw: [E],
  },
  {
    id: "taxi",
    group: "Village life",
    name: "Ride Hailer",
    desc: "Take a Ruber taxi. Five stars for the driver are mandatory.",
    m: "taxi",
    n: [1],
    pts: [5],
    rw: [E],
  },
  { id: "broke", group: "Village life", name: "Lapland Prices", desc: "Get down to your last euro.", m: "broke", n: [1], pts: [5], rw: [{ money: 30 }] },
  { id: "skills", group: "Village life", name: "Renaissance Tourist", desc: "Reach level 3 in every skill.", m: "skill_min", n: [3], pts: [25], rw: [X] },

  // ------------------------------------------------------------------ Wilderness and hunting
  {
    id: "aurora",
    group: "Wilderness and hunting",
    name: "Green Sky Thinking",
    desc: "Watch the northern lights from outdoors for half a minute.",
    m: "aurora_s",
    n: [30],
    pts: [10],
    rw: [{ packs: 1, money: 30, look: "achv_aurora_scarf" }],
  },
  {
    id: "summit_night",
    group: "Wilderness and hunting",
    name: "Fell Top After Dark",
    desc: "Stand on the summit between 22:00 and 04:00. Bring a torch, or don't.",
    m: "summit_night",
    n: [1],
    pts: [25],
    rw: [{ packs: 2, money: 50, look: "achv_midnight" }],
  },
  {
    id: "thin_ice",
    group: "Wilderness and hunting",
    name: "Thin Ice",
    desc: "Fall through the ice on a lake. The fishermen saw nothing.",
    m: "plunges",
    n: [1],
    pts: [5],
    rw: [E],
  },
  {
    id: "hunt",
    group: "Wilderness and hunting",
    name: "Licensed and Dangerous",
    desc: "Make a legal kill: hunting card, day permit, the right animal.",
    m: "hunt_legal",
    n: [1],
    pts: [10],
    rw: [M],
    on: FOREST_LIFE,
  },
  {
    id: "moose",
    group: "Wilderness and hunting",
    name: "Big Game, Bigger Paperwork",
    desc: "Take a moose with a permit and a hunting party.",
    m: "r:hunt.moose",
    n: [1],
    pts: [25],
    rw: [H],
  },
  {
    id: "deer_throw",
    group: "Wilderness and hunting",
    name: "Poro Pelter",
    desc: "Hit a reindeer with something thrown. It will remember your face.",
    m: "deer_throw",
    n: [1],
    pts: [5],
    rw: [E],
  },

  // ------------------------------------------------------------------ Fishing
  { id: "fish", group: "Fishing", name: "Pilkki Patience", desc: "Catch {n} through the ice.", m: "fish", n: [1, 20, 100], unit: "fish", pts: T3, rw: R3 },
  {
    id: "fish_kg",
    group: "Fishing",
    name: "The One That Didn't Get Away",
    desc: "Land a fish of {n}.",
    m: "fish_kg",
    n: [1, 3, 6],
    unit: "kg",
    pts: T3,
    rw: [E, M, H],
  },
  { id: "species", group: "Fishing", name: "Full Tackle Box", desc: "Catch five different species.", m: "species", n: [5], pts: [25], rw: [H] },

  // ------------------------------------------------------------------ Vehicles
  {
    id: "drive",
    group: "Vehicles",
    name: "Licence to Slide",
    desc: "Get behind the wheel, or the handlebars, of anything.",
    m: "drove",
    n: [1],
    pts: [5],
    rw: [E],
  },
  {
    id: "motor_pool",
    group: "Vehicles",
    name: "Motor Pool",
    desc: "Drive {n} different kinds of vehicle.",
    m: "v_kinds",
    n: [3, 5],
    unit: "kinds",
    pts: [10, 25],
    rw: [M, H],
  },
  { id: "snowmobile", group: "Vehicles", name: "Two-Stroke Tourist", desc: "Drive a snowmobile.", m: "v:snowmobile", n: [1], pts: [5], rw: [E] },
  { id: "kicksled", group: "Vehicles", name: "Potkukelkka Pilot", desc: "Push a kicksled somewhere. Anywhere.", m: "v:kicksled", n: [1], pts: [5], rw: [E] },
  { id: "rollover", group: "Vehicles", name: "Wrong Side Up", desc: "Roll a vehicle onto its side or roof.", m: "v_flip", n: [1], pts: [10], rw: [M] },
  {
    id: "v_air",
    group: "Vehicles",
    name: "Unscheduled Flight",
    desc: "Get a vehicle completely airborne for a whole second.",
    m: "v_air",
    n: [1],
    pts: [10],
    rw: [M],
  },

  // ------------------------------------------------------------------ Trouble with the law
  {
    id: "arrests",
    group: "Trouble with the law",
    name: "Known to the Poliisi",
    desc: "Get arrested {n}.",
    m: "arrests",
    n: [1, 5, 15],
    unit: "×",
    pts: T3,
    rw: [E, { ...M, look: "achv_hivis" }, H],
  },
  { id: "putka", group: "Trouble with the law", name: "Drunk Tank", desc: "Spend a night in the putka.", m: "putka", n: [1], pts: [10], rw: [M] },
  {
    id: "licence",
    group: "Trouble with the law",
    name: "Rattijuoppo",
    desc: "Lose your licence for drunk driving. Ruber exists for a reason.",
    m: "licence",
    n: [1],
    pts: [10],
    rw: [M],
  },
  { id: "patrol", group: "Trouble with the law", name: "Ski Patrol Special", desc: "Get fined by the ski patrol.", m: "patrol", n: [1], pts: [5], rw: [E] },
  {
    id: "bounced",
    group: "Trouble with the law",
    name: "Carried Out",
    desc: "Leave a bar in the arms of the bouncer.",
    m: "eject",
    n: [1],
    pts: [10],
    rw: [M],
  },
  {
    id: "wanted3",
    group: "Trouble with the law",
    name: "Most Wanted (Locally)",
    desc: "Reach three stars of poliisi interest.",
    m: "wanted",
    n: [3],
    pts: [10],
    rw: [M],
  },
  { id: "escape", group: "Trouble with the law", name: "Sirkka's Finest Gave Up", desc: "Lose a poliisi pursuit.", m: "escaped", n: [1], pts: [10], rw: [M] },
  {
    id: "knockdowns",
    group: "Trouble with the law",
    name: "Knockout Artist",
    desc: "Knock somebody down {n}. Snow is soft. Mostly.",
    m: "knockdowns",
    n: [1, 10],
    unit: "×",
    pts: [5, 10],
    rw: [E, M],
  },

  // ------------------------------------------------------------------ Tours
  { id: "tour_husky", group: "Tours", name: "Mush!", desc: "Finish the husky safari.", m: "tour:husky", n: [1], pts: [5], rw: [E], on: TOURS_ENABLED },
  {
    id: "tour_safari",
    group: "Tours",
    name: "Duckling",
    desc: "Finish the snowmobile safari.",
    m: "tour:safari",
    n: [1],
    pts: [5],
    rw: [E],
    on: TOURS_ENABLED,
  },
  {
    id: "tour_reindeer",
    group: "Tours",
    name: "Poronkusema",
    desc: "Finish the reindeer farm visit.",
    m: "tour:reindeer",
    n: [1],
    pts: [5],
    rw: [E],
    on: TOURS_ENABLED,
  },
  {
    id: "tour_aurora",
    group: "Tours",
    name: "Guaranteed Northern Lights",
    desc: "Go on the aurora hunt. The guarantee is: no refunds.",
    m: "tour:aurora",
    n: [1],
    pts: [5],
    rw: [E],
    on: TOURS_ENABLED,
  },
  { id: "tours_all", group: "Tours", name: "Brochure Completed", desc: "Do all four tours.", m: "tour_kinds", n: [4], pts: [25], rw: [X], on: TOURS_ENABLED },
  {
    id: "musher_fall",
    group: "Tours",
    name: "Rule One",
    desc: "Fall off the dog sled. The dogs carried on without you.",
    m: "mem:musherFall",
    n: [1],
    pts: [10],
    rw: [M],
    on: TOURS_ENABLED,
  },
  {
    id: "musher_fast",
    group: "Tours",
    name: "Iditarod Material",
    desc: "Husky loop in under 1:50.",
    m: "mem:musherFast",
    n: [1],
    pts: [25],
    rw: [H],
    on: TOURS_ENABLED,
  },
  {
    id: "killswitch",
    group: "Tours",
    name: "Kill Switch",
    desc: "Have the guide switch your snowmobile off for you.",
    m: "mem:killswitch",
    n: [1],
    pts: [10],
    rw: [M],
    on: TOURS_ENABLED,
  },

  // ------------------------------------------------------------------ Collecting
  {
    id: "packs",
    group: "Collecting",
    name: "Pack Rat",
    desc: "Open {n}.",
    m: "packs_opened",
    n: [1, 10, 50],
    unit: "bufo packs",
    pts: T3,
    rw: [E, M, X],
    on: CARDS_ENABLED,
  },
  {
    id: "cards",
    group: "Collecting",
    name: "Bufologist",
    desc: "Collect {n}.",
    m: "cards",
    n: [25, 150, 500],
    unit: "different bufo cards",
    pts: T3,
    rw: [E, M, X],
    on: CARDS_ENABLED,
  },
  { id: "cabinet", group: "Collecting", name: "Trophy Cabinet", desc: "Earn {n}.", m: "earned", n: [10, 30, 60], unit: "achievements", pts: T3, rw: [M, H, X] },

  // ------------------------------------------------------------------ Multiplayer
  { id: "mp_online", group: "Multiplayer", name: "Not Alone Out Here", desc: "Play online in a room with another player.", m: "mp", n: [1], pts: [5], rw: [E] },
  { id: "coop", group: "Multiplayer", name: "Better Together", desc: "Finish a co-op quest.", m: "coop", n: [1], pts: [10], rw: [M] },
  {
    id: "passenger",
    group: "Multiplayer",
    name: "Backseat Driver",
    desc: "Ride as a passenger in another player's vehicle.",
    m: "ride",
    n: [1],
    pts: [10],
    rw: [M],
  },
  { id: "ping", group: "Multiplayer", name: "Meet Me There", desc: "Drop a meet-up ping while online.", m: "t:ping", n: [1], pts: [5], rw: [E] },
  {
    id: "plus_ones",
    group: "Multiplayer",
    name: "Plus Ones",
    desc: "Go to a happening together with other players.",
    m: "t:together",
    n: [1],
    pts: [10],
    rw: [M],
  },

  // ------------------------------------------------------------------ (frosta) Frostagram (online: the shared feed; counted in src/player/frostafeed.ts)
  {
    id: "fg_posts",
    group: "Frostagram",
    name: "Content Creator",
    desc: "Post {n} to Frostagram. Posts within three minutes of the last one don't count.",
    m: "fg_posts",
    n: [1, 10, 50],
    unit: "photos",
    pts: T3,
    rw: [E, M, X],
  },
  {
    id: "fg_best",
    group: "Frostagram",
    name: "Locally Famous",
    desc: "Get {n} from other people on one post. Liking your own does not count. We checked.",
    m: "fg_best",
    n: [5, 25],
    unit: "likes",
    pts: [10, 25],
    rw: [M, H],
  },
  {
    id: "fg_liked",
    group: "Frostagram",
    name: "Double-Tap Diplomacy",
    desc: "Like {n} by other people. Spread the warmth; it is −25 °C.",
    m: "fg_liked",
    n: [20],
    unit: "posts",
    pts: [10],
    rw: [M],
  },
  {
    id: "fg_days",
    group: "Frostagram",
    name: "Consistent Grid",
    desc: "Post to Frostagram on {n}.",
    m: "fg_days",
    n: [3, 7],
    unit: "different days",
    pts: [10, 25],
    rw: [M, H],
  },
  {
    id: "fg_deer",
    group: "Frostagram",
    name: "Poro Paparazzi",
    desc: "Post a snap with a reindeer in frame. It did not sign a release.",
    m: "fg_deer",
    n: [1],
    pts: [10],
    rw: [M],
    on: FOREST_LIFE,
  },
  {
    id: "fg_animals",
    group: "Frostagram",
    name: "Nature Documentary",
    desc: "Post snaps with {n} in frame.",
    m: "fg_animals",
    n: [3, 6],
    unit: "different kinds of animal",
    pts: [10, 25],
    rw: [M, H],
    on: FOREST_LIFE,
  },

  // ------------------------------------------------------------------ Secrets (hidden until earned)
  {
    id: "golden_perch",
    group: "Secrets",
    name: "Kultaahven",
    desc: "Catch the golden perch. Pilkki-Pekka weighs it three times.",
    m: "fish:kultaahven",
    n: [1],
    pts: [25],
    rw: [H],
    hidden: true,
  },
  {
    id: "bear",
    group: "Secrets",
    name: "It Charged First",
    desc: "Survive a bear by the only legal route there is.",
    m: "r:hunt.bear",
    n: [1],
    pts: [25],
    rw: [H],
    hidden: true,
  },
  { id: "deer_punch", group: "Secrets", name: "Bad Idea, Well Executed", desc: "Punch a reindeer.", m: "deer_punch", n: [1], pts: [15], rw: [M], hidden: true },
  {
    id: "ski_bus",
    group: "Secrets",
    name: "Technically on the Bus",
    desc: "Get run over by the ski bus.",
    m: "t:bus",
    n: [1],
    pts: [15],
    rw: [{ pass: true, money: 40 }],
    hidden: true,
  },
  {
    id: "corduroy",
    group: "Secrets",
    name: "Human Corduroy",
    desc: "Get groomed by a piste groomer.",
    m: "t:groomer",
    n: [1],
    pts: [15],
    rw: [M],
    hidden: true,
  },
  { id: "groomer", group: "Secrets", name: "Night Shift", desc: "Drive a piste groomer.", m: "v:snowcat", n: [1], pts: [15], rw: [M], hidden: true },
  {
    id: "police_van",
    group: "Secrets",
    name: "Borrowed Authority",
    desc: "Drive off in a poliisi vehicle.",
    m: "v:police",
    n: [1],
    pts: [25],
    rw: [H],
    hidden: true,
  },
  { id: "sunk", group: "Secrets", name: "Submarine Mode", desc: "Lose a vehicle to the lake.", m: "sunk", n: [1], pts: [15], rw: [M], hidden: true },
  {
    id: "popsicle",
    group: "Secrets",
    name: "Popsicle",
    desc: "Get fished out of a lake by the rescue service.",
    m: "rescued",
    n: [1],
    pts: [15],
    rw: [M],
    hidden: true,
  },
  {
    id: "coal",
    group: "Secrets",
    name: "Naughty List",
    desc: "Get a lump of coal from Joulupukki.",
    m: "hap:coal",
    n: [1],
    pts: [15],
    rw: [M],
    hidden: true,
    echo: true,
  },
  {
    id: "friendly_fire",
    group: "Secrets",
    name: "Friendly Fire",
    desc: "Get run over by another player.",
    m: "t:pvp_car",
    n: [1],
    pts: [15],
    rw: [M],
    hidden: true,
  },
];

/** The catalogue for this build: features that are switched off contribute nothing. */
export const ACHIEVEMENTS: AchDef[] = DEFS.filter((d) => d.on !== false);
export const ACH_BY_ID = new Map(ACHIEVEMENTS.map((d) => [d.id, d]));

/** Resolve a threshold (numbers, or a world count by name). */
export function need(d: AchDef, tier: number, t: Targets): number {
  const v = d.n[tier];
  if (typeof v === "number") return v;
  const x = (t as unknown as Record<string, number>)[v];
  return Number.isFinite(x) && x > 0 ? x : Infinity;
}

/** total tiers (the completion percentage counts tiers) and points on offer */
export function totals(): { tiers: number; pts: number } {
  let tiers = 0,
    pts = 0;
  for (const d of ACHIEVEMENTS) {
    tiers += d.n.length;
    for (const p of d.pts) pts += p;
  }
  return { tiers, pts };
}
