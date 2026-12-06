/**
 * (radio) The station: name, presenters, the record library and the programme clock. Pure and deterministic: the
 * programme is a function of the shared clock (server seconds online) and the real date (season), so every client
 * hears the same item, the same song and the same bar at the same moment without any traffic.
 *
 *   timeline   15-minute blocks aligned to the clock (block k = [k*900, (k+1)*900) s). Each block opens with the
 *              station ident and the news (weather, lifts, traffic, poliisi), then songs separated by presenter
 *              links, advert breaks and specials (snow report, lost and found, reindeer warning, aurora forecast,
 *              today's happenings, results, traffic). The last song of a block may be faded early (radio style)
 *              so the next block's ident lands on the dot; a short remainder becomes an advert break.
 *   speech     a speech item's timing, kind, presenter and voice seed are fixed by the clock; its words are written
 *              from the listener's live game state when it airs (src/radio/scripts.ts), so the mumble is identical
 *              for everyone and the subtitles reflect each listener's world.
 *   songs      original songs from the procedural generator (src/audio/songs.ts) with fixed seeds and lengths,
 *              sung by the formant singer (src/radio/voice.ts). Parody titles and artists only.
 */
import { hashStr, makeSong, rng, type GenreId, type Song } from "../audio/songs";

export const STATION = {
  name: "Radio Poronkusema",
  freq: "87.6",
  slogan: "reaching you up to one poronkusema away",
  /** the faint neighbour that bleeds in when reception is poor */
  bleed: "Radio Kelkkamäki",
};

export type PresenterId = "teuvo" | "riikka" | "unto" | "jari";
export interface Presenter {
  name: string;
  full: string;
  /** speaking pitch (Hz), formant scale, speaking rate, pitch range */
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
  /** length the generator aims at (s) */
  target: number;
  title: string;
  artist: string;
  /** singer: m / f (register + formants) */
  voice: "m" | "f";
  /** dry parody lyric lines (subtitles, sparse) */
  lyrics: string[];
  xmas?: boolean;
}

/** The record library. Every melody is a random motif from the generator: nothing here imitates a real song. */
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
  // Christmas-style (from December 1st to New Year): original tunes, no carol melodies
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
/** The generated song for a library entry (cached). */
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
/** A short instrumental bed under speech (news, adverts). */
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

// ------------------------------------------------------------------ season (real date, Helsinki)

export type RadioSeason = "xmas" | "nye" | "plain";
/** From the real date in Europe/Helsinki (fixed UTC+2 is close enough in winter; the shared clock gives the same answer to everyone). */
export function seasonAt(serverSec: number): RadioSeason {
  const d = new Date((serverSec + 2 * 3600) * 1000);
  const m = d.getUTCMonth() + 1,
    day = d.getUTCDate();
  if (m === 12 && day >= 27) return "nye";
  if (m === 1 && day === 1) return "nye";
  if (m === 12) return "xmas";
  if (m === 11 && day >= 25) return "xmas";
  return "plain";
}

// ------------------------------------------------------------------ the programme

export const BLOCK = 900;
export type ItemKind = "ident" | "news" | "song" | "link" | "ad" | "special";
export type AdKind = "safari" | "bar" | "hire" | "tow" | "kiosk" | "sauna";
export type SpecialKind = "snow" | "lost" | "reindeer" | "aurora" | "today" | "results" | "traffic";
export interface Item {
  kind: ItemKind;
  /** absolute programme start (s) and length */
  start: number;
  dur: number;
  /** voice / bed seed */
  seed: number;
  presenter: PresenterId;
  /** library index (songs; links: the song just played / next) */
  song?: number;
  prev?: number;
  next?: number;
  /** fade the song out from this many seconds before its end (block cut) */
  fade?: number;
  ad?: AdKind;
  special?: SpecialKind;
  /** bed under speech: genre + level */
  bed?: GenreId;
  block: number;
  idx: number;
}

const ADS: AdKind[] = ["safari", "bar", "hire", "tow", "kiosk", "bar", "sauna", "safari"];
const SPECIALS: SpecialKind[] = ["snow", "today", "reindeer", "lost", "aurora", "results", "traffic"];
const AD_BED: Record<AdKind, GenreId> = { safari: "polka", bar: "schlager", hire: "eurodance", tow: "boogie", kiosk: "muzak", sauna: "lounge" };

const blocks = new Map<number, Item[]>();

/** The items of block k (deterministic). */
export function blockItems(k: number): Item[] {
  let items = blocks.get(k);
  if (items) return items;
  items = buildBlock(k);
  if (blocks.size > 8) blocks.clear();
  blocks.set(k, items);
  return items;
}

