import { hashStr, makeSong, rng, type GenreId, type Song } from "../audio/songs";

export const STATION = {
  name: "Radio Poronkusema",
  freq: "87.6",
  slogan: "reaching you up to one poronkusema away",
  bleed: "Radio Kelkkamäki",
};

export type PresenterId = "teuvo" | "riikka" | "unto" | "jari";
export interface Presenter {
  name: string;
  full: string;
  f0: number;
  form: number;
  rate: number;
  range: number;
}
export const PRESENTERS: Record<PresenterId, Presenter> = {
  teuvo: { name: "Teuvo", full: "Teuvo Tasainen", f0: 104, form: 1.0, rate: 0.95, range: 0.08 },
  riikka: { name: "Riikka", full: "Riikka Räntä", f0: 192, form: 1.16, rate: 1.05, range: 0.12 },
  unto: { name: "Unto", full: "Uutis-Unto", f0: 118, form: 0.96, rate: 1.0, range: 0.06 },
  jari: { name: "Jari", full: "Jari Jytky", f0: 136, form: 1.04, rate: 1.22, range: 0.2 },
};

export interface RadioSong {
  genre: GenreId;
  seed: number;
  target: number;
  title: string;
  artist: string;
  voice: "m" | "f";
  lyrics: string[];
  xmas?: boolean;
}

export const LIBRARY: RadioSong[] = [
  {
    genre: "schlager",
    seed: 1101,
    target: 158,
    title: "Hissijonossa (In the Lift Queue)",
    artist: "Duo Pakkasraja",
    voice: "m",
    lyrics: ["I waited forty minutes just to see your face", "The T-bar took my heart and then it took my knees"],
  },
  {
    genre: "schlager",
    seed: 1207,
    target: 150,
    title: "Après Amore",
    artist: "Kaarina & the Kelohonka Band",
    voice: "f",
    lyrics: ["One more glögi and I will tell you everything", "My boots are on the table and my heart is on the floor"],
  },
  {
    genre: "humppa",
    seed: 2203,
    target: 136,
    title: "Pulkkamäki Humppa",
    artist: "Orkesteri Poronkusema",
    voice: "m",
    lyrics: ["Down the sled hill sideways, nobody has brakes", "Grandma overtook us and she waved"],
  },
  {
    genre: "humppa",
    seed: 2311,
    target: 128,
    title: "Humppa at Minus Thirty",
    artist: "Humppa-Heikki",
    voice: "m",
    lyrics: ["My moustache is frozen but the rhythm isn't", "Dance faster, it is the only heating we have"],
  },
  {
    genre: "jenkka",
    seed: 3307,
    target: 134,
    title: "Jenkka for a Lost Mitten",
    artist: "Napapiirin Pojat",
    voice: "m",
    lyrics: ["Left, left, hop, where is my left mitten", "It was on the chairlift, now it is a legend"],
  },
  {
    genre: "tango",
    seed: 4409,
    target: 166,
    title: "Tango of the Frozen Windscreen",
    artist: "Teuvo Tuiskula",
    voice: "m",
    lyrics: ["You scraped my windscreen once, and then you were gone", "Now I drive with my head out of the window"],
  },
  {
    genre: "tango",
    seed: 4517,
    target: 158,
    title: "Kaamostango",
    artist: "Lumikki Lindström",
    voice: "f",
    lyrics: ["The sun left in November and so did you", "At least the sun said it would come back"],
  },
  {
    genre: "iskelma",
    seed: 5501,
    target: 164,
    title: "Viimeinen Rinne (The Last Slope)",
    artist: "Lumikki Lindström",
    voice: "f",
    lyrics: ["The last lift leaves at four, my love, and you are not on it", "I kept your lift pass. It still beeps for you"],
  },
  {
    genre: "iskelma",
    seed: 5623,
    target: 152,
    title: "Sinun Pipossasi (In Your Beanie)",
    artist: "Raimo Routa",
    voice: "m",
    lyrics: ["I found a hair in your beanie and I kept it", "It is not romantic. It is very cold"],
  },
  {
    genre: "eurodance",
    seed: 6607,
    target: 168,
    title: "Revontuli Rave",
    artist: "DJ Kelo feat. Aurora-Anni",
    voice: "f",
    lyrics: ["Lights in the sky, KP five", "Look north, look north, it's only a streetlight"],
  },
  {
    genre: "eurodance",
    seed: 6719,
    target: 172,
    title: "Snowplough of Love",
    artist: "Lumipallo Disco Project",
    voice: "f",
    lyrics: ["Clear the road to my heart before six a.m.", "Beep beep beep, I am reversing into your life"],
  },
  {
    genre: "polka",
    seed: 7703,
    target: 132,
    title: "Oompah on the Ski Bus",
    artist: "Rinnebändi Ohoo",
    voice: "m",
    lyrics: ["Everybody's skis are in my face", "Next stop the gondola, last stop regret"],
  },
  { genre: "ambient", seed: 8807, target: 170, title: "Kaamos Drift No. 3", artist: "Tunturi Sound System", voice: "f", lyrics: [] },
  { genre: "ambient", seed: 8911, target: 162, title: "The Fell at Four O'Clock", artist: "Tunturi Sound System", voice: "m", lyrics: [] },
  {
    genre: "schlager",
    seed: 1319,
    target: 146,
    title: "Sauna Saturday",
    artist: "Duo Pakkasraja",
    voice: "m",
    lyrics: ["Throw the water, throw some more", "Somebody's uncle is singing in the hot tub again"],
  },
  {
    genre: "rockpub",
    seed: 9907,
    target: 150,
    title: "Hire Car on Its Roof",
    artist: "Ruska Rockers",
    voice: "m",
    lyrics: ["The wheels are spinning but the road is up there", "I did not tick the insurance box"],
  },
  {
    genre: "joulu",
    seed: 10103,
    target: 148,
    title: "Glögi by the Window",
    artist: "Kaarina Kaamos",
    voice: "f",
    lyrics: ["Cinnamon and frost on the window glass", "The candles are electric, the feelings are real"],
    xmas: true,
  },
  {
    genre: "joulu",
    seed: 10211,
    target: 140,
    title: "Santa Took the Night Bus",
    artist: "Joulupukki Big Band",
    voice: "m",
    lyrics: ["His reindeer are on strike again", "He paid the driver in gingerbread"],
    xmas: true,
  },
  {
    genre: "joulu",
    seed: 10307,
    target: 152,
    title: "Christmas in the Ski Hire Queue",
    artist: "Napapiirin Pojat",
    voice: "m",
    lyrics: ["Boot size forty-three, but my heart is forty-four", "All I want for Christmas is my own helmet"],
    xmas: true,
  },
  {
    genre: "joulu",
    seed: 10433,
    target: 136,
    title: "Seven Kinds of Biscuit",
    artist: "Lumikki Lindström",
    voice: "f",
    lyrics: ["Seven kinds of biscuit, eight kinds of regret", "Grandma counts them twice and still she is upset"],
    xmas: true,
  },
];

