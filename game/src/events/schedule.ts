import { eventOfDay } from "../weather/events";
import { season } from "../season";
import { hash01 } from "../npc/rng";
import type { Pt } from "../types";
import { doorFront, type Places } from "./places";

export type HappeningKind =
  | "torch"
  | "fireworks"
  | "aurora"
  | "reindeer"
  | "slalom"
  | "foam"
  | "live"
  | "sculpture"
  | "sauna"
  | "bus"
  | "polttarit"
  | "storm"
  | "santa"
  | "celeb"
  | "bigair"
  | "karaoke"
  | "derby"
  | "snowfight"
  | "herd"
  | "blackout"
  | "wallet"
  | "injured"
  | "moose"
  | "husky"
  | "tree"
  | "impostor"
  | "luggage"
  | "flight"
  | "lost"
  | "stranded"
  | "wedding"
  | "drone";

export interface Happening {
  id: string;
  kind: HappeningKind;
  icon: string;
  title: string;
  place: string;
  blurb: string;
  x: number;
  z: number;
  start: number;
  end: number;
  announce: number;
  surprise?: boolean;
  wofs?: number;
}

export const isDestination = (k: HappeningKind): boolean =>
  k !== "storm" && k !== "aurora" && k !== "blackout" && k !== "wallet" && k !== "moose" && k !== "luggage";

export const seedT = (h: Happening) => h.start + (h.wofs ?? 0);
export const seedDay = (h: Happening) => Math.floor(seedT(h) / 1440) + 1;

const SEED = 0x1e71;
const KINDS: HappeningKind[] = [
  "torch",
  "fireworks",
  "aurora",
  "reindeer",
  "slalom",
  "foam",
  "live",
  "sculpture",
  "sauna",
  "bus",
  "polttarit",
  "storm",
  "santa",
  "celeb",
  "bigair",
  "karaoke",
  "derby",
  "snowfight",
  "herd",
  "blackout",
  "wallet",
  "injured",
  "moose",
  "husky",
  "tree",
  "impostor",
  "luggage",
  "flight",
  "lost",
  "stranded",
  "wedding",
  "drone",
];
const r = (day: number, kind: HappeningKind, salt = 0) => hash01(day * 7919 + SEED, KINDS.indexOf(kind) * 131 + salt, SEED);

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const weekday = (day: number) => (4 + day - 1) % 7;
export const weekdayName = (day: number) => WEEKDAYS[weekday(day)];

export const CELEBS = [
  { name: 'Teemu "Turbo" Sorakuja', what: "three-time Lapland rally champion" },
  { name: 'Jarkko "Lentäjä" Hyppönen', what: "ski-jump legend (longest jump: 2019, into a hot tub)" },
  { name: "Minna Mäkiraketti", what: "Olympic moguls silver medallist & reality-TV sauna judge" },
] as const;
export const celebOf = (day: number) => CELEBS[Math.floor(r(day, "celeb", 9) * CELEBS.length) % CELEBS.length];

export const REINDEER = ["Salama", "Pörrö", "Turbo-Tonttu", "Lumipallo", "Rudolfin Serkku", "Pertti"] as const;
export const REINDEER_ODDS = [3, 4, 5, 6, 8, 12];

