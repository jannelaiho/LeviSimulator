/**
 * (daily) The pool of daily challenges: plain data, no DOM. Every template reads metrics of the achievement engine
 * (src/achievements/engine.ts) run with its own key set and snapshot, so progress is counted from when the day starts,
 * the way achievements count; a few metrics come from src/daily itself (deer_m, deer_thrown, packs_opened).
 *
 * Only metrics that mean "it happened today" are used: deltas of counters, transitions, and states that only last
 * while something is going on (a busk set, an ejection, a pursuit lost). Lifetime records (the fish species list,
 * happenings seen, a lost licence, money) are never used: they would complete themselves.
 *
 * Tiers: easy (about five minutes), medium (an activity), spicy (comedic trouble), bonus (multiplayer only, the
 * optional fourth). `kind` keeps the three of a day apart (no two of a kind). `n` lists the parameter choices.
 * `need` names a feature flag: the template exists only while that feature is on.
 */
export type Tier = "easy" | "medium" | "spicy" | "bonus";
export type Kind =
  | "slopes"
  | "lifts"
  | "nightlife"
  | "village"
  | "sauna"
  | "vehicles"
  | "law"
  | "wild"
  | "water"
  | "events"
  | "tours"
  | "cards"
  | "together"
  | "snow"
  | "photo"; // (frosta) photo
export type FlagKey = "tours" | "cards" | "scores" | "xc" | "forest" | "ride" | "snowball" | "sled";
export type Flags = Record<FlagKey, boolean>;

export interface Tpl {
  id: string;
  tier: Tier;
  kind: Kind;
  name: string;
  /** "{n}" = the day's parameter, formatted with unit / scale */
  desc: string;
  /** metric keys; progress = their sum */
  m: string[];
  /** parameter choices (the target) */
  n: number[];
  unit?:
    | "km"
    | "m"
    | "km/h"
    | "pts"
    | "×"
    | "stars"
    | "people"
    | "fish"
    | "lifts"
    | "pistes"
    | "venues"
    | "bars"
    | "drinks"
    | "packs"
    | "kinds"
    | "quests"
    | "hits"
    | "likes"
    | "photos"; // (frosta) likes, photos
  /** shown value = metric × scale (metres shown as km) */
  scale?: number;
  need?: FlagKey;
}

const T = (id: string, tier: Tier, kind: Kind, name: string, desc: string, m: string | string[], n: number[] = [1], x: Partial<Tpl> = {}): Tpl => ({
  id,
  tier,
  kind,
  name,
  desc,
  m: Array.isArray(m) ? m : [m],
  n,
  ...x,
});
const KM = { unit: "km", scale: 0.001 } as const;