const songCache = new Map<number, Song>();
export function songOf(i: number): Song {
  let s = songCache.get(i);
  if (!s) {
    const r = LIBRARY[i];
    s = makeSong(r.genre, r.seed, { target: r.target });
    songCache.set(i, s);
  }
  return s;
}
const bedCache = new Map<string, Song>();
export function bedOf(genre: GenreId, seed: number, seconds: number): Song {
  const k = genre + ":" + seed + ":" + Math.round(seconds);
  let s = bedCache.get(k);
  if (!s) {
    s = makeSong(genre, seed, { target: seconds + 2 });
    if (bedCache.size > 24) bedCache.clear();
    bedCache.set(k, s);
  }
  return s;
}

export type RadioSeason = "xmas" | "nye" | "plain";
export interface WinterDate {
  month: number;
  day: number;
  hour: number;
}
/** the date in the village; right only while Finland keeps winter time */
export function winterDate(serverSec: number): WinterDate {
  const d = new Date((serverSec + 2 * 3600) * 1000);
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours() };
}
export function seasonAt(serverSec: number): RadioSeason {
  const { month: m, day } = winterDate(serverSec);
  if (m === 12 && day >= 27) return "nye";
  if (m === 1 && day <= 6) return "nye";
  if (m === 12) return "xmas";
  if (m === 11 && day >= 25) return "xmas";
  return "plain";
}

export const BLOCK = 900;
export type ItemKind = "ident" | "news" | "song" | "link" | "ad" | "special";
export type AdKind = "safari" | "bar" | "hire" | "tow" | "kiosk" | "sauna";
export type SpecialKind = "snow" | "lost" | "reindeer" | "aurora" | "today" | "results" | "traffic" | "newyear" | "countdown";
export const COUNTDOWN = 30;
export function yearEndsWith(k: number): boolean {
  const end = (k + 1) * BLOCK;
  const { month, day, hour } = winterDate(end);
  return month === 1 && day === 1 && hour === 0 && (end + 2 * 3600) % 3600 === 0;
}
export interface Item {
  kind: ItemKind;
  start: number;
  dur: number;
  seed: number;
  presenter: PresenterId;
  song?: number;
  prev?: number;
  next?: number;
  fade?: number;
  ad?: AdKind;
  special?: SpecialKind;
  bed?: GenreId;
  block: number;
  idx: number;
  /** its place among those of its kind in the day, for scripts that take turns */
  nth: number;
}

