/**
 * Venue playlists: which genres each establishment style plays (src/sim/venueStyle.ts), how loud inside and
 * how much leaks out of the door, and a wall-clock schedule so a venue's playlist is the same for everyone
 * (multiplayer) and continuous between hearing it outside and walking in. Also the live-band and jukebox
 * song mapping (interiors/band.ts, interiors/audio.ts style ids -> genres).
 */
import type { VenueStyle } from "../sim/venueStyle";
import { clubConcept, type ClubConcept } from "../sim/clubs"; // (clubs)
import { genreGap, hashStr, makeSong, rng, type GenreId, type Song } from "./songs";

export interface Palette {
  genres: [GenreId, number][];
  /** inside level (0..1) */
  level: number;
  /** level leaking out through the door */
  leak: number;
  /** music hours [from, to) */
  open: [number, number];
  /** room size for the indoor reverb */
  room: "small" | "room" | "hall";
  /** crowd cheers / applause between songs */
  applause: number;
}

const P = (genres: [GenreId, number][], level: number, leak: number, open: [number, number], room: Palette["room"], applause = 0): Palette => ({
  genres,
  level,
  leak,
  open,
  room,
  applause,
});

export const PALETTES: Partial<Record<VenueStyle, Palette>> = {
  apres: P(
    [
      ["schlager", 5],
      ["humppa", 2],
      ["polka", 1],
      ["eurodance", 1],
    ],
    0.8,
    0.95,
    [12, 3],
    "room",
    0.5,
  ),
  pub: P(
    [
      ["rockpub", 4],
      ["boogie", 2],
      ["polka", 1],
      ["metal", 1],
    ],
    0.7,
    0.7,
    [14, 2],
    "room",
    0.25,
  ),
  karaoke: P(
    [
      ["karaoke", 5],
      ["schlager", 1],
      ["tango", 1],
    ],
    0.72,
    0.7,
    [17, 3],
    "room",
    0.6,
  ),
  club: P(
    [
      ["eurodance", 3],
      ["techno", 3],
      ["house", 2],
    ],
    0.95,
    1.1,
    [21, 4],
    "hall",
  ),
  arena: P(
    [
      ["schlager", 2],
      ["rockpub", 2],
      ["boogie", 1],
    ],
    0.6,
    0.6,
    [18, 2],
    "hall",
    0.3,
  ),
  lappish: P(
    [
      ["tango", 3],
      ["polka", 2],
      ["jazz", 1],
    ],
    0.45,
    0.2,
    [11, 23],
    "small",
  ),
  seafood: P(
    [
      ["lounge", 2],
      ["jazz", 2],
      ["tango", 1],
    ],
    0.45,
    0.2,
    [11, 23],
    "small",
  ),
  asian: P(
    [
      ["reggae", 3],
      ["latin", 3],
      ["lounge", 1],
    ],
    0.5,
    0.25,
    [11, 23],
    "small",
  ),
  fastfood: P(
    [
      ["karaoke", 2],
      ["eurodance", 1],
      ["reggae", 1],
      ["rockpub", 1],
    ],
    0.5,
    0.25,
    [10, 5],
    "small",
  ),
  cafe: P(
    [
      ["jazz", 3],
      ["lounge", 2],
    ],
    0.5,
    0.3,
    [8, 20],
    "small",
  ),
  kiosk: P(
    [
      ["muzak", 3],
      ["schlager", 1],
    ],
    0.35,
    0.1,
    [6, 24],
    "small",
  ),
  hotel: P(
    [
      ["lounge", 2],
      ["jazz", 2],
      ["muzak", 1],
    ],
    0.32,
    0.12,
    [0, 24],
    "room",
  ),
  shop: P([["muzak", 1]], 0.22, 0, [9, 21], "room"),
  rental: P(
    [
      ["rockpub", 1],
      ["muzak", 1],
      ["eurodance", 1],
    ],
    0.25,
    0,
    [9, 18],
    "small",
  ),
};
/** a club with "après" in its name plays schlager too */
export const CLUB_APRES = P(
  [
    ["schlager", 3],
    ["eurodance", 2],
    ["humppa", 1],
    ["house", 1],
  ],
  0.9,
  1.1,
  [15, 4],
  "hall",
  0.4,
);