const rotations = new Map<string, number[]>();
function rotation(day: number, season: RadioSeason): number[] {
  const key = day + season;
  let pool = rotations.get(key);
  if (pool) return pool;
  const r = rng(hashStr("rotation:" + key));
  const xmas: number[] = [],
    plain: number[] = [];
  LIBRARY.forEach((s, i) => (s.xmas ? xmas : plain).push(i));
  const shuffle = (a: number[]) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  shuffle(plain);
  pool = plain;
  if (season !== "plain") {
    // interleave: a Christmas song after every two others (each Christmas song twice per cycle)
    const xs = shuffle(xmas.slice());
    const x = [...xs, ...xs.slice(2), ...xs.slice(0, 2)]; // the second round in the same order, rotated: never back to back
    pool = [];
    let xi = 0;
    plain.forEach((q, i) => {
      pool!.push(q);
      if (i % 2 === 1 && xi < x.length) pool!.push(x[xi++]);
    });
  }
  if (rotations.size > 4) rotations.clear();
  rotations.set(key, pool);
  return pool;
}

function buildBlock(k: number): Item[] {
  const t0 = k * BLOCK;
  const r = rng(hashStr("poronkusema:" + k));
  const season = seasonAt(t0);
  const host: PresenterId = Math.floor(k / 2) % 2 === 0 ? "teuvo" : "riikka";
  const out: Item[] = [];
  let t = 0;
  const push = (it: Omit<Item, "start" | "block" | "idx" | "seed" | "presenter"> & { presenter?: PresenterId }) => {
    out.push({ presenter: host, ...it, start: t0 + t, seed: Math.floor(r() * 1e9), block: k, idx: out.length });
    t += it.dur;
  };
  // the rotation: one shuffle of the library per day (Christmas songs twice in the season, none outside it); each
  // block starts five records further on, so neighbouring blocks don't repeat each other
  const pool = rotation(Math.floor(k / 96), season);
  const used = new Set<number>();
  let pi = (k * 5) % pool.length;
  const nextSong = (maxDur: number): number => {
    for (let n = 0; n < pool.length; n++) {
      const i = pool[(pi + n) % pool.length];
      if (used.has(i) || songOf(i).dur > maxDur) continue;
      pi = (pi + n + 1) % pool.length;
      return i;
    }
    return -1;
  };

  let lastAd: AdKind | null = null;
  const nextAd = (): AdKind => {
    let a = ADS[Math.floor(r() * ADS.length)];
    if (a === lastAd) a = ADS[(ADS.indexOf(a) + 1 + Math.floor(r() * 3)) % ADS.length];
    if (a === lastAd) a = a === "tow" ? "kiosk" : "tow";
    return (lastAd = a);
  };
  push({ kind: "ident", dur: 7 });
  push({ kind: "news", dur: 40 + Math.floor(r() * 8), presenter: "unto", bed: "ambient" });
  let slot = Math.floor(r() * 7);
  let prev = -1;
  for (;;) {
    const left = BLOCK - t;
    if (left < 60) break;
    let i = nextSong(left - 4);
    let fade: number | undefined;
    if (i < 0) {
      // the last song of the block: fade it out early so the ident lands on the dot
      i = nextSong(1e9);
      if (i < 0) break;
      fade = songOf(i).dur + 0.4 - left;
    }
    used.add(i);
    const sd = fade !== undefined ? left : songOf(i).dur + 0.4;
    push({ kind: "song", dur: sd, song: i, fade });
    prev = i;
    if (fade !== undefined) break;
    if (BLOCK - t < 60) break;
    // between songs: link / adverts / special, rotating
    const what = slot++ % 3;
    let peek = -1;
    for (let n = 0; n < pool.length && peek < 0; n++) if (!used.has(pool[(pi + n) % pool.length])) peek = pool[(pi + n) % pool.length];
    if (what === 0) push({ kind: "link", dur: 15 + Math.floor(r() * 7), prev, next: peek });
    else if (what === 1) {
      const n = 1 + (r() < 0.5 ? 1 : 0);
      for (let a = 0; a < n; a++) {
        const ad = nextAd();
        push({ kind: "ad", dur: 17 + Math.floor(r() * 6), ad, presenter: "jari", bed: AD_BED[ad] });
      }
    } else {
      const sp = SPECIALS[(k * 3 + slot) % SPECIALS.length];
      push({
        kind: "special",
        dur: 22 + Math.floor(r() * 8),
        special: sp,
        prev,
        next: peek,
        bed: sp === "traffic" || sp === "reindeer" ? "techno" : "ambient",
      });
    }
  }
  // remainder: an advert break (the last item stretches to the block end)
  while (BLOCK - t > 0.01) {
    const left = BLOCK - t;
    const d = left < 34 ? left : 17 + Math.floor(r() * 6);
    const ad = nextAd();
    push({ kind: "ad", dur: d, ad, presenter: "jari", bed: AD_BED[ad] });
  }
  return out;
}

/** The item on air at programme time p (s), and the one after it. */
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

/** Bed song under a speech item, or null. */
export function bedFor(it: Item): Song | null {
  if (!it.bed) return null;
  return bedOf(it.bed, it.seed % 100000, it.dur);
}