export const TEMPLATES: Tpl[] = [
  // ------------------------------------------------------------------ easy: five minutes
  T("e_lifts", "easy", "lifts", "Chairlift Regular", "Ride {n}. Sitting down counts as exercise here.", "lift_rides", [2, 3, 4], { unit: "lifts" }),
  T("e_lift_mix", "easy", "lifts", "Lift Sampler", "Ride {n}, no two the same. A connoisseur of hanging chairs.", "lifts", [2, 3], { unit: "lifts" }),
  T("e_km", "easy", "slopes", "Leg Day", "Ski {n} on downhill skis.", "km_down", [1500, 2500, 4000], KM),
  T("e_pistes", "easy", "slopes", "Piste Taster", "Ski down {n}. Tasting menu, no refills.", "pistes", [2, 3], { unit: "pistes" }),
  T("e_crash", "easy", "slopes", "Garage Sale", "Crash {n}. Skis here, dignity uphill.", "crashes", [2, 3], { unit: "×" }),
  T("e_venues", "easy", "village", "Door Knocker", "Step inside {n}. Wipe your boots, or don't.", "venues", [2, 3, 4], { unit: "venues" }),
  T("e_busk", "easy", "village", "Open Case", "Earn a coin busking. Art is priceless; it pays about €1.", "busk"),
  T("e_drinks", "easy", "nightlife", "Fluid Intake Plan", "Have {n}. Water is also a drink, technically.", "drinks", [2, 3], { unit: "drinks" }),
  T("e_karaoke", "easy", "nightlife", "Mic Check", "Sing karaoke in a bar. Nobody asked. Sing anyway.", "karaoke"),
  T("e_sauna", "easy", "sauna", "Löyly Check", "Take a sauna. Top bench is optional, technically.", "sauna"),
  T("e_avanto", "easy", "sauna", "Cardiac Wake-Up", "Dip into the avanto. Your heart will reboot.", "avanto"),
  T("e_drive", "easy", "vehicles", "Keys Were In It", "Drive anything with an engine, or a kick.", "drove"),
  T("e_kicksled", "easy", "vehicles", "Potkukelkka Commute", "Push a kicksled somewhere. Anywhere.", "v:kicksled"),
  T("e_snowmobile", "easy", "vehicles", "Two-Stroke Errand", "Drive a snowmobile. Smell like one afterwards.", "v:snowmobile"),
  T("e_taxi", "easy", "vehicles", "Five Stars, Reluctantly", "Take a Ruber taxi. Tip in compliments.", "taxi"),
  T("e_packs", "easy", "cards", "Pack Snacker", "Open {n}. The bufo will see you now.", "packs_opened", [1, 2], { unit: "packs", need: "cards" }),
  T("e_xc", "easy", "slopes", "Kick and Glide", "Ski {n} on cross-country skis.", "km_xc", [1000, 2000], { ...KM, need: "xc" }),
  T("e_quest", "easy", "village", "Odd Job", "Finish a villager's errand. They will not say thanks.", "quests", [1], { unit: "quests" }),
  T("e_butt", "easy", "slopes", "Bum Sledge", "Slide {n} down the hill on your backside.", "butt_m", [40, 80], { unit: "m" }),
  T("e_drunk_bars", "easy", "nightlife", "Two-Stop Night", "Drink in {n} in one night. Pacing is for amateurs.", "crawl", [2], { unit: "bars" }),

  // ------------------------------------------------------------------ medium: an activity
  T("m_fish", "medium", "water", "Hole Story", "Catch {n} through the ice. Patience, then more patience.", "fish", [2, 3], { unit: "fish" }),
  T("m_jump", "medium", "slopes", "Send It, Measured", "Land a jump of {n} on downhill skis and ski away.", "b:ski.jump", [10, 15, 20], {
    unit: "m",
    need: "scores",
  }),
  T("m_speed", "medium", "slopes", "Speed Trap", "Hold {n} on skis. Tuck, point, pray.", "b:ski.speed", [55, 65, 75], { unit: "km/h", need: "scores" }),
  T("m_trick", "medium", "slopes", "Flair Tax", "Land a single trick worth {n}.", "b:ski.trick", [80, 150], { unit: "pts", need: "scores" }),
  T("m_black", "medium", "slopes", "Black Run Tax", "Ski {n} of black runs. Screaming is allowed.", "black_m", [300, 600], { unit: "m" }),
  T("m_km", "medium", "slopes", "Vertical Commute", "Ski {n} on downhill skis.", "km_down", [6000, 8000], KM),
  T("m_lifts", "medium", "lifts", "Lift Marathon", "Ride {n}. Bring snacks.", "lift_rides", [6, 8], { unit: "lifts" }),
  T("m_slalom", "medium", "events", "Gates Optional", "Finish a run in the slalom race (13:00–15:00).", "r:ski.slalom"),
  T("m_bigair", "medium", "events", "Judged Harshly", "Jump in the Big Air contest (15:30–17:00).", "r:ski.bigair"),
  T("m_derby", "medium", "events", "Antler Power", "Race a heat in the reindeer sled derby (10:30–12:00).", "r:town.derby"),
  T("m_karaoke_night", "medium", "events", "Crowd Work", "Sing on stage at karaoke night (19:00–22:30).", "r:town.karaoke"),
  T("m_xc_trial", "medium", "slopes", "There and Back Again, Briskly", "Finish the cross-country time trial.", "r:ski.xc", [1], { need: "xc" }),
  T(
    "m_tour",
    "medium",
    "tours",
    "Brochure Tourist",
    "Finish any safari or tour. Photos optional, invoice not.",
    ["tour:husky", "tour:safari", "tour:reindeer", "tour:aurora"],
    [1],
    { need: "tours" },
  ),
  T("m_husky", "medium", "tours", "Mush Hour", "Finish the husky safari. The dogs did most of it.", "tour:husky", [1], { need: "tours" }),
  T("m_safari", "medium", "tours", "Convoy Discipline", "Finish the snowmobile safari without overtaking the guide.", "tour:safari", [1], { need: "tours" }),
  T("m_farm", "medium", "tours", "Lichen Logistics", "Finish the reindeer farm visit.", "tour:reindeer", [1], { need: "tours" }),
  T("m_molkky", "medium", "village", "Stick Thrower", "Win a game of mölkky. Count to 50 under pressure.", "molkky"),
  T("m_darts", "medium", "nightlife", "Treble Trouble", "Beat a local at darts.", "darts"),
  T("m_arm", "medium", "nightlife", "Elbow Grease", "Win an arm-wrestle. Your elbow signs the treaty.", "arm"),
  T("m_crawl", "medium", "nightlife", "Bar Crawl Lite", "Drink in {n} in one night (06:00 to 06:00).", "crawl", [3], { unit: "bars" }),
  T("m_kippis", "medium", "nightlife", "Fourteen New Friends", "Buy the whole bar a round. Kippis!", "kippis"),
  T("m_shotski", "medium", "nightlife", "Synchronised Drinking", "Finish a shot ski round.", "shotski"),
  T("m_quests", "medium", "village", "Helpful Tourist", "Finish {n} for the villagers.", "quests", [2], { unit: "quests" }),
  T("m_hunt", "medium", "wild", "Paperwork Predator", "Make a legal kill: card, permit, right animal.", "hunt_legal", [1], { need: "forest" }),
  T("m_fleet", "medium", "vehicles", "Fleet Test", "Drive {n} of vehicle.", "v_kinds", [2, 3], { unit: "kinds" }),
  T("m_summit", "medium", "wild", "After-Hours Summit", "Stand on the summit between 22:00 and 04:00.", "summit_night"),
  T("m_venues", "medium", "village", "Door to Door Sales", "Step inside {n}.", "venues", [6], { unit: "venues" }),
  T("m_lumisota", "medium", "snow", "Snow Diplomacy", "Land {n} in one Lumisota snowball fight (village square).", "b:town.snowball", [2, 4], {
    unit: "hits",
    need: "snowball",
  }),

  // ------------------------------------------------------------------ spicy: comedic trouble
  T("s_bounce", "spicy", "law", "Escorted Exit", "Leave a bar in the arms of the bouncer.", "eject"),
  T("s_escape", "spicy", "law", "Smoke and Mirrors", "Lose a poliisi pursuit. They will say they let you go.", "escaped"),
  T("s_arrest", "spicy", "law", "Free Ride in a Van", "Get arrested. The van has heated seats.", "arrests"),
  T("s_putka", "spicy", "law", "Overnight Stay", "Spend a night in the putka. Breakfast is not included.", "putka"),
  T("s_wanted", "spicy", "law", "Local Celebrity", "Reach {n} of poliisi interest.", "wanted", [2, 3], { unit: "stars" }),
  T("s_knock", "spicy", "law", "Snow Is Soft", "Knock somebody down {n}. Mostly soft.", "knockdowns", [1, 2], { unit: "×" }),
  T("s_wallet", "spicy", "law", "Finders Keepers", "Lift a wallet. Ethics end at −20 °C.", "wallets"),
  T("s_conga", "spicy", "nightlife", "Hip Leader", "Lead a conga line of {n}.", "conga", [5, 6], { unit: "people" }),
  T("s_blackout", "spicy", "nightlife", "Lost Evening", "Black out and wake up somewhere unplanned.", "blackout"),
  T("s_drinks", "spicy", "nightlife", "Lapland Hydration", "Have {n}. The liver files a complaint.", "drinks", [6, 8], { unit: "drinks" }),
  T("s_pee", "spicy", "village", "Nature Calls", "Answer nature's call outdoors. Somebody saw.", "pee_n"),
  T("s_plunge", "spicy", "water", "Thin Ice Policy", "Fall through the ice on a lake. Fishermen saw nothing.", "plunges"),
  T("s_rescued", "spicy", "water", "Defrost Service", "Get fished out of a lake by the rescue service.", "rescued"),
  T("s_liftdrop", "spicy", "lifts", "Unscheduled Dismount", "Leave a chairlift before the top station.", "liftdrop"),
  T("s_patrol", "spicy", "slopes", "Fined With Style", "Get fined by the ski patrol.", "patrol"),
  T("s_crashes", "spicy", "slopes", "Yard Sale Deluxe", "Crash {n}. The rescue sled knows your name.", "crashes", [5, 8], { unit: "×" }),
  T("s_butt", "spicy", "slopes", "Bum Luge", "Slide {n} down the hill on your backside.", "butt_m", [150], { unit: "m" }),
  T("s_groomed", "spicy", "slopes", "Ribbed for Freshness", "Get groomed by a piste groomer.", "t:groomer"),
  T("s_bus", "spicy", "vehicles", "Bus Stop, Literally", "Get run over by the ski bus.", "t:bus"),
  T("s_flip", "spicy", "vehicles", "Roof Side Down", "Roll a vehicle onto its side or roof.", "v_flip"),
  T("s_air", "spicy", "vehicles", "Brief Airline", "Get a vehicle airborne for a whole second.", "v_air"),
  T("s_police_car", "spicy", "vehicles", "Blue Lights, Wrong Driver", "Drive off in a poliisi vehicle.", "v:police"),
  T("s_snowcat", "spicy", "vehicles", "Groomer Joyride", "Drive a piste groomer. Nobody checks.", "v:snowcat"),
  T("s_deer_ride", "spicy", "wild", "Lichen-Powered", "Ride a reindeer {n}, then get off on purpose.", "deer_m", [100, 200], { unit: "m", need: "ride" }),
  T("s_rodeo", "spicy", "wild", "Rodeo Clown", "Get bucked off a reindeer. Mid-air counts.", "deer_thrown", [1], { need: "ride" }),
  T("s_deer_throw", "spicy", "wild", "Antler Dodgeball", "Hit a reindeer with something thrown. It remembers faces.", "deer_throw"),

  // ------------------------------------------------------------------ bonus: needs other players (optional fourth)
  T("b_company", "bonus", "together", "Company", "Play in a room with another player.", "mp"),
  T("b_passenger", "bonus", "together", "Passenger Princess", "Ride in another player's vehicle.", "ride"),
  T("b_together", "bonus", "together", "Group Booking", "Go to a happening together with other players.", "t:together"),
  T("b_ping", "bonus", "together", "Pin Drop", "Drop a meet-up ping while online.", "t:ping"),
  T("b_runover", "bonus", "together", "Bumper Buddies", "Get run over by another player. Forgive them.", "t:pvp_car"),
  // (frosta) Frostagram: the shared feed is online-only, so these live in the bonus tier (counted in src/player/frostafeed.ts)
  T("b_fg_post", "bonus", "photo", "Pics or It Didn't Happen", "Post a photo to Frostagram. The fell is the star; you are the frame.", "fg_posts"),
  T("b_fg_likes", "bonus", "photo", "Small-Town Famous", "Collect {n} from other people on your Frostagram posts.", "fg_likes_in", [3], { unit: "likes" }),
  T("b_fg_like", "bonus", "photo", "Double-Tap Diplomacy", "Like {n} by other people on Frostagram.", "fg_liked", [5], { unit: "photos" }),
];