/** (clubs) each nightclub's own mix (sim/clubs.ts): retro disco + karaoke sing-alongs, warehouse techno, humppa-meets-house */
export const CLUB_PALETTES: Record<ClubConcept, Palette> = {
  disco: P(
    [
      ["eurodance", 5],
      ["karaoke", 2],
      ["latin", 1],
      ["schlager", 1],
      ["house", 1],
    ],
    0.95,
    1.1,
    [21, 4],
    "hall",
    0.35,
  ),
  techno: P(
    [
      ["techno", 6],
      ["house", 3],
    ],
    1.0,
    1.0,
    [22, 5],
    "hall",
  ),
  lodge: P(
    [
      ["humppa", 3],
      ["house", 3],
      ["schlager", 3],
      ["polka", 1],
      ["eurodance", 1],
    ],
    0.9,
    1.1,
    [15, 4],
    "room",
    0.45,
  ),
};

export function paletteFor(style: VenueStyle, name: string): Palette | null {
  if (style === "club") return CLUB_PALETTES[clubConcept(name)]; // (clubs) per-club concept (the Hissi après club = "lodge")
  // (clubs) CLUB_APRES is superseded by CLUB_PALETTES.lodge (kept exported for anyone still using it)
  return PALETTES[style] ?? null;
}

/** Interior style ids (jukebox, DJ, cabin stereo, band setlist) -> genre. */
export const STYLE_GENRE: Record<string, GenreId> = {
  schlager: "schlager",
  humppa: "humppa",
  techno: "techno",
  eurodance: "eurodance",
  tango: "tango",
  jazz: "jazz",
  lounge: "lounge",
  muzak: "muzak",
  metal: "metal",
  bandrock: "rockpub",
  boogie: "boogie",
  polka: "polka",
  reggae: "reggae",
  latin: "latin",
  karaoke: "karaoke",
  house: "house",
  rockpub: "rockpub",
};

const N_SONGS = 8;

/** A venue's endless playlist, scheduled on the wall clock (seconds). */
export class Playlist {
  readonly songs: Song[] = [];
  private starts: number[] = [];
  private cycle = 0;
  private phase: number;
  constructor(
    readonly id: string,
    pal: Palette,
  ) {
    const r = rng(hashStr(id));
    const tot = pal.genres.reduce((a, g) => a + g[1], 0);
    let last: GenreId | null = null;
    for (let i = 0; i < N_SONGS; i++) {
      let g: GenreId = pal.genres[0][0];
      for (let tries = 0; tries < 3; tries++) {
        let x = r() * tot;
        for (const [id, w] of pal.genres)
          if ((x -= w) <= 0) {
            g = id;
            break;
          }
        if (g !== last || pal.genres.length === 1) break;
      }
      last = g;
      const s = makeSong(g, hashStr(id + ":" + i));
      this.starts.push(this.cycle);
      this.songs.push(s);
      this.cycle += s.dur + genreGap(g);
    }
    this.phase = (hashStr(id + "phase") / 4294967296) * this.cycle;
  }

  /** The song playing (or about to play, if we're in a gap) at wall time w, and its wall start time. */
  at(w: number): { song: Song; start: number } {
    const pos = (((w + this.phase) % this.cycle) + this.cycle) % this.cycle;
    let i = this.songs.length - 1;
    for (let k = 0; k < this.songs.length; k++)
      if (pos < this.starts[k] + this.songs[k].dur) {
        i = k;
        break;
      }
    // in the gap after the last song: the first song of the next cycle
    if (pos >= this.starts[i] + this.songs[i].dur) return { song: this.songs[0], start: w - pos + this.cycle };
    return { song: this.songs[i], start: w - (pos - this.starts[i]) };
  }
}

const liveCache = new Map<string, Song>();
/** The live band's version of a setlist song (fits the band's SONG_S slot). */
export function bandSong(style: string, name: string, seconds: number): Song {
  const k = style + "|" + name;
  let s = liveCache.get(k);
  if (!s) {
    s = makeSong(STYLE_GENRE[style] ?? "rockpub", hashStr(name), { live: true, target: seconds - 2 });
    liveCache.set(k, s);
  }
  return s;
}