const ADS: AdKind[] = ["safari", "bar", "hire", "tow", "safari", "kiosk", "bar", "sauna"];
const SPECIALS: SpecialKind[] = ["snow", "today", "reindeer", "lost", "aurora", "results", "traffic"];
const AD_BED: Record<AdKind, GenreId> = { safari: "polka", bar: "schlager", hire: "eurodance", tow: "boogie", kiosk: "muzak", sauna: "lounge" };

const BLOCKS_A_DAY = 96;
/** the share of a pile of records that is played before one of them comes round again */
const REST = 0.65;
/** places in the round of eight jokes from one block to the next: far enough that every joke gets its turn and none is back within half an hour */
const LINK_STRIDE = 5;
/** seconds between two starts of the same record, over midnight too */
const GAP = 22 * 60;
const SEAM = Math.ceil(GAP / BLOCK);

interface Day {
  blocks: Item[][];
  plain: number[];
  xmas: number[];
  order: number;
  specials: number;
  nth: Map<string, number>;
  ads: number;
  played: Map<number, number>;
  /** when the next day first plays each record it opens with */
  tomorrow: Map<number, number>;
  adsPlayed: Map<AdKind, number>;
  adsTomorrow: Map<AdKind, number>;
}

const days = new Map<number, Day>();

function newDay(day: number): Day {
  const r = rng(hashStr("rotation:" + day));
  const shuffled = (xmas: boolean) => {
    const a = LIBRARY.flatMap((s, i) => (!!s.xmas === xmas ? [i] : []));
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  return {
    blocks: [],
    plain: shuffled(false),
    xmas: shuffled(true),
    order: 0,
    specials: 0,
    nth: new Map(),
    ads: Math.floor(r() * ADS.length),
    played: new Map(),
    tomorrow: new Map(),
    adsPlayed: new Map(),
    adsTomorrow: new Map(),
  };
}

function openingOf(d: number): Day {
  const day = newDay(d);
  for (let i = 0; i < SEAM; i++) buildBlock(d * BLOCKS_A_DAY + i, day);
  return day;
}

/** A block depends on what the day has played before it, so the day is built from its start. Every listener gets the same. */
export function blockItems(k: number): Item[] {
  const d = Math.floor(k / BLOCKS_A_DAY);
  let day = days.get(d);
  if (!day) {
    if (days.size > 2) days.clear();
    days.set(d, (day = newDay(d)));
  }
  while (day.blocks.length <= k - d * BLOCKS_A_DAY) {
    if (day.blocks.length === BLOCKS_A_DAY - SEAM) {
      const next = openingOf(d + 1);
      day.tomorrow = next.played;
      day.adsTomorrow = next.adsPlayed;
    }
    day.blocks.push(buildBlock(d * BLOCKS_A_DAY + day.blocks.length, day));
  }
  return day.blocks[k - d * BLOCKS_A_DAY];
}

/** The record that has waited longest and fits in `left` seconds, or a longer one to fade out. Takes it off the pile and puts it at the back. */
function takeSong(day: Day, xmas: boolean, now: number, left: number): { song: number; fade?: number } {
  const free = (i: number) => now - (day.played.get(i) ?? -Infinity) > GAP && (day.tomorrow.get(i) ?? Infinity) - now > GAP;
  const pile = xmas && day.xmas.some(free) ? day.xmas : day.plain;
  const rested = pile.slice(0, Math.ceil(pile.length * (1 - REST))).filter(free);
  const from = rested.length ? rested : pile.filter(free);
  const lasts = (i: number) => songOf(i).dur + 0.4;
  const fits = (i: number) => lasts(i) <= left - 3.6;
  const song = from.find(fits) ?? from.find((i) => lasts(i) > left) ?? from[0] ?? pile[0];
  pile.splice(pile.indexOf(song), 1);
  pile.push(song);
  day.played.set(song, now);
  return fits(song) ? { song } : { song, fade: Math.max(0, lasts(song) - left) };
}

/** The next advert in turn. One with set lines is passed over when the next day opens with it soon; tours and bars have a new text each time. */
function takeAd(day: Day, now: number): AdKind {
  for (;;) {
    const ad = ADS[day.ads++ % ADS.length];
    if (ad !== "safari" && ad !== "bar" && (day.adsTomorrow.get(ad) ?? Infinity) - now <= GAP) continue;
    if (!day.adsPlayed.has(ad)) day.adsPlayed.set(ad, now);
    return ad;
  }
}

function buildBlock(k: number, day: Day): Item[] {
  const t0 = k * BLOCK;
  const r = rng(hashStr("poronkusema:" + k));
  const season = seasonAt(t0);
  const festive = season !== "plain";
  const end = yearEndsWith(k) ? BLOCK - COUNTDOWN : BLOCK;
  const host: PresenterId = Math.floor(k / 2) % 2 === 0 ? "teuvo" : "riikka";
  const out: Item[] = [];
  let t = 0;
  let links = 0;
  let talks = 0;
  const push = (it: Omit<Item, "start" | "block" | "idx" | "nth" | "seed" | "presenter"> & { presenter?: PresenterId }) => {
    const turn = it.ad ?? (it.special === "newyear" ? it.special : it.kind);
    // links and New Year talk go by the block, not by a count that would start over at midnight
    const nth = turn === "link" ? (k % BLOCKS_A_DAY) * LINK_STRIDE + links++ : turn === "newyear" ? k + talks++ : (day.nth.get(turn) ?? 0);
    day.nth.set(turn, nth + 1);
    out.push({ presenter: host, ...it, start: t0 + t, seed: Math.floor(r() * 1e9), block: k, idx: out.length, nth });
    t += it.dur;
  };

  const pushAd = (dur: number) => {
    const ad = takeAd(day, t0 + t);
    push({ kind: "ad", dur, ad, presenter: "jari", bed: AD_BED[ad] });
  };
  let slot = Math.floor(r() * 7);
  let prev = -1;
  const pushSpecial = (dur: number) => {
    const special = season === "nye" && day.specials++ % 2 === 1 ? "newyear" : SPECIALS[(k * 3 + slot) % SPECIALS.length];
    push({ kind: "special", dur, special, prev, bed: special === "traffic" || special === "reindeer" ? "techno" : "ambient" });
  };

  push({ kind: "ident", dur: 7 });
  push({ kind: "news", dur: 40 + Math.floor(r() * 8), presenter: "unto", bed: "ambient" });
  while (end - t >= 60) {
    const left = end - t;
    const { song, fade } = takeSong(day, festive && day.order++ % 3 === 2, t0 + t, left);
    const before = out[out.length - 1];
    if (before.kind === "link" || before.kind === "special") before.next = song;
    push({ kind: "song", dur: fade !== undefined ? left : songOf(song).dur + 0.4, song, fade });
    prev = song;
    if (fade !== undefined || end - t < 60) break;
    const what = slot++ % 3;
    if (what === 0) push({ kind: "link", dur: 15 + Math.floor(r() * 7), prev });
    else if (what === 1) for (let n = r() < 0.5 ? 2 : 1; n > 0; n--) pushAd(17 + Math.floor(r() * 6));
    else pushSpecial(22 + Math.floor(r() * 8));
  }
  if (out[out.length - 1].kind === "ad" && end - t > 22) pushSpecial(end - t < 40 ? end - t : 22);
  while (end - t > 0.01) {
    const left = end - t;
    pushAd(left < 34 ? left : 17 + Math.floor(r() * 6));
  }
  if (end < BLOCK) push({ kind: "special", dur: BLOCK - t, special: "countdown" });
  return out;
}

/** the next of `a` each time the day comes to an item of this kind, so that nothing is said twice in an hour */
export const turn = <T>(it: Item, a: readonly T[]): T => a[((it.nth + it.start / 86400) | 0) % a.length];

export function itemAt(p: number): { cur: Item; next: Item } {
  const k = Math.floor(p / BLOCK);
  const items = blockItems(k);
  let i = items.length - 1;
  for (let j = 0; j < items.length; j++)
    if (p < items[j].start + items[j].dur) {
      i = j;
      break;
    }
  const cur = items[i];
  const next = i + 1 < items.length ? items[i + 1] : blockItems(k + 1)[0];
  return { cur, next };
}

export function bedFor(it: Item): Song | null {
  if (!it.bed) return null;
  return bedOf(it.bed, it.seed % 100000, it.dur);
}