export const TPL_BY_ID = new Map(TEMPLATES.map((t) => [t.id, t]));

/** the templates of a build with these features on */
export function poolOf(flags: Flags): Tpl[] {
  return TEMPLATES.filter((t) => !t.need || flags[t.need]);
}

/** every metric key any template reads */
export const DAILY_KEYS: ReadonlySet<string> = new Set(TEMPLATES.flatMap((t) => t.m));

/** "3 lifts", "2.5 km", "once" */
export function fmtN(t: Tpl, n: number): string {
  const u = t.unit ?? "";
  const v = Math.floor(n * (t.scale ?? 1) * 10 + 1e-9) / 10;
  if (!u) return `${v}`;
  if (u === "×") return v === 1 ? "once" : v === 2 ? "twice" : `${v} times`;
  if (u === "km" || u === "m" || u === "km/h" || u === "pts") return `${v.toLocaleString("en-GB")} ${u}`;
  const one: Record<string, string> = {
    lifts: "lift",
    pistes: "piste",
    venues: "venue",
    bars: "bar",
    drinks: "drink",
    packs: "bufo pack",
    fish: "fish",
    stars: "star",
    people: "people",
    kinds: "kind",
    quests: "errand",
    hits: "hit",
    likes: "like",
    photos: "photo",
  }; // (frosta)
  const many: Record<string, string> = {
    lifts: "lifts",
    pistes: "different pistes",
    venues: "different venues",
    bars: "different bars",
    drinks: "drinks",
    packs: "bufo packs",
    fish: "fish",
    stars: "stars",
    people: "people",
    kinds: "different kinds",
    quests: "errands",
    hits: "hits",
    likes: "likes",
    photos: "photos",
  }; // (frosta)
  return `${v} ${v === 1 ? one[u] : many[u]}`;
}

export function descOf(t: Tpl, n: number): string {
  return t.desc.replace("{n}", fmtN(t, n));
}