export function mmToClock(m: number): string {
  const t = ((Math.floor(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

function stormOf(day: number): [number, number] | null {
  if (day === 1 || r(day, "storm") > 0.28) return null;
  const st = 10 * 60 + Math.floor(r(day, "storm", 1) * 6) * 60;
  return [st, st + 90 + Math.floor(r(day, "storm", 2) * 4) * 15];
}

export function dayPlan(day: number, P: Places): Happening[] {
  const D = (day - 1) * 1440;
  const out: Happening[] = [];
  const wd = weekday(day);
  const add = (kind: HappeningKind, icon: string, title: string, place: string, blurb: string, at: Pt, h0: number, h1: number, lead = 45, surprise = false) => {
    const start = D + Math.round(h0 * 60),
      end = D + Math.round(h1 * 60);
    out.push({
      id: `${day}:${kind}:${out.filter((e) => e.kind === kind).length}`,
      kind,
      icon,
      title,
      place,
      blurb,
      x: at[0],
      z: at[1],
      start,
      end,
      announce: surprise ? -1 : start - lead,
      surprise,
    });
  };
  const storm = eventOfDay(day, season().id) || eventOfDay(day - 1, season().id)?.kind === "blizzard" ? null : stormOf(day);
  if (storm) add("storm", "🌨️", "Whiteout warning", "on the whole fell", "lifts on hold, visibility: your own nose", P.square, storm[0] / 60, storm[1] / 60, 60);

  // off at one every couple of seconds, so the happening lasts 1 h 45 (was 36 min: the whole thing ran at 60 x speed)
  const wxe = eventOfDay(day, season().id);
  const late = (h: number) => (wxe?.kind === "blizzard" && D + h * 60 >= wxe.start - 60 && D + h * 60 < wxe.end ? 0.75 : 0);
  const bus = (h: number, salt: number) =>
    add(
      "bus",
      "🚌",
      "Tour bus from Kittilä airport",
      "on the village main road",
      late(h) ? "running 45 min late (blizzard on the airport road)" : "brace for suitcases",
      P.bus.path.at(P.bus.stop) as Pt,
      h + late(h) + Math.floor(r(day, "bus", salt) * 3) * 0.25,
      h + late(h) + 1.75 + Math.floor(r(day, "bus", salt) * 3) * 0.25,
      30,
    );
  bus(11.25, 1);
  bus(16.75, 2);

  if (day === 1 || r(day, "sculpture") < 0.55)
    add("sculpture", "☃️", "Snow sculpture contest", "at the village square", "carving all day, vote 16:00–17:00 (E)", P.sculptures[0] ?? P.square, 10, 17, 30);
  add(
    "derby",
    "🛷",
    "Reindeer sled derby",
    `on the ice of ${P.derby.name}`,
    "drive a reindeer yourself! Sign up at the herders' tent (E), a new heat every couple of minutes",
    P.derby.tent,
    10.5,
    12,
    45,
  );
  add(
    "snowfight",
    "❄️",
    "Lumisota: snowball fight",
    "at the village square",
    "Red vs Blue, forts and flags; walk up and join (E), locals fill the teams",
    P.square,
    12.5,
    17,
    30,
  );
  add("santa", "🎅", "Joulupukki visits", "at the village square", "kids queue, adults get judged", P.santa, 12, 13.5, 40);
  {
    const xm = season().xmas;
    if (xm >= 0.75)
      add("santa", "🎅", "Joulupukki's evening round", "at the village square", "elves with gifts, the naughty list is out", P.santa, 17, 18.25, 40);
    if (xm >= 1) add("santa", "🎅", "Joulupukki's late round", "at the village square", "one more lap before the sleigh goes home", P.santa, 20, 21, 30);
  }
  add("slalom", "⛷️", "Slalom race", `on ${P.slalom.name}`, "register at the race office (E), €150 for the winner", P.slalom.office, 13, 15, 45);
  if (r(day, "reindeer") < 0.75 || day === 1)
    add("reindeer", "🦌", "Reindeer race", "at the reindeer field", "bets at the stand (E) until 14:20", P.field.stand, 14, 15, 45);
  if (P.sauna && (day === 2 || r(day, "sauna") < 0.5))
    add("sauna", "🧖", "Sauna marathon & avanto dip", `at the ${P.sauna.name}`, "last one in the löyly wins €100", doorFront(P.sauna, 3), 15.5, 16.5, 40);
  add("bigair", "🎿", "Big Air contest", `on ${P.kicker.name}`, "register at the judges' table (E), best jump wins €200", P.kicker.table, 15.5, 17, 45);
  if (P.foam) add("foam", "🫧", "Foam party & ski-boot disco", `at ${P.foam.name}`, "foam cannons at the door, boots on", doorFront(P.foam, 5), 16, 17.5, 40);
  add("torch", "🔥", "Torchlight descent", `on the ${P.torch.name}`, "free glögi at the bottom!", P.torch.base, 18, 20, 50);
  if (P.karaoke)
    add("karaoke", "🎤", "Après-ski karaoke night", `at ${P.karaoke.name}`, "sign up on stage (E), the crowd is the jury", P.karaoke.door, 19, 22.5, 40);
  if (P.arena) add("live", "🎸", `Live tonight at ${P.arena.name}`, `at ${P.arena.name}`, "doors 21:00, queue starts early", doorFront(P.arena, 4), 21, 26, 60);
  if (wd === 4 || wd === 5 || r(day, "polttarit") < 0.35)
    add("polttarit", "👰", "Polttarit on the loose", "around the village bars", "a bachelor party in costumes; they have dares (E)", P.barRoute[0], 20, 25, 30);
  if (day === 1 || wd === 4 || wd === 5)
    add(
      "fireworks",
      "🎆",
      day === 1 ? "Welcome fireworks" : "Fireworks over Sirkka",
      "above the village square",
      "best seen from the square",
      P.square,
      22,
      22.75,
      60,
    );
  const ch = 13 + Math.floor(r(day, "celeb") * 7 * 4) / 4;
  const c = celebOf(day);
  add(
    "celeb",
    "🤳",
    `Celebrity sighting: ${c.name}`,
    "in the village",
    "get a selfie (E)!",
    P.barRoute[Math.floor(r(day, "celeb", 3) * P.barRoute.length) % P.barRoute.length],
    ch,
    ch + 0.9,
    0,
    true,
  );
  if (r(day, "herd") < 0.5) {
    const h0 = 12 + Math.floor(r(day, "herd", 1) * 20) * 0.25;
    add(
      "herd",
      "🦌",
      "Reindeer herd on the main road",
      "on the village main road",
      "traffic waits, the herd does not",
      P.bus.path.at(P.bus.stop) as Pt,
      h0,
      h0 + 0.75,
      0,
      true,
    );
  }
  if (day >= 2 && r(day, "blackout") < 0.22) {
    const b0 = 17 + Math.floor(r(day, "blackout", 1) * 9) * 0.5;
    add(
      "blackout",
      "🔌",
      "Power cut in Sirkka",
      "across the village",
      "street lamps and windows go dark until the grid comes back",
      P.square,
      b0,
      b0 + 1.5 + Math.floor(r(day, "blackout", 2) * 3) * 0.5,
      0,
      true,
    );
  }
  if (r(day, "wallet") < 0.4) {
    const w0 = 10 + Math.floor(r(day, "wallet", 1) * 20) * 0.5;
    add(
      "wallet",
      "👛",
      "Lost wallet on the street",
      "on the village main road",
      "somebody dropped it, press E to pick it up",
      P.bus.path.at(P.bus.stop + (r(day, "wallet", 3) - 0.5) * 2 * HERD_REACH) as Pt,
      w0,
      w0 + 2,
      0,
      true,
    );
  }
  if (day >= 2 && r(day, "injured") < 0.4) {
    const i0 = 10 + Math.floor(r(day, "injured", 1) * 14) * 0.25;
    const at = P.torch.path.at(P.torch.path.total * (0.2 + r(day, "injured", 3) * 0.45));
    add(
      "injured",
      "🚑",
      "Injured skier",
      `on the ${P.torch.name}`,
      "someone is down on the piste; call ski patrol or tow them to the base (E)",
      [at[0], at[1]],
      i0,
      i0 + 4,
      0,
      true,
    );
  }
  if (r(day, "moose") < 0.3) {
    const m0 = 8 + Math.floor(r(day, "moose", 1) * 24) * 0.5;
    add(
      "moose",
      "🫎",
      "Moose on the road",
      "on the village main road",
      "traffic is stuck behind it. Walk up slowly and let it lose interest",
      P.bus.path.at(P.bus.stop + (r(day, "moose", 3) - 0.5) * 2 * HERD_REACH) as Pt,
      m0,
      m0 + 3,
      0,
      true,
    );
  }
  if (day >= 2 && r(day, "husky") < 0.3) {
    const k0 = 11 + Math.floor(r(day, "husky", 1) * 12) * 0.5;
    add(
      "husky",
      "🐕",
      "Runaway husky team",
      "on the village main road",
      "a sled team slipped its stake, catch the dogs and calm them",
      P.bus.path.at(P.bus.stop) as Pt,
      k0,
      k0 + 3,
      0,
      true,
    );
  }
  if (storm || (day >= 2 && r(day, "tree") < 0.08)) {
    // a storm leaves a tree across the main road once it has blown over; otherwise the odd windy night does
    const t0 = storm ? Math.ceil(storm[1] / 15) / 4 + 0.25 : 8 + Math.floor(r(day, "tree", 1) * 20) * 0.5;
    add(
      "tree",
      "🌲",
      "Fallen tree on the road",
      "on the village main road",
      "traffic is stuck behind it. Saw it up together (E), more hands go faster",
      P.bus.path.at(P.bus.stop + (r(day, "tree", 3) - 0.5) * 2 * HERD_REACH) as Pt,
      t0,
      t0 + 3,
      0,
      true,
    );
  }
  if (day >= 2 && r(day, "impostor") < 0.35) {
    const m0 = 14 + Math.floor(r(day, "impostor", 1) * 8) * 0.25;
    add(
      "impostor",
      "🎅",
      "Too many Santas",
      "around the village square",
      "one of them is not Joulupukki: find the fake and accuse him (E)",
      P.square,
      m0,
      m0 + 2,
      0,
      true,
    );
  }
  if (day >= 2 && r(day, "luggage") < 0.5) {
    const l0 = 9 + Math.floor(r(day, "luggage", 1) * 24) * 0.5;
    add("luggage", "🧳", "Your bag has turned up", "at Kittilä airport", "the lost-luggage desk has called: collect it", P.airport, l0, l0 + 4, 0, true);
  }
  if (day >= 2 && r(day, "flight") < 0.3) {
    const f0 = 10 + Math.floor(r(day, "flight", 1) * 16) * 0.5;
    add(
      "flight",
      "✈️",
      "Tourist about to miss a flight",
      "at the bus stop",
      "get them to the airport door in time (E)",
      P.bus.path.at(P.bus.stop) as Pt,
      f0,
      f0 + 3,
      0,
      true,
    );
  }
  if (day >= 2 && r(day, "lost") < 0.3 && r(day, "flight") >= 0.3) {
    const l0 = 10 + Math.floor(r(day, "lost", 1) * 16) * 0.5;
    add(
      "lost",
      "🧭",
      "Lost tourist",
      "on the village main road",
      "they cannot find their hotel: walk them there (E)",
      P.bus.path.at(P.bus.stop + (r(day, "lost", 3) - 0.5) * 2 * HERD_REACH) as Pt,
      l0,
      l0 + 3,
      0,
      true,
    );
  }
  if (day >= 2 && r(day, "stranded") < 0.25 && !out.some((h) => h.kind === "lost")) {
    const g0 = 10 + Math.floor(r(day, "stranded", 1) * 16) * 0.5;
    const q = P.bus.path.at(P.bus.stop + (r(day, "stranded", 3) - 0.5) * 2 * HERD_REACH);
    add(
      "stranded",
      "🛵",
      "Broken-down snowmobile",
      "beside the village main road",
      "a guide needs a spark plug from the shop (E)",
      [q[0] - q[3] * 7, q[1] + q[2] * 7],
      g0,
      g0 + 3,
      0,
      true,
    );
  }
  if (day >= 2 && r(day, "wedding") < 0.25 && !out.some((h) => h.kind === "lost" || h.kind === "stranded" || h.kind === "flight")) {
    const w0 = 10 + Math.floor(r(day, "wedding", 1) * 16) * 0.5;
    add(
      "wedding",
      "💒",
      "Wedding without a cake",
      "at a village hotel",
      "the cake never arrived: fetch one from the shop and carry it carefully (E)",
      P.hotels[Math.min(P.hotels.length - 1, Math.floor(r(day, "wedding", 3) * P.hotels.length))],
      w0,
      w0 + 4,
      0,
      true,
    );
  }
  if (day >= 2 && r(day, "drone") < 0.25) {
    const d0 = 18 + Math.floor(r(day, "drone", 1) * 8) * 0.5;
    add(
      "drone",
      "🛸",
      "Drone light show",
      "above the village square",
      "one drone is about to glitch: catch it when it lands (E)",
      P.square,
      d0,
      d0 + 2.5,
      0,
      true,
    );
  }
  if (r(day, "aurora") < 0.6 || day === 1) {
    let a0 = 19.5 + Math.floor(r(day, "aurora", 1) * 10) * 0.25;
    if (day === 1) a0 = 20.5;
    if (storm && storm[1] / 60 > a0 - 1) a0 = Math.max(a0, storm[1] / 60 + 1);
    add("aurora", "🌌", "Revontulet (northern lights)", "in the northern sky", "look north!", P.square, a0, a0 + 1.5 + r(day, "aurora", 2) * 1.5, 0, true);
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

export const BLACKOUT_FLICKER = 3;
const FLICKER_ON = [0, 1, 0, 1, 1, 0, 1, 1];
const FLICKER_OFF = [0, 1, 1, 0, 1, 0, 1, 0];
export function blackoutLevel(h: Happening, now: number): number {
  const t = now - h.start,
    left = h.end - now;
  if (t < 0 || left <= 0) return 0;
  const step = (u: number) => Math.floor((u / BLACKOUT_FLICKER) * 8);
  if (t < BLACKOUT_FLICKER) return FLICKER_ON[step(t)];
  if (left < BLACKOUT_FLICKER) return FLICKER_OFF[step(left)];
  return 1;
}

export const HERD_REACH = 45;
export const HERD_SIZE = 6;

export function auroraForecast(plan: Happening[]): string {
  return plan.some((h) => h.kind === "aurora")
    ? "Aurora forecast: KP 5 — good chance after dark, look north"
    : "Aurora forecast: KP 1 — cloudy with a chance of disappointment";
}

export function raceOrder(h: Happening): number[] {
  const day = seedDay(h);
  const idx = REINDEER.map((_, i) => i);
  const score = idx.map((i) => r(day, "reindeer", 20 + i) * (1 + REINDEER_ODDS[i] * 0.05) + (i === 5 && r(day, "reindeer", 40) < 0.2 ? 2 : 0));
  return idx.sort((a, b) => score[b] - score[a]);
}

export function sculptureWinner(h: Happening, n: number): number {
  return Math.floor(hash01(seedT(h), 77, SEED) * n) % Math.max(1, n);
}

export function slalomField(h: Happening, length: number): { name: string; t: number }[] {
  const names = ["Aatu Pujottelija", "Heidi Keppi", "Sven Svängen", "Moonika Mutka", "Kalle Kumpare", "Ski school Kevin"];
  const base = length / 10.5;
  return names
    .map((name, i) => ({ name, t: Math.round(base * (0.98 + hash01(seedT(h), i, 5) * 0.4 + (i === 5 ? 0.5 : 0)) * 100) / 100 }))
    .sort((a, b) => a.t - b.t);
}

export function bigairField(h: Happening): { name: string; trick: string; score: number; spin: number }[] {
  const riders = [
    { name: 'Eetu "Pipo" Lumilauta', trick: "Back cork 720", spin: 4 },
    { name: "Venla Volttinen", trick: "Frontflip", spin: 0 },
    { name: "Kalle Kumpare", trick: "360 (mostly)", spin: 2 },
    { name: "Snowpark Sami", trick: "Backflip", spin: 0 },
    { name: "Ski school Kevin", trick: "Straight air, screaming", spin: 0 },
  ];
  const base = [24, 20, 16, 17, 7];
  return riders
    .map((r0, i) => ({ ...r0, score: Math.round((base[i] + (hash01(seedT(h), 50 + i, SEED) - 0.5) * 6) * 2) / 2 }))
    .sort((a, b) => b.score - a.score);
}

export function karaokeField(h: Happening): { name: string; song: string; score: number }[] {
  const who = ["Tiina from accounting", "Three Swedes as one", "Seppo (sober, allegedly)", "Hen party from Oulu"];
  return who
    .map((name, i) => ({
      name,
      song: SONGS[(i * 3 + Math.floor(hash01(seedT(h), 60 + i, SEED) * SONGS.length)) % SONGS.length].title,
      score: Math.round(420 + hash01(seedT(h), 70 + i, SEED) * 430),
    }))
    .sort((a, b) => b.score - a.score);
}

export interface Song {
  title: string;
  by: string;
  bpm: number;
  key: number;
  minor?: boolean;
  lyrics: string[];
}

export const SONGS: Song[] = [
  {
    title: "Lumihanki, rakkauteni (Snowdrift, My Love)",
    by: "Kari Karvalakki",
    bpm: 112,
    key: 0,
    lyrics: [
      "Oh lumihanki, you're so cold and white",
      "I fell in you at half past midnight",
      "My ski is gone, my heart is too",
      "Lumihanki, I'm stuck in you!",
    ],
  },
  {
    title: "Hiihtohissin hidas valssi (Slow Waltz of the T-Bar)",
    by: "Orkesteri Pakkasyö",
    bpm: 100,
    key: 5,
    lyrics: [
      "Between my knees the T-bar goes",
      "Up the fell where the north wind blows",
      "You on the left and me on the right",
      "Hold me close, don't let go tonight",
    ],
  },
  {
    title: "Kossu ja kyyneleet (Kossu & Tears)",
    by: "Tauno Tähtisumu",
    bpm: 120,
    key: 3,
    minor: true,
    lyrics: ["One more kossu, one more tear", "The bartender says: not in here", "I sing to the moon, the moon says no", "Kossu, kossu, where did you go"],
  },
  {
    title: "Poro-rakkaus (Reindeer Romance)",
    by: "Sirkan Sydämet",
    bpm: 128,
    key: 7,
    lyrics: ["I saw your antlers across the bar", "You didn't need a ski or a car", "We danced till the herder came at four", "Poro, poro, I love you more!"],
  },
  {
    title: "Pipo pois, sydän auki (Hat Off, Heart Open)",
    by: "Marja-Liisa ja Möhkäleet",
    bpm: 116,
    key: 2,
    lyrics: ["Take off your pipo, let me see", "The helmet hair you hide from me", "The sauna's hot, the night is long", "Pipo pois and sing this song!"],
  },
  {
    title: "Mökkiyön tango (Cabin Night Tango)",
    by: "Reijo Revontuli",
    bpm: 104,
    key: 9,
    minor: true,
    lyrics: ["The cabin creaks, the fire is low", "Outside it's minus thirty-two below", "We tango slowly round the stove", "Mökkiyö, my frozen love"],
  },
];
