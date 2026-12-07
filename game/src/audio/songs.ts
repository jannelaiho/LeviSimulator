/**
 * Procedural songs: genre palettes, a seeded song generator (key, tempo, progression, melody motif,
 * instrumentation and an intro / verse / chorus / break / outro arrangement) and a light look-ahead scheduler
 * (SongPlayer) that plays them through the instrument bank (bank.ts). All music is original: the generator
 * only uses generic genre conventions (four-on-the-floor, oom-pah, habanera, one-drop, walking bass...)
 * and common diatonic progressions; melodies are random motifs.
 *
 * Cost: a player schedules one bar at a time (when it is < ~0.35 s away) from update(); a note is one
 * AudioBufferSourceNode (+ one GainNode for pitched notes). Drum hits go straight into per-velocity "lanes".
 * Per bar the pattern code allocates nothing but the Web Audio nodes themselves.
 */
import type { Bank, DrumId, InstId, SampleId } from "./bank";

export type GenreId =
  | "schlager"
  | "humppa"
  | "polka"
  | "tango"
  | "eurodance"
  | "techno"
  | "house"
  | "lounge"
  | "jazz"
  | "muzak"
  | "rockpub"
  | "boogie"
  | "metal"
  | "karaoke"
  | "reggae"
  | "latin"
  | "jenkka" // (congamusic) the conga line's own tune
  | "ambient"
  | "joulu"
  | "iskelma"; // (radio) Lapland ambient, Christmas-style shuffle, Finnish schlager ballad (src/radio)

export type SectionKind = "count" | "intro" | "verse" | "chorus" | "break" | "solo" | "outro";
export interface Section {
  kind: SectionKind;
  bars: number;
  /** first bar index of the section within the song */
  at: number;
  /** 0..3 */
  energy: number;
  /** key shift in semitones (karaoke-style lift in the last chorus) */
  shift: number;
}
interface Motif {
  /** step (0..31 over two bars), length (steps), scale-degree offset from the chord root */
  s: Int8Array;
  l: Int8Array;
  d: Int8Array;
}
export interface Song {
  id: string;
  genre: GenreId;
  seed: number;
  title: string;
  bpm: number;
  /** tonic pitch class 0..11 */
  key: number;
  minor: boolean;
  /** seconds per bar */
  barLen: number;
  bars: number;
  dur: number;
  sections: Section[];
  /** chord degree per bar (absolute song bar) */
  chords: Int8Array;
  lead: InstId;
  chord: InstId;
  bass: InstId;
  pad: InstId;
  /** small per-song pattern variation 0..3 */
  v: number;
  live: boolean;
  motifs: { verse: Motif; chorus: Motif };
}

// ------------------------------------------------------------------ helpers

export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length];
const MAJ = [0, 2, 4, 5, 7, 9, 11];
const MIN = [0, 2, 3, 5, 7, 8, 10];

// ------------------------------------------------------------------ the bar context handed to genre patterns

export interface Bar {
  song: Song;
  sec: Section;
  /** bar within the section, bars in the section */
  k: number;
  len: number;
  /** absolute bar */
  abs: number;
  r: () => number;
  /** last bar of the section (fills), first bar of a section */
  fill: boolean;
  first: boolean;
  /** chord degree of this bar */
  deg: number;
  /** bass root (MIDI, ~E1..E2), next bar's bass root */
  root: number;
  next: number;
  /** chord tones of this bar (MIDI, close voicing around 60), 3 or 4 notes */
  ch: number[];
  /** drum hit at a 16th step (0..15, fractions allowed) */
  d(id: DrumId, step: number, vel?: number): void;
  /** pitched note: step, MIDI, length in steps */
  n(inst: InstId, step: number, midi: number, len: number, vel?: number): void;
  /** the bar's chord on an instrument, octave offset */
  c(inst: InstId, step: number, len: number, vel?: number, oct?: number): void;
  /** the song's melody for this bar */
  mel(inst?: InstId, vel?: number, oct?: number): void;
  /** scale note: degree (0-based, can exceed 6) from the bar's chord root, octave anchor */
  sc(deg: number, base: number): number;
}

interface Genre {
  name: string;
  bpm: [number, number];
  /** probability of a minor key */
  minor: number;
  swing8?: number;
  swing16?: number;
  progs: number[][];
  progsMinor?: number[][];
  sevenths?: boolean;
  /** bars per chord */
  harm?: number;
  phrase: number;
  leads: InstId[];
  chords: InstId[];
  basses: InstId[];
  pads?: InstId[];
  /** melody: note density verse / chorus (0..1), register */
  dens: [number, number];
  reg: number;
  /** loudness trim (measured offline so genres sit within a few dB) */
  trim: number;
  /** gap after a song (s) */
  gap: number;
  /** song length range (s) */
  len?: [number, number];
  bar(b: Bar): void;
}

// ------------------------------------------------------------------ shared pattern bits

const fillSnare = (b: Bar, from: number, kit: DrumId = "snare") => {
  for (let s = from; s < 16; s++) b.d(s % 3 === 0 && from < 10 ? "tomHi" : kit, s, 0.45 + 0.5 * ((s - from) / (16 - from)));
};
const liveFill = (b: Bar) => {
  const s = b.song;
  if (!s.live || !b.fill) return false;
  const k = b.r();
  if (k < 0.4) {
    b.d("snare", 12, 0.8);
    b.d("snare", 13, 0.6);
    b.d("tomHi", 14, 0.8);
    b.d("tomLo", 15, 0.9);
  } else if (k < 0.75) {
    for (let i = 8; i < 16; i++) b.d(i < 12 ? "snare" : i < 14 ? "tomHi" : "tomLo", i, 0.5 + 0.06 * (i - 8));
  } else {
    b.d("tomHi", 12, 0.8);
    b.d("tomHi", 13, 0.7);
    b.d("tomLo", 14, 0.8);
    b.d("tomLo", 15, 0.8);
  }
  return true;
};
/** big ending on the last bar of the outro: one long chord + crash */
const ending = (b: Bar, inst: InstId, kick: DrumId = "kick") => {
  if (!(b.sec.kind === "outro" && b.fill)) return false;
  b.d(kick, 0, 1);
  b.d("crash", 0, 0.9);
  b.c(inst, 0, 14, 0.9);
  b.n(b.song.bass, 0, b.root, 14, 1);
  if (b.song.live) for (let s = 4; s < 14; s++) b.d("snare", s, 0.25 + 0.04 * s);
  return true;
};
const crashOnFirst = (b: Bar, vel = 0.7) => {
  if (b.first && b.sec.energy >= 2) b.d("crash", 0, vel);
};

// ------------------------------------------------------------------ genres

const G: Record<GenreId, Genre> = {
  // après-ski party: four on the floor, disco octave bass, off-beat accordion / brass, sing-along tune
  schlager: {
    name: "Après-ski schlager",
    bpm: [118, 132],
    minor: 0.1,
    phrase: 8,
    progs: [
      [0, 4, 5, 3],
      [0, 3, 4, 0],
      [0, 3, 0, 4],
      [5, 3, 0, 4],
      [0, 4, 3, 4],
      [0, 0, 3, 4],
    ],
    progsMinor: [
      [0, 5, 2, 6],
      [0, 3, 4, 0],
    ],
    leads: ["accordion", "brass", "leadSaw", "clarinet"],
    chords: ["accordion", "organ", "brass", "piano"],
    basses: ["bassSynth", "bassFinger", "tuba"],
    pads: ["strings"],
    dens: [0.45, 0.6],
    reg: 67,
    trim: 0.6,
    gap: 3.5,
    len: [130, 200],
    bar(b) {
      const s = b.song,
        e = b.sec.energy,
        kind = b.sec.kind;
      if (ending(b, s.chord)) return;
      crashOnFirst(b);
      if (kind !== "break" || b.k >= b.len - 2) for (let i = 0; i < 16; i += 4) b.d("kick", i, 1);
      if (e >= 2) {
        b.d(s.v & 1 ? "clap" : "snare", 4, 0.8);
        b.d(s.v & 1 ? "clap" : "snare", 12, 0.8);
      }
      if (kind === "chorus") for (let i = 0; i < 16; i += 2) b.d("tamb", i, i % 4 ? 0.7 : 0.4);
      for (let i = 2; i < 16; i += 4) b.d("hatO", i, e >= 2 ? 0.7 : 0.4);
      if (kind !== "intro" || b.k >= 2)
        for (let i = 0; i < 16; i += 2) {
          if (s.bass === "tuba") {
            if (i % 4 === 0) b.n("tuba", i, i % 8 ? b.root + 7 : b.root, 2, 1);
          } else b.n(s.bass, i, i % 4 ? b.root + 12 : b.root, 1.6, i % 4 ? 0.75 : 1);
        }
      if (e >= 1) for (let i = 2; i < 16; i += 4) b.c(s.chord, i, 1.5, 0.75);
      if (kind === "chorus" && s.pad) b.c(s.pad, 0, 16, 0.35);
      if (kind === "verse" || kind === "chorus" || kind === "solo") b.mel(s.lead, 0.85, kind === "chorus" ? 12 : 0);
      if (b.fill && kind !== "outro" && b.sec.kind !== "intro") b.d("snare", 14, 0.6), b.d("snare", 15, 0.8);
      liveFill(b);
    },
  },
  // humppa: fast two-beat, bass on 1 & 3, chord + snare on 2 & 4, clarinet / accordion runs
  humppa: {
    name: "Humppa",
    bpm: [176, 200],
    minor: 0.25,
    phrase: 8,
    progs: [
      [0, 0, 4, 4, 4, 4, 0, 0],
      [0, 3, 4, 0],
      [0, 0, 3, 3, 4, 4, 0, 0],
    ],
    progsMinor: [
      [0, 0, 4, 4, 4, 4, 0, 0],
      [0, 3, 4, 0],
    ],
    leads: ["clarinet", "accordion", "brass"],
    chords: ["accordion", "piano"],
    basses: ["bassUpright", "tuba"],
    dens: [0.6, 0.75],
    reg: 67,
    trim: 1.13,
    gap: 3,
    len: [120, 170],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind;
      if (ending(b, s.chord, "kickSoft")) return;
      crashOnFirst(b, 0.5);
      b.d("kickSoft", 0, 0.9);
      b.d("kickSoft", 8, 0.8);
      b.d("snare", 4, 0.55);
      b.d("snare", 12, 0.55);
      b.d("hatC", 4, 0.5);
      b.d("hatC", 12, 0.5);
      b.n(s.bass, 0, b.root, 3, 1);
      b.n(s.bass, 8, b.r() < 0.6 ? b.root + 7 : b.root - 5, 3, 0.9);
      if (kind !== "intro" || b.k >= 1) {
        b.c(s.chord, 4, 2.5, 0.8);
        b.c(s.chord, 12, 2.5, 0.8);
      }
      if (kind !== "break") b.mel(s.lead, 0.85, kind === "chorus" ? 12 : 5);
      else for (let i = 0; i < 16; i += 2) b.n(s.lead, i, b.sc((i / 2) % 5, 72), 1.8, 0.6);
      if (b.fill && kind !== "outro") fillSnare(b, 13, "snareSoft");
    },
  },
  // accordion polka: oom-pah tuba on 8ths, accordion chords on the off-beats, accordion melody
  polka: {
    name: "Accordion polka",
    bpm: [108, 126],
    minor: 0.15,
    phrase: 8,
    progs: [
      [0, 4, 4, 0],
      [0, 0, 4, 4, 4, 4, 0, 0],
      [0, 3, 4, 0],
    ],
    leads: ["accordion", "clarinet"],
    chords: ["accordion"],
    basses: ["tuba", "bassUpright"],
    dens: [0.7, 0.8],
    reg: 69,
    trim: 1.3,
    gap: 3,
    len: [110, 160],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind;
      if (ending(b, s.chord, "kickSoft")) return;
      for (let i = 0; i < 16; i += 4) b.n(s.bass, i, i % 8 ? b.root + 7 : b.root, 1.8, 1);
      for (let i = 2; i < 16; i += 4) {
        b.c(s.chord, i, 1.2, 0.7);
        b.d("snareSoft", i, 0.5);
      }
      b.d("kickSoft", 0, 0.6);
      b.d("kickSoft", 8, 0.5);
      if (kind !== "intro") b.mel("accordion", 0.9, kind === "chorus" ? 12 : 5);
      if (kind === "chorus") for (let i = 0; i < 16; i += 4) b.d("tamb", i + 2, 0.5);
    },
  },
  // Finnish-tango-ish: minor, habanera bass, staccato chords, a wistful accordion / strings line
  tango: {
    name: "Tango",
    bpm: [100, 120],
    minor: 0.9,
    phrase: 8,
    progs: [
      [0, 3, 4, 0],
      [0, 5, 3, 4],
    ],
    progsMinor: [
      [0, 0, 4, 4, 4, 4, 0, 0],
      [0, 3, 4, 0],
      [0, 6, 5, 4],
      [0, 3, 6, 2, 5, 3, 4, 4],
    ],
    leads: ["accordion", "strings", "clarinet"],
    chords: ["piano", "accordion"],
    basses: ["bassUpright"],
    pads: ["strings"],
    dens: [0.4, 0.5],
    reg: 67,
    trim: 1.54,
    gap: 4,
    len: [120, 180],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind;
      if (ending(b, s.chord, "kickSoft")) return;
      // habanera: dotted 8th + 16th + two 8ths
      b.n(s.bass, 0, b.root, 2.6, 1);
      b.n(s.bass, 3, b.root + 7, 0.9, 0.7);
      b.n(s.bass, 4, b.root + 7, 1.8, 0.8);
      b.n(s.bass, 6, b.root + 12, 1.6, 0.7);
      b.n(s.bass, 8, b.root, 2.6, 0.95);
      b.n(s.bass, 11, b.root + 7, 0.9, 0.7);
      b.n(s.bass, 12, b.root + 7, 1.8, 0.8);
      b.n(s.bass, 14, b.next, 1.6, 0.7);
      b.c(s.chord, 0, 1.2, 0.9);
      b.c(s.chord, 4, 1, 0.6);
      b.c(s.chord, 8, 1.2, 0.85);
      b.c(s.chord, 12, 1, 0.6);
      b.d("kickSoft", 0, 0.6);
      b.d("kickSoft", 8, 0.5);
      if (b.sec.energy >= 2) {
        b.d("rim", 4, 0.4);
        b.d("rim", 12, 0.45);
        b.d("brush", 14, 0.5);
      }
      if (kind === "chorus" && s.pad) b.c(s.pad, 0, 16, 0.3);
      if (kind !== "intro") b.mel(s.lead, 0.9, kind === "chorus" ? 12 : 0);
    },
  },
  // Euro dance: 4otf, off-beat octave bass, supersaw stabs, minor, big chorus lead, snare-roll build
  eurodance: {
    name: "Euro dance",
    bpm: [132, 142],
    minor: 0.85,
    phrase: 8,
    progs: [
      [0, 4, 5, 3],
      [5, 3, 0, 4],
    ],
    progsMinor: [
      [0, 5, 2, 6],
      [0, 6, 5, 6],
      [0, 3, 5, 4],
      [5, 6, 0, 0],
    ],
    leads: ["supersaw", "leadSquare", "leadSaw"],
    chords: ["supersaw", "piano"],
    basses: ["bassSynth"],
    pads: ["pad"],
    dens: [0.45, 0.65],
    reg: 67,
    trim: 0.4,
    gap: 0.6,
    len: [150, 220],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind,
        e = b.sec.energy;
      const brk = kind === "break";
      if (!brk || b.k < 1) for (let i = 0; i < 16; i += 4) b.d("kickBig", i, 1);
      if (!brk) {
        b.d("clap", 4, 0.8);
        b.d("clap", 12, 0.8);
      }
      for (let i = 0; i < 16; i++)
        if (i % 4 === 2) b.d("hatO", i, 0.6);
        else if (e >= 2) b.d("hatC", i, i % 2 ? 0.35 : 0.5);
      if (brk && b.fill) for (let i = 0; i < 16; i++) b.d("snare", i, 0.3 + i * 0.04);
      if (!brk) for (let i = 2; i < 16; i += 4) b.n(s.bass, i, b.root + (i === 14 && s.v & 1 ? 12 : 0), 1.7, 1);
      const stab = s.v & 2 ? [0, 3, 6, 10, 12] : [2, 6, 10, 13];
      if (kind === "chorus" || kind === "solo") for (const i of stab) b.c(s.chord, i, 1.5, 0.75);
      else if (kind === "verse" && s.pad) b.c(s.pad, 0, 16, 0.4);
      if (brk) b.c("piano", 0, 8, 0.7), b.c("piano", 8, 6, 0.6);
      if (kind === "chorus" || (kind === "break" && b.k >= b.len / 2)) b.mel(s.lead, 0.75, 12);
    },
  },
  // techno: rolling 16th bass between the kicks, off-beat open hats, dub stabs, a pluck arp
  techno: {
    name: "Techno",
    bpm: [124, 130],
    minor: 0.95,
    phrase: 8,
    harm: 4,
    progs: [[0, 3]],
    progsMinor: [
      [0, 5],
      [0, 6],
      [0, 3],
      [0, 0, 5, 6],
    ],
    leads: ["pluck", "bell"],
    chords: ["supersaw", "organ"],
    basses: ["bassSynth", "bassSub"],
    dens: [0.5, 0.5],
    reg: 72,
    trim: 0.46,
    gap: 0.5,
    len: [170, 240],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind,
        e = b.sec.energy;
      if (kind !== "break") for (let i = 0; i < 16; i += 4) b.d("kickBig", i, 1);
      if (e >= 2) {
        b.d("clap", 4, 0.5);
        b.d("clap", 12, 0.5);
      }
      for (let i = 2; i < 16; i += 4) b.d("hatO", i, 0.55);
      if (e >= 2) for (let i = 0; i < 16; i++) if (i % 4 !== 2) b.d("hatC", i, 0.22 + 0.1 * (i % 2));
      if (s.v & 1) {
        b.d("rim", 3, 0.4);
        b.d("rim", 11, 0.35);
        b.d("rim", 14, 0.3);
      }
      if (kind !== "intro" && kind !== "break")
        for (let i = 0; i < 16; i++) if (i % 4 && b.r() < 0.85) b.n(s.bass, i, b.root + (b.r() < 0.12 ? 12 : 0), 0.8, 0.85);
      if (b.abs % 2 === 0 && kind !== "intro") {
        b.c(s.chord, 6, 2, 0.5);
        b.c(s.chord, 10, 1.5, 0.25);
      }
      if (kind === "chorus" || kind === "solo" || kind === "break") {
        const arp = s.v & 2 ? [0, 3, 6, 8, 11, 14] : [0, 2, 4, 6, 8, 10, 12, 14];
        for (let j = 0; j < arp.length; j++) b.n(s.lead, arp[j], b.ch[(j * (s.v + 1)) % b.ch.length] + 12, 1.5, 0.45);
      }
    },
  },
  // house: piano chords on the off-beats, organ-ish bass, shaker
  house: {
    name: "House",
    bpm: [120, 126],
    minor: 0.5,
    phrase: 8,
    sevenths: true,
    progs: [
      [0, 5, 3, 4],
      [3, 4, 0, 5],
    ],
    progsMinor: [
      [0, 6, 5, 6],
      [0, 3, 6, 2],
    ],
    leads: ["organ", "vibes"],
    chords: ["piano", "organ", "epiano"],
    basses: ["bassSynth", "bassSub"],
    dens: [0.35, 0.5],
    reg: 72,
    trim: 0.6,
    gap: 0.5,
    len: [160, 220],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind;
      if (kind !== "break") for (let i = 0; i < 16; i += 4) b.d("kick", i, 1);
      b.d("clap", 4, 0.6);
      b.d("clap", 12, 0.6);
      for (let i = 2; i < 16; i += 4) b.d("hatO", i, 0.5);
      for (let i = 0; i < 16; i++) b.d("shaker", i, i % 2 ? 0.6 : 0.35);
      if (kind !== "intro") {
        b.n(s.bass, 0, b.root, 1.5, 1);
        b.n(s.bass, 3, b.root + 12, 1, 0.6);
        b.n(s.bass, 6, b.root, 1.5, 0.9);
        b.n(s.bass, 10, b.root + 7, 1.5, 0.7);
      }
      const pat = s.v & 1 ? [2, 6, 10, 14] : [0, 3, 6, 10];
      if (kind !== "intro" || b.k >= b.len / 2) for (const i of pat) b.c(s.chord, i, 1.6, 0.6);
      if (kind === "chorus" || kind === "solo") b.mel(s.lead, 0.6, 12);
    },
  },
  // bossa lounge: rim clave, shaker, dotted bass, syncopated e-piano comping, flute / vibes melody
  lounge: {
    name: "Bossa lounge",
    bpm: [118, 136],
    minor: 0.35,
    phrase: 8,
    sevenths: true,
    progs: [
      [0, 0, 1, 4],
      [1, 4, 0, 5],
      [3, 2, 1, 4],
      [0, 5, 1, 4],
    ],
    progsMinor: [
      [0, 3, 6, 2],
      [3, 4, 0, 0],
    ],
    leads: ["flute", "vibes", "epiano"],
    chords: ["epiano", "gtrClean", "piano"],
    basses: ["bassUpright", "bassFinger"],
    pads: ["pad", "strings"],
    dens: [0.35, 0.45],
    reg: 72,
    trim: 1.45,
    gap: 4,
    len: [130, 190],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind;
      if (ending(b, s.chord, "kickSoft")) return;
      b.n(s.bass, 0, b.root, 5, 0.95);
      b.n(s.bass, 6, b.root + 7, 2, 0.75);
      b.n(s.bass, 8, b.root + 7, 5, 0.85);
      b.n(s.bass, 14, b.next, 2, 0.75);
      for (const i of [0, 3, 6, 10, 12]) b.d("rim", i, 0.45);
      for (let i = 0; i < 16; i += 2) b.d("shaker", i, i % 4 ? 0.6 : 0.4);
      b.d("kickSoft", 0, 0.5);
      b.d("kickSoft", 8, 0.4);
      const comp = s.v & 1 ? [0, 3, 6, 10, 13] : [2, 5, 8, 11, 14];
      for (const i of comp) b.c(s.chord, i, 2, 0.55);
      if (kind === "chorus" && s.pad) b.c(s.pad, 0, 16, 0.25);
      if (kind !== "intro") b.mel(s.lead, 0.75, kind === "chorus" ? 12 : 5);
    },
  },
  // swing jazz trio: ride + feathered kick, walking bass, piano comping, vibes / piano lines
  jazz: {
    name: "Swing trio",
    bpm: [104, 150],
    minor: 0.2,
    phrase: 8,
    sevenths: true,
    swing8: 0.32,
    progs: [
      [1, 4, 0, 0],
      [0, 5, 1, 4],
      [2, 5, 1, 4],
      [0, 3, 1, 4],
    ],
    progsMinor: [
      [0, 3, 1, 4],
      [0, 5, 1, 4],
    ],
    leads: ["vibes", "piano", "epiano"],
    chords: ["piano", "epiano"],
    basses: ["bassUpright"],
    dens: [0.5, 0.6],
    reg: 72,
    trim: 1.56,
    gap: 4,
    len: [120, 180],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind;
      if (ending(b, s.chord, "kickSoft")) return;
      for (const i of [0, 4, 6, 8, 12, 14]) b.d("ride", i, i % 4 ? 0.55 : 0.8);
      b.d("hatPedal", 4, 0.7);
      b.d("hatPedal", 12, 0.7);
      if (b.r() < 0.3) b.d("snareSoft", pick(b.r, [6, 10, 14]), 0.35);
      for (let q = 0; q < 4; q++) {
        const n = q === 3 ? b.next + (b.r() < 0.5 ? 1 : -1) : q === 0 ? b.root : b.root + pick(b.r, q === 2 ? [7, 7, 4, 3] : [2, 3, 4, 5]);
        b.n(s.bass, q * 4, n, 3.6, q === 0 ? 1 : 0.8);
        b.d("kickSoft", q * 4, 0.15);
      }
      const c1 = pick(b.r, [0, 2, 6]),
        c2 = pick(b.r, [8, 10, 14]);
      b.c(s.chord, c1, 2.5, 0.55);
      b.c(s.chord, c2, 2, 0.45);
      if (kind !== "intro") b.mel(s.lead, 0.7, kind === "chorus" || kind === "solo" ? 12 : 5);
    },
  },
  // shop / kiosk background: soft bossa-lite with vibes and pads
  muzak: {
    name: "Muzak",
    bpm: [92, 108],
    minor: 0.1,
    phrase: 8,
    sevenths: true,
    progs: [
      [0, 5, 3, 4],
      [0, 3, 1, 4],
      [3, 4, 2, 5],
    ],
    leads: ["vibes", "flute", "marimba"],
    chords: ["epiano", "pad"],
    basses: ["bassFinger", "bassSub"],
    pads: ["pad"],
    dens: [0.35, 0.4],
    reg: 72,
    trim: 1.15,
    gap: 3,
    len: [120, 160],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind;
      if (ending(b, s.chord, "kickSoft")) return;
      b.n(s.bass, 0, b.root, 5, 0.9);
      b.n(s.bass, 6, b.root + 7, 2, 0.6);
      b.n(s.bass, 8, b.root + 12, 4, 0.7);
      b.n(s.bass, 12, b.root + 7, 3, 0.6);
      b.d("kickSoft", 0, 0.5);
      b.d("kickSoft", 10, 0.35);
      b.d("rim", 4, 0.3);
      b.d("rim", 12, 0.3);
      for (let i = 0; i < 16; i += 2) b.d("shaker", i, 0.45);
      b.c(s.pad, 0, 16, 0.3);
      if (s.chord !== "pad") for (const i of [2, 6, 10, 14]) b.c(s.chord, i, 2, 0.4);
      if (kind !== "intro") b.mel(s.lead, 0.7, 5);
    },
  },
  // rock pub: driving kit, eighth-note bass, power chords and chugs, organ / lead guitar
  rockpub: {
    name: "Pub rock",
    bpm: [112, 148],
    minor: 0.35,
    phrase: 8,
    progs: [
      [0, 3, 4, 3],
      [0, 4, 5, 3],
      [0, 6, 3, 0],
      [0, 3, 0, 4],
    ],
    progsMinor: [
      [0, 5, 6, 0],
      [0, 6, 5, 6],
      [0, 3, 5, 4],
    ],
    leads: ["gtrLead", "organ", "gtrLead"],
    chords: ["gtrPower"],
    basses: ["bassFinger"],
    pads: ["organ"],
    dens: [0.45, 0.55],
    reg: 67,
    trim: 0.68,
    gap: 4,
    len: [140, 200],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind,
        e = b.sec.energy;
      if (ending(b, "gtrPower")) return;
      crashOnFirst(b, 0.8);
      b.d("kick", 0, 1);
      b.d("kick", 8, 0.95);
      if (s.v & 1) b.d("kick", 10, 0.8);
      if (e >= 3) b.d("kick", 6, 0.7);
      if (kind !== "intro" || b.k >= b.len / 2) {
        b.d("snare", 4, 0.95);
        b.d("snare", 12, 0.95);
      }
      for (let i = 0; i < 16; i += 2) b.d(e >= 3 ? "ride" : "hatC", i, i % 4 ? 0.55 : 0.8);
      for (let i = 0; i < 16; i += 2) b.n(s.bass, i, b.root, 1.7, i % 4 ? 0.8 : 1);
      const pr = b.ch[0] - 12; // power chords on the chord root
      if (kind === "verse" && !(s.v & 2)) for (let i = 0; i < 16; i += 2) b.n("gtrChug", i, pr - 12, 1.5, 0.7);
      else {
        b.n("gtrPower", 0, pr - 12, 7, 0.85);
        b.n("gtrPower", 8, pr - 12, b.r() < 0.5 ? 7 : 3, 0.8);
        if (e >= 3) b.n("gtrPower", 14, pr - 12, 2, 0.7);
      }
      if (kind === "chorus" && s.pad === "organ") b.c("organ", 0, 16, 0.3);
      if (kind === "chorus" || kind === "solo") b.mel(s.lead, 0.8, kind === "solo" ? 5 : 0);
      if (!liveFill(b) && b.fill && kind !== "outro") fillSnare(b, 12);
    },
  },
  // shuffle boogie: 12-bar blues, piano left-hand boogie, swung kit
  boogie: {
    name: "Boogie",
    bpm: [130, 156],
    minor: 0,
    phrase: 12,
    swing8: 0.33,
    progs: [
      [0, 0, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4],
      [0, 3, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4],
    ],
    leads: ["piano", "brass", "gtrLead"],
    chords: ["piano", "organ", "brass"],
    basses: ["bassUpright", "bassFinger"],
    dens: [0.55, 0.65],
    reg: 72,
    trim: 0.875,
    gap: 4,
    len: [120, 170],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind;
      if (ending(b, s.chord)) return;
      crashOnFirst(b, 0.6);
      b.d("kick", 0, 0.9);
      b.d("kick", 8, 0.8);
      b.d("snare", 4, 0.8);
      b.d("snare", 12, 0.85);
      for (let i = 0; i < 16; i += 2) b.d("hatC", i, i % 4 ? 0.5 : 0.7);
      const walk = [0, 4, 7, 9, 10, 9, 7, 4];
      for (let i = 0; i < 8; i++) b.n(s.bass, i * 2, b.root + walk[i], 1.8, i % 2 ? 0.75 : 0.95);
      for (let i = 0; i < 8; i++) b.n("piano", i * 2, b.root + 12 + walk[i], 1.6, 0.45);
      if (s.chord !== "piano" && kind !== "intro") {
        b.c(s.chord, 2, 1.5, 0.55);
        b.c(s.chord, 10, 1.5, 0.55);
      }
      if (kind !== "intro") b.mel(s.lead, 0.75, kind === "chorus" || kind === "solo" ? 12 : 5);
      if (!liveFill(b) && b.fill && kind !== "outro") fillSnare(b, 13);
    },
  },
  // "Lapland metal": double kick, chugging 16ths, power chords, lead guitar
  metal: {
    name: "Lapland metal",
    bpm: [140, 168],
    minor: 1,
    phrase: 8,
    progs: [[0, 5, 6, 0]],
    progsMinor: [
      [0, 0, 5, 6],
      [0, 5, 3, 4],
      [0, 6, 5, 4],
      [0, 1, 0, 6],
    ],
    leads: ["gtrLead"],
    chords: ["gtrPower"],
    basses: ["bassFinger"],
    dens: [0.5, 0.6],
    reg: 67,
    trim: 0.45,
    gap: 4,
    len: [130, 180],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind,
        e = b.sec.energy;
      if (ending(b, "gtrPower", "kickBig")) return;
      crashOnFirst(b, 0.9);
      const pr = b.ch[0] - 24;
      if (e >= 3) for (let i = 0; i < 16; i++) b.d("kick", i, i % 2 ? 0.7 : 0.9);
      else {
        b.d("kick", 0, 1);
        b.d("kick", 3, 0.8);
        b.d("kick", 8, 1);
        b.d("kick", 10, 0.8);
      }
      b.d("snare", 4, 1);
      b.d("snare", 12, 1);
      for (let i = 0; i < 16; i += 2) b.d(e >= 3 ? "ride" : "hatC", i, 0.6);
      for (let i = 0; i < 16; i++) {
        if (kind === "chorus" && i % 8 === 0) b.n("gtrPower", i, pr, 7.5, 0.9);
        else if (kind !== "chorus" && b.r() < 0.85) b.n("gtrChug", i, pr, 0.9, i % 4 ? 0.6 : 0.85);
        if (i % 2 === 0) b.n(s.bass, i, b.root, 1.8, 0.9);
      }
      if (kind === "chorus" || kind === "solo") b.mel("gtrLead", 0.75, 0);
      if (!liveFill(b) && b.fill && kind !== "outro") fillSnare(b, 12);
    },
  },
  // karaoke backing track: pop / power ballad, piano + strings, a soft guide melody, a key change at the end
  karaoke: {
    name: "Karaoke backing",
    bpm: [72, 112],
    minor: 0.3,
    phrase: 8,
    progs: [
      [0, 4, 5, 3],
      [0, 5, 3, 4],
      [5, 3, 0, 4],
      [0, 3, 5, 4],
    ],
    progsMinor: [
      [0, 5, 2, 6],
      [0, 3, 6, 2],
    ],
    leads: ["bell", "vibes", "flute"],
    chords: ["piano", "epiano"],
    basses: ["bassFinger", "bassSynth"],
    pads: ["strings", "pad"],
    dens: [0.4, 0.5],
    reg: 72,
    trim: 1.03,
    gap: 5,
    len: [130, 200],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind,
        e = b.sec.energy;
      if (ending(b, s.chord)) return;
      crashOnFirst(b, 0.6);
      if (e >= 2) {
        b.d("kick", 0, 0.9);
        b.d("kick", 8, 0.8);
        if (s.v & 1) b.d("kick", 10, 0.6);
        b.d("snare", 4, 0.75);
        b.d("snare", 12, 0.8);
        for (let i = 0; i < 16; i += 2) b.d("hatC", i, 0.4);
      }
      b.n(s.bass, 0, b.root, 7, 0.9);
      b.n(s.bass, 8, b.r() < 0.5 ? b.root : b.root + 7, 7, 0.8);
      if (e <= 2) for (let i = 0; i < 16; i += 2) b.n(s.chord, i, b.ch[(i / 2) % b.ch.length] + (i >= 8 ? 12 : 0), 2.5, 0.5);
      else {
        b.c(s.chord, 0, 6, 0.7);
        b.c(s.chord, 6, 2, 0.5);
        b.c(s.chord, 8, 7, 0.65);
      }
      if ((kind === "chorus" || kind === "solo") && s.pad) b.c(s.pad, 0, 16, 0.35);
      if (kind !== "intro") b.mel(s.lead, 0.5, 5);
      if (b.fill && e >= 2 && kind !== "outro") fillSnare(b, 12, "snareSoft");
    },
  },
  // reggae one-drop: kick + rim on 3, guitar skank on the off-beats, organ bubble, melodic bass
  reggae: {
    name: "Reggae",
    bpm: [72, 84],
    minor: 0.4,
    phrase: 8,
    swing16: 0.2,
    progs: [
      [0, 3, 0, 4],
      [0, 4, 5, 3],
      [0, 3, 4, 3],
    ],
    progsMinor: [
      [0, 3, 0, 3],
      [0, 6, 5, 6],
    ],
    leads: ["accordion", "flute", "organ"],
    chords: ["gtrMute"],
    basses: ["bassSub", "bassFinger"],
    dens: [0.35, 0.45],
    reg: 67,
    trim: 1.34,
    gap: 4,
    len: [140, 200],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind;
      if (ending(b, "organ", "kickSoft")) return;
      b.d("kick", 8, 0.9);
      b.d("rim", 8, 0.7);
      for (let i = 0; i < 16; i += 2) b.d("hatC", i, i % 4 ? 0.4 : 0.25);
      if (b.fill && kind !== "outro") b.d("snare", 14, 0.5);
      // skank on beats 2 and 4 + organ bubble
      b.c("gtrMute", 4, 1, 0.8);
      b.c("gtrMute", 12, 1, 0.8);
      if (kind !== "intro") for (const i of [2, 3, 6, 7, 10, 11, 14, 15]) b.n("organ", i, b.ch[i % b.ch.length], 0.8, i % 2 ? 0.3 : 0.45);
      const bl =
        s.v & 1
          ? [
              [0, 0, 3],
              [3, 7, 1],
              [6, 12, 2],
              [10, 7, 2],
              [12, 5, 2],
            ]
          : [
              [2, 0, 2],
              [4, 0, 1],
              [6, 7, 2],
              [10, 12, 3],
              [14, 10, 2],
            ];
      for (const [st, iv, l] of bl) b.n(s.bass, st, b.root + iv, l, 0.95);
      if (kind === "chorus" || kind === "solo" || kind === "verse") b.mel(s.lead, 0.7, kind === "chorus" ? 12 : 5);
    },
  },
  // latin / cumbia: son clave, congas, guiro-ish shaker, piano montuno, anticipated bass
  latin: {
    name: "Latin",
    bpm: [92, 108],
    minor: 0.45,
    phrase: 8,
    progs: [
      [0, 3, 4, 3],
      [0, 4, 4, 0],
      [0, 3, 4, 0],
    ],
    progsMinor: [
      [0, 3, 4, 0],
      [0, 6, 5, 4],
    ],
    leads: ["flute", "brass", "marimba"],
    chords: ["piano", "marimba"],
    basses: ["bassUpright", "bassFinger"],
    dens: [0.5, 0.6],
    reg: 72,
    trim: 1.64,
    gap: 4,
    len: [130, 190],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind;
      if (ending(b, "piano", "kickSoft")) return;
      const clave = b.abs % 2 === 0 ? [0, 3, 6] : [4, 8];
      for (const i of clave) b.d("clave", i, 0.6);
      for (let i = 0; i < 16; i++) b.d("shaker", i, i % 4 === 0 ? 0.6 : 0.35);
      b.d("congaLo", 6, 0.7);
      b.d("congaHi", 7, 0.6);
      b.d("congaHi", 12, 0.8);
      b.d("congaLo", 14, 0.8);
      b.d("congaHi", 15, 0.5);
      if (s.v & 1) b.d("cowbell", 0, 0.45), b.d("cowbell", 8, 0.4);
      b.d("kickSoft", 0, 0.6);
      b.d("kickSoft", 8, 0.5);
      // tumbao bass: anticipations on the "and of 2" and beat 4
      b.n(s.bass, 6, b.root + 7, 5, 0.95);
      b.n(s.bass, 12, b.next, 4, 0.9);
      if (kind !== "intro" || b.k >= 1) {
        const ch = b.ch;
        for (let i = 0; i < 16; i += 2) {
          const off = (i / 2) % 2 === 1;
          b.n(s.chord, i + (off ? 1 : 0), ch[(i / 2) % ch.length] + (off ? 12 : 0), 1.2, 0.45);
        }
      }
      if (kind !== "intro") b.mel(s.lead, 0.7, kind === "chorus" ? 12 : 5);
    },
  },
  // (congamusic) letkajenkka-style conga tune: bouncy 4/4 at exactly the conga beat (player/emotes.ts CONGA_BPS = 2.2
  // beats/s = 132 bpm), oom-pah bass, accordion "pah" on every off-beat 8th, the snare / clap on 2 & 4 (the kicks),
  // and the jenkka "hop-hop-hop" stabs closing every 4-bar phrase. Original motifs only (generic polka / jenkka idiom).
  jenkka: {
    name: "Conga jenkka",
    bpm: [132, 132],
    minor: 0.12,
    phrase: 8,
    progs: [
      [0, 0, 4, 4, 4, 4, 0, 0],
      [0, 3, 4, 0, 0, 3, 4, 0],
      [0, 0, 3, 0, 4, 4, 0, 0],
      [0, 4, 0, 4, 3, 0, 4, 0],
    ],
    progsMinor: [
      [0, 0, 4, 4, 4, 4, 0, 0],
      [0, 3, 4, 0],
    ],
    leads: ["accordion", "clarinet"],
    chords: ["accordion"],
    basses: ["tuba", "bassUpright"],
    dens: [0.62, 0.78],
    reg: 69,
    trim: 1.25,
    gap: 0,
    len: [95, 130],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind,
        e = b.sec.energy;
      if (ending(b, s.chord, "kickSoft")) return;
      crashOnFirst(b, 0.45);
      const hop = b.k % 4 === 3 && kind !== "intro"; // the "hop-hop-hop" bar
      // oom-pah: root / fifth on the beats 1 & 3, a walk-up into the next chord on the 4-and
      b.n(s.bass, 0, b.root, 3, 1);
      if (!hop) b.n(s.bass, 8, b.r() < 0.7 ? b.root + 7 : b.root - 5, 3, 0.9);
      if (b.fill || b.r() < 0.25) b.n(s.bass, 14, b.next + (b.next > b.root ? -2 : 2), 1.6, 0.7);
      b.d("kickSoft", 0, 0.9);
      if (!hop) b.d("kickSoft", 8, 0.75);
      // the kicks (2 & 4): snare + clap in the busy sections
      b.d("snare", 4, 0.62);
      b.d("snare", 12, hop ? 0.8 : 0.62);
      if (e >= 3 || s.v & 1) {
        b.d("clap", 4, 0.55);
        b.d("clap", 12, 0.55);
      }
      for (let i = 2; i < 16; i += 4) b.d(kind === "chorus" ? "tamb" : "hatC", i, 0.45);
      // accordion "pah" on every off-beat 8th (the bounce), short and dry
      if (kind !== "intro" || b.k >= 2) for (let i = 2; i < 16; i += 4) if (!(hop && i >= 8)) b.c(s.chord, i, 1.1, 0.72);
      if (hop)
        for (const i of [8, 10, 12]) {
          b.c(s.chord, i, 0.9, 0.9);
          b.d("kickSoft", i, 0.7);
        }
      if (kind === "break") for (let i = 0; i < 16; i += 2) b.n(s.lead, i, b.sc([0, 2, 4, 2, 0, 4, 7, 4][i / 2], 72), 1.6, 0.6);
      else if (kind !== "intro" || b.k >= b.len - 2) b.mel(s.lead, 0.85, kind === "chorus" ? 12 : 5);
    },
  },
  // (radio) Lapland ambient: slow pads, sub bass, sparse bell arpeggios, a shaker only when it lifts (src/radio)
  ambient: {
    name: "Lapland ambient",
    bpm: [68, 82],
    minor: 0.6,
    phrase: 8,
    harm: 2,
    sevenths: true,
    progs: [
      [0, 5, 3, 4],
      [0, 3, 5, 4],
    ],
    progsMinor: [
      [0, 5],
      [0, 3, 5, 6],
      [0, 6, 5, 3],
    ],
    leads: ["flute", "vibes", "bell"],
    chords: ["pad", "strings"],
    basses: ["bassSub"],
    pads: ["strings", "pad"],
    dens: [0.28, 0.38],
    reg: 72,
    trim: 1.0,
    gap: 4,
    len: [130, 180],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind,
        e = b.sec.energy;
      if (b.sec.kind === "outro" && b.fill) {
        b.c(s.chord, 0, 16, 0.6);
        b.n(s.bass, 0, b.root, 16, 0.8);
        b.n("bell", 0, b.ch[0] + 24, 8, 0.4);
        return;
      }
      if (b.k % 2 === 0) b.c(s.chord, 0, 32, 0.55);
      b.n(s.bass, 0, b.root, b.k % 2 ? 15 : 31, 0.75);
      const arp = s.v & 1 ? [0, 6, 10, 12] : [0, 3, 8, 11, 14];
      for (let j = 0; j < arp.length; j++) if (b.r() < (kind === "intro" ? 0.5 : 0.75)) b.n("bell", arp[j], b.ch[(j + b.k) % b.ch.length] + 12, 4, 0.32);
      if (e >= 2) {
        b.d("kickSoft", 0, 0.45);
        if (s.v & 2) b.d("kickSoft", 10, 0.3);
        b.d("rim", 12, 0.25);
      }
      if (kind === "chorus") {
        for (let i = 2; i < 16; i += 4) b.d("shaker", i, 0.35);
        if (s.pad !== s.chord) b.c(s.pad, 0, 16, 0.3, 1);
      }
      if (kind === "verse" || kind === "chorus" || kind === "solo") b.mel(s.lead, 0.6, kind === "chorus" ? 12 : 5);
    },
  },
  // (radio) Christmas-style shuffle: sleigh-bell 8ths (tamb + shaker), brushed kit, walking bass, piano on 2 & 4, a
  // glockenspiel doubling the tune in the chorus. Original motifs only (no carol melodies).
  joulu: {
    name: "Christmas shuffle",
    bpm: [104, 124],
    minor: 0.08,
    phrase: 8,
    swing8: 0.22,
    progs: [
      [0, 3, 4, 0],
      [0, 5, 1, 4],
      [0, 3, 0, 4],
      [0, 0, 3, 4],
      [0, 2, 3, 4],
    ],
    progsMinor: [[0, 3, 4, 0]],
    leads: ["brass", "flute", "clarinet"],
    chords: ["piano", "organ"],
    basses: ["bassUpright", "tuba"],
    pads: ["strings"],
    dens: [0.5, 0.6],
    reg: 69,
    trim: 1.05,
    gap: 4,
    len: [130, 170],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind,
        e = b.sec.energy;
      if (ending(b, s.chord, "kickSoft")) {
        b.d("tamb", 0, 0.9);
        b.n("bell", 0, b.ch[2] + 12, 12, 0.6);
        return;
      }
      crashOnFirst(b, 0.4);
      for (let i = 0; i < 16; i += 2) b.d("tamb", i, i % 4 ? 0.7 : 0.45);
      if (e >= 2) for (let i = 1; i < 16; i += 2) b.d("shaker", i, 0.3);
      b.d("kickSoft", 0, 0.8);
      b.d("kickSoft", 8, 0.65);
      b.d(e >= 3 ? "snare" : "brush", 4, e >= 3 ? 0.6 : 0.7);
      b.d(e >= 3 ? "snare" : "brush", 12, e >= 3 ? 0.65 : 0.7);
      if (kind !== "intro" || b.k >= 2)
        for (let q = 0; q < 4; q++) b.n(s.bass, q * 4, q === 3 ? b.next + (b.next > b.root ? -1 : 1) : q % 2 ? b.root + 7 : b.root, 3.5, q ? 0.8 : 1);
      if (kind !== "intro") {
        b.c(s.chord, 4, 2.5, 0.6);
        b.c(s.chord, 12, 2.5, 0.6);
      } else for (let i = 0; i < 16; i += 4) b.n("bell", i, b.ch[(i / 4) % b.ch.length] + 12, 3, 0.45);
      if (kind === "chorus" && s.pad) b.c(s.pad, 0, 16, 0.3);
      if (kind === "chorus" || kind === "solo") b.mel("bell", 0.4, 17);
      if (kind !== "intro") b.mel(s.lead, 0.8, kind === "chorus" ? 12 : 5);
      if (b.fill && kind !== "outro" && kind !== "intro") fillSnare(b, 13, "snareSoft");
    },
  },
  // (radio) iskelmä ballad: a wistful Finnish schlager, minor more often than not, piano arpeggios in the verse, block
  // chords + strings in the chorus, a steady soft kit
  iskelma: {
    name: "Iskelmä",
    bpm: [90, 108],
    minor: 0.7,
    phrase: 8,
    progs: [
      [0, 4, 5, 3],
      [0, 5, 3, 4],
      [5, 3, 0, 4],
    ],
    progsMinor: [
      [0, 3, 6, 2],
      [0, 5, 3, 4],
      [0, 3, 4, 0],
      [0, 6, 3, 4],
    ],
    leads: ["accordion", "strings", "clarinet", "leadSaw"],
    chords: ["piano", "epiano", "gtrClean"],
    basses: ["bassFinger", "bassSynth"],
    pads: ["strings"],
    dens: [0.42, 0.55],
    reg: 67,
    trim: 1.0,
    gap: 4,
    len: [130, 180],
    bar(b) {
      const s = b.song,
        kind = b.sec.kind,
        e = b.sec.energy;
      if (ending(b, s.chord, "kickSoft")) return;
      crashOnFirst(b, 0.5);
      if (kind !== "intro" || b.k >= b.len / 2) {
        b.d("kick", 0, 0.85);
        b.d("kick", 8, 0.75);
        if (s.v & 1) b.d("kick", 10, 0.5);
        if (e >= 2) {
          b.d("snare", 4, 0.7);
          b.d("snare", 12, 0.75);
        } else {
          b.d("rim", 4, 0.4);
          b.d("rim", 12, 0.45);
        }
        for (let i = 0; i < 16; i += 2) b.d("hatC", i, i % 4 ? 0.3 : 0.42);
      }
      b.n(s.bass, 0, b.root, 5, 0.95);
      b.n(s.bass, 6, b.root + 7, 2, 0.7);
      b.n(s.bass, 8, b.root, 5, 0.85);
      b.n(s.bass, 14, b.next, 2, 0.7);
      if (kind === "verse" || kind === "intro") for (let i = 0; i < 16; i += 2) b.n(s.chord, i, b.ch[(i / 2) % b.ch.length] + (i >= 8 ? 12 : 0), 2.5, 0.45);
      else {
        b.c(s.chord, 0, 6, 0.6);
        b.c(s.chord, 6, 2, 0.45);
        b.c(s.chord, 8, 7, 0.55);
      }
      if ((kind === "chorus" || kind === "solo") && s.pad) b.c(s.pad, 0, 16, 0.35);
      if (kind !== "intro") b.mel(s.lead, 0.8, kind === "chorus" ? 12 : 5);
      if (b.fill && e >= 2 && kind !== "outro") fillSnare(b, 13, "snareSoft");
    },
  },
};

export const GENRES = Object.keys(G) as GenreId[];
export const genreName = (g: GenreId) => G[g].name;

// ------------------------------------------------------------------ the generator

const TITLE_A = [
  "Tunturi",
  "Lumi",
  "Poro",
  "Revontuli",
  "Kaamos",
  "Hanki",
  "Kelo",
  "Sauna",
  "Rinne",
  "Hissi",
  "Kuura",
  "Pakkas",
  "Napapiiri",
  "Ruska",
  "Avanto",
];
const TITLE_B = ["Boogie", "Tango", "Disco", "Party", "Love", "Express", "Dream", "Groove", "Night", "Fever", "Waltz", "Shuffle", "Anthem", "Holiday", "Blues"];

function genMotif(r: () => number, dens: number, sync: boolean): Motif {
  const s: number[] = [],
    l: number[] = [],
    d: number[] = [];
  let deg = pick(r, [0, 2, 4, 2]);
  for (let st = 0; st < 32; ) {
    const strong = st % 8 === 0;
    const p = strong ? dens + 0.25 : st % 4 === 0 ? dens : st % 2 === 0 ? dens * (sync ? 0.8 : 0.5) : sync ? dens * 0.25 : 0;
    if (r() < p && !(st >= 28 && st % 16 >= 12)) {
      // step size: mostly small intervals; chord tones on strong beats
      if (s.length) deg += pick(r, [-2, -1, -1, 1, 1, 2, 0, 3, -3]);
      if (strong) deg = Math.round(deg / 2) * 2;
      deg = Math.max(-3, Math.min(7, deg));
      s.push(st);
      d.push(deg);
      l.push(0);
    }
    st += sync ? 1 : 2;
  }
  if (!s.length) {
    s.push(0);
    d.push(0);
    l.push(0);
  }
  for (let i = 0; i < s.length; i++) l[i] = Math.min(8, (i + 1 < s.length ? s[i + 1] : 32) - s[i]);
  return { s: Int8Array.from(s), l: Int8Array.from(l), d: Int8Array.from(d) };
}

function arrange(g: Genre, r: () => number, bars: number, live: boolean): Section[] {
  const P = g.phrase;
  const big = P >= 8 && bars > 60;
  const out: Section[] = [];
  let at = 0;
  const add = (kind: SectionKind, n: number, energy: number) => {
    out.push({ kind, bars: n, at, energy, shift: 0 });
    at += n;
  };
  if (live) add("count", 1, 0);
  add("intro", r() < 0.5 ? P / 2 : P, 1);
  const order: [SectionKind, number, number][] = [
    ["verse", big ? 2 : 1, 2],
    ["chorus", 1, 3],
    ["verse", big ? 2 : 1, 2],
    ["chorus", big && r() < 0.5 ? 2 : 1, 3],
    [r() < 0.5 ? "break" : "solo", 1, 2],
    ["chorus", 1, 3],
    ["chorus", 1, 3],
    ["verse", 1, 2],
    ["chorus", 1, 3],
  ];
  const outroN = Math.max(2, P / 2);
  for (const [kind, phrases, en] of order) {
    const n = phrases * P;
    if (at + n + outroN > bars) break;
    add(kind, n, kind === "break" ? 1 : en);
  }
  add("outro", outroN, 1);
  return out;
}

export interface SongOpts {
  live?: boolean;
  /** exact target length in seconds (live gigs fit the band's schedule) */
  target?: number;
}

/** Make a song: deterministic for (genre, seed, opts). */
export function makeSong(genre: GenreId, seed: number, opts: SongOpts = {}): Song {
  const g = G[genre];
  const r = rng(Math.imul(seed, 7919) ^ hashStr(genre));
  const bpm = Math.round(g.bpm[0] + r() * (g.bpm[1] - g.bpm[0]));
  const minor = r() < g.minor;
  const key = Math.floor(r() * 12);
  const barLen = (60 / bpm) * 4;
  const len = g.len ?? [130, 200];
  const target = opts.target ?? len[0] + r() * (len[1] - len[0]);
  const bars = Math.max(8, Math.floor(target / barLen));
  const live = !!opts.live;
  const sections = arrange(g, r, bars, live);
  const total = sections.reduce((a, s) => a + s.bars, 0);
  // karaoke: the classic lift into the last chorus
  if (genre === "karaoke" && r() < 0.6) {
    const last = [...sections].reverse().find((s) => s.kind === "chorus");
    if (last) for (let i = sections.indexOf(last); i < sections.length; i++) sections[i].shift = r() < 0.5 ? 1 : 2;
  }
  const progs = minor && g.progsMinor ? g.progsMinor : g.progs;
  const vp = pick(r, progs),
    cp = r() < 0.6 ? pick(r, progs) : vp;
  const harm = g.harm ?? 1;
  const chords = new Int8Array(total);
  for (const sec of sections) {
    const p = sec.kind === "chorus" || sec.kind === "solo" || sec.kind === "outro" ? cp : vp;
    for (let k = 0; k < sec.bars; k++) chords[sec.at + k] = p[Math.floor(k / harm) % p.length];
  }
  const chordInst = pick(r, g.chords);
  const lead = pick(r, g.leads.filter((x) => x !== chordInst).length ? g.leads.filter((x) => x !== chordInst) : g.leads);
  const sync =
    genre !== "polka" &&
    genre !== "humppa" &&
    genre !== "tango" &&
    genre !== "jazz" &&
    genre !== "jenkka" &&
    genre !== "ambient" &&
    genre !== "joulu" &&
    genre !== "iskelma"; // (congamusic) jenkka: straight 8ths; (radio) sung genres too
  const song: Song = {
    id: `${genre}:${seed}`,
    genre,
    seed,
    title: `${pick(r, TITLE_A)} ${pick(r, TITLE_B)}`,
    bpm,
    key,
    minor,
    barLen,
    bars: total,
    dur: total * barLen + 1.5,
    sections,
    chords,
    lead,
    chord: chordInst,
    bass: pick(r, g.basses),
    pad: g.pads ? pick(r, g.pads) : "pad",
    v: Math.floor(r() * 4),
    live,
    motifs: { verse: genMotif(r, g.dens[0], sync), chorus: genMotif(r, g.dens[1], sync) },
  };
  return song;
}

export const genreTrim = (g: GenreId) => G[g].trim;
export const genreGap = (g: GenreId) => G[g].gap;

// ------------------------------------------------------------------ the player

type NoteSrc = AudioBufferSourceNode & { g?: GainNode };
const LANES = [0.15, 0.3, 0.5, 0.7, 0.85, 1];
type Role = "drums" | "bass" | "chords" | "lead" | "pad";
const ROLE_PAN: Record<Role, number> = { drums: 0, bass: 0, chords: -0.22, lead: 0.18, pad: 0.05 };
const ROLE_GAIN: Record<Role, number> = { drums: 0.9, bass: 0.85, chords: 0.55, lead: 0.5, pad: 0.45 };
const roleOf = (inst: InstId, s: Song): Role =>
  inst === s.bass || inst === "tuba" || inst.startsWith("bass") ? "bass" : inst === s.lead ? "lead" : inst === s.pad && inst !== s.chord ? "pad" : "chords";

/** Live music nodes across all players (debug / leak check). */
export const musicStats = { sources: 0, peak: 0 };

/**
 * Plays one song at a time into `out`. Call tick() every frame; it schedules whole bars a little ahead.
 * Use start(song, t0) with t0 = context time of the song's bar 0 (may lie in the past: joins mid-song).
 */
export class SongPlayer {
  /** output (after the per-genre trim and a gentle glue compressor) */
  readonly out: GainNode;
  private inp: GainNode;
  song: Song | null = null;
  private t0 = 0;
  private nextBar = 0;
  /** notes before this context time are dropped (joining mid-song / after a stop) */
  private gate = 0;
  private roles = new Map<Role, { bus: GainNode; lanes: GainNode[] }>();
  private live = new Set<NoteSrc>();
  private kicks = new Float64Array(8);
  private kickI = 0;
  private bar: Bar;
  private chTones = [0, 0, 0, 0];
  private curSec: Section | null = null;
  private trim = 1;
  /** max simultaneous sources for this player (phones) */
  maxSources = 56;
  /**
   * (radio) melody notes (b.mel) are offered here first: return true to take the note (src/radio sings it) instead
   * of the sample instrument. t / dur in context seconds.
   */
  melHook: ((t: number, midi: number, dur: number, vel: number, kind: SectionKind) => boolean) | null = null;
  private inMel = false;
  /** called when the last bar of a song has been scheduled (t = its end time) */
  onEnd: ((song: Song, t: number) => void) | null = null;
  private ended = true;

  constructor(
    readonly ctx: BaseAudioContext,
    readonly bank: Bank,
  ) {
    this.out = ctx.createGain();
    this.inp = ctx.createGain();
    // glue: evens out arrangement / instrument differences between songs (one compressor per player)
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22;
    comp.knee.value = 10;
    comp.ratio.value = 3;
    comp.attack.value = 0.012;
    comp.release.value = 0.25;
    this.inp.connect(comp).connect(this.out);
    this.out.gain.value = 1.4; // make-up
    const self = this;
    const b: Bar = {
      get song() {
        if (!self.song) throw new Error("song bar used without a song");
        return self.song;
      },
      get sec() {
        if (!self.curSec) throw new Error("song bar used without a section");
        return self.curSec;
      },
      k: 0,
      len: 0,
      abs: 0,
      r: Math.random,
      fill: false,
      first: false,
      deg: 0,
      root: 36,
      next: 36,
      ch: this.chTones,
      d(id, step, vel = 1) {
        self.drum(id, step, vel);
      },
      n(inst, step, midi, len, vel = 1) {
        self.note(inst, step, midi, len, vel);
      },
      c(inst, step, len, vel = 1, oct = 0) {
        for (let i = 0; i < b.ch.length; i++) self.note(inst, step, b.ch[i] + oct * 12, len, vel * (i ? 0.8 : 1));
      },
      mel(inst, vel = 0.8, oct = 0) {
        self.inMel = !!self.melHook && (inst ?? b.song.lead) === b.song.lead;
        self.melody(inst ?? b.song.lead, vel, oct);
        self.inMel = false;
      }, // (radio) inMel
      sc(deg, base) {
        return self.scale(b.deg + deg, base);
      },
    };
    this.bar = b;
  }

  private role(r: Role): { bus: GainNode; lanes: GainNode[] } {
    let x = this.roles.get(r);
    if (x) return x;
    const c = this.ctx;
    const bus = c.createGain();
    bus.gain.value = ROLE_GAIN[r];
    if (c.createStereoPanner && ROLE_PAN[r]) {
      const p = c.createStereoPanner();
      p.pan.value = ROLE_PAN[r];
      bus.connect(p).connect(this.inp);
    } else bus.connect(this.inp);
    const lanes = LANES.map((v) => {
      const g = c.createGain();
      g.gain.value = v;
      g.connect(bus);
      return g;
    });
    x = { bus, lanes };
    this.roles.set(r, x);
    return x;
  }

  /** Start a song whose bar 0 is at context time t0 (past = join mid-song). */
  start(song: Song, t0: number, fade = 0.25): void {
    const now = this.ctx.currentTime;
    this.stopNotes(now + fade);
    this.song = song;
    this.trim = genreTrim(song.genre);
    this.t0 = t0;
    this.inp.gain.setTargetAtTime(this.trim, Math.max(now + fade, t0 - 0.05, now), 0.03);
    this.gate = Math.max(t0, now + 0.02);
    this.nextBar = Math.max(0, Math.floor((this.gate - t0) / song.barLen));
    this.ended = false;
    this.curSec = null;
  }

  /**
   * (congamusic) Queue the next song (or the same one again, looping) right after the current one without cutting
   * its last notes: bar 0 at context time t0 (normally the old t0 + bars * barLen).
   */
  chain(song: Song, t0: number): void {
    this.song = song;
    this.trim = genreTrim(song.genre);
    this.inp.gain.setTargetAtTime(this.trim, Math.max(t0 - 0.05, this.ctx.currentTime), 0.03);
    this.t0 = t0;
    this.gate = Math.max(t0 - 0.001, this.ctx.currentTime);
    this.nextBar = Math.max(0, Math.floor((this.gate - t0) / song.barLen));
    this.ended = false;
    this.curSec = null;
  }

  /** (congamusic) context time of bar 0 of the current song */
  get start0(): number {
    return this.t0;
  }

  /** Stop scheduling and fade out what is playing. */
  stop(fade = 0.25): void {
    this.stopNotes(this.ctx.currentTime + fade);
    this.song = null;
    this.ended = true;
  }

  private stopNotes(at: number): void {
    for (const s of this.live) {
      try {
        if (s.g) {
          s.g.gain.cancelScheduledValues(this.ctx.currentTime);
          s.g.gain.setTargetAtTime(0, this.ctx.currentTime, Math.max(0.01, (at - this.ctx.currentTime) / 3));
        }
        s.stop(at);
      } catch {
        /* not started / already stopped */
      }
    }
  }

  get playing(): boolean {
    return !!this.song && !this.ended;
  }

  /** Song position in seconds (or -1). */
  pos(now = this.ctx.currentTime): number {
    return this.song ? now - this.t0 : -1;
  }

  /** 0..1 pulse on kicks (disco lights). */
  beat(now = this.ctx.currentTime): number {
    let best = 0;
    for (const k of this.kicks) {
      const dt = now - k;
      if (dt >= 0 && dt < 0.25) best = Math.max(best, 1 - dt * 5);
    }
    return best;
  }

  /** Bars since the song started (fractional). */
  barPos(now = this.ctx.currentTime): number {
    return this.song ? Math.max(0, (now - this.t0) / this.song.barLen) : 0;
  }

  tick(now: number, ahead = 0.35): void {
    const s = this.song;
    if (!s || this.ended) return;
    while (this.nextBar < s.bars && this.t0 + this.nextBar * s.barLen < now + ahead) {
      this.schedBar(this.nextBar);
      this.nextBar++;
    }
    if (this.nextBar >= s.bars) {
      this.ended = true;
      this.onEnd?.(s, this.t0 + s.bars * s.barLen);
    }
  }

  // ---- scheduling internals

  private barT = 0;
  private stepLen = 0;
  private shift = 0;

  private schedBar(i: number): void {
    const s = this.song!;
    let sec = this.curSec;
    if (!sec || i < sec.at || i >= sec.at + sec.bars) {
      sec = s.sections[0];
      for (const x of s.sections) if (i >= x.at && i < x.at + x.bars) sec = x;
      this.curSec = sec;
    }
    const b = this.bar;
    b.k = i - sec.at;
    b.len = sec.bars;
    b.abs = i;
    b.fill = b.k === sec.bars - 1;
    b.first = b.k === 0;
    b.r = rng(s.seed * 1031 + i * 97 + 7);
    this.shift = sec.shift;
    b.deg = s.chords[i];
    const nd = s.chords[Math.min(s.bars - 1, i + 1)];
    b.root = this.bassNote(b.deg);
    b.next = this.bassNote(nd);
    this.voice(b.deg);
    this.barT = this.t0 + i * s.barLen;
    this.stepLen = s.barLen / 16;
    if (sec.kind === "count") {
      for (let q = 0; q < 4; q++) this.drum("sticks", q * 4, 0.8);
      return;
    }
    G[s.genre].bar(b);
  }

  private keyRoot(): number {
    return this.song!.key + this.shift;
  }

  /** scale degree (from the tonic) -> MIDI in the register around `base` */
  private scale(deg: number, base: number): number {
    const s = this.song!;
    const sc = s.minor ? MIN : MAJ;
    const o = Math.floor(deg / 7);
    const d = deg - o * 7;
    let tonic = this.keyRoot();
    while (tonic < base - 6) tonic += 12;
    while (tonic >= base + 6) tonic -= 12;
    let m = tonic + sc[d] + o * 12;
    // minor keys: raise the leading tone over the V chord
    if (s.minor && d === 6 && this.bar.deg === 4) m += 1;
    while (m > base + 15) m -= 12;
    while (m < base - 9) m += 12;
    return m;
  }

  private bassNote(deg: number): number {
    const s = this.song!;
    const sc = s.minor ? MIN : MAJ;
    let m = this.keyRoot() + sc[((deg % 7) + 7) % 7];
    while (m < 33) m += 12;
    while (m > 44) m -= 12;
    return m;
  }

  /** close voicing of the bar's chord around 60 (7ths for jazzy genres, major V in minor keys, dominant 7ths in a boogie) */
  private voice(deg: number): void {
    const s = this.song!;
    const g = G[s.genre];
    const sc = s.minor ? MIN : MAJ;
    const n = g.sevenths ? 4 : 3;
    const t = this.chTones;
    t.length = 0;
    const fold = (m: number) => {
      while (m < 55) m += 12;
      while (m >= 67) m -= 12;
      return m;
    };
    for (let i = 0; i < n; i++) {
      const dd = deg + i * 2;
      let m = this.keyRoot() + sc[dd % 7] + Math.floor(dd / 7) * 12;
      if (s.minor && deg === 4 && i === 1) m += 1; // harmonic-minor V
      t.push(fold(m));
    }
    if (s.genre === "boogie") t.push(fold(this.keyRoot() + sc[deg % 7] + 10));
    t.sort((a, b) => a - b);
  }

  private melody(inst: InstId, vel: number, oct: number): void {
    const s = this.song!;
    const b = this.bar;
    const kind = b.sec.kind;
    const m = kind === "chorus" || kind === "solo" || kind === "outro" ? s.motifs.chorus : s.motifs.verse;
    const P = G[s.genre].phrase;
    const q = b.k % P;
    const base = G[s.genre].reg + oct;
    if (q === P - 1) {
      // cadence: one long chord tone
      this.note(inst, 0, this.scale(b.deg + (b.r() < 0.6 ? 0 : 2), base), 12, vel);
      return;
    }
    const half = (b.k % 2) * 16;
    const seq = q >= P / 2 && q < P / 2 + 2 ? 1 : 0; // sequence the motif up a step in the middle of the phrase
    for (let i = 0; i < m.s.length; i++) {
      const st = m.s[i] - half;
      if (st < 0 || st >= 16) continue;
      this.note(inst, st, this.scale(b.deg + m.d[i] + seq, base), Math.max(1, m.l[i] - 0.3), vel * (st % 4 === 0 ? 1 : 0.85));
    }
  }

  private timeOf(step: number): number {
    const s = this.song!;
    const g = G[s.genre];
    let t = this.barT + step * this.stepLen;
    if (g.swing8 && step % 4 === 2) t += g.swing8 * this.stepLen * 2;
    if (g.swing16 && step % 2 === 1) t += g.swing16 * this.stepLen * 0.5;
    if (s.live) t += (this.bar.r() - 0.5) * 0.014;
    return t;
  }

  private drum(id: DrumId, step: number, vel: number): void {
    const t = this.timeOf(step);
    if (t < this.gate) return;
    if (id === "kick" || id === "kickBig" || id === "kickSoft") {
      this.kicks[this.kickI] = t;
      this.kickI = (this.kickI + 1) & 7;
    }
    if (this.song!.live) vel *= 0.85 + 0.3 * this.bar.r();
    // nearest velocity lane
    let li = 0;
    for (let i = 1; i < LANES.length; i++) if (Math.abs(LANES[i] - vel) < Math.abs(LANES[li] - vel)) li = i;
    const src = this.src(id, 1);
    if (!src) return;
    src.connect(this.role("drums").lanes[li]);
    src.start(t);
  }

  private note(inst: InstId, step: number, midi: number, len: number, vel: number): void {
    const t = this.timeOf(step);
    if (t < this.gate) return;
    if (this.inMel && this.melHook && this.melHook(t, midi, len * this.stepLen, vel, this.bar.sec.kind)) return; // (radio)
    const smp = this.bank.get(inst);
    const s = this.song!;
    const rate = Math.pow(2, (midi - smp.base) / 12);
    const src = this.src(inst, rate);
    if (!src) return;
    const g = this.ctx.createGain();
    const v = vel * (s.live ? 0.9 + 0.2 * this.bar.r() : 1);
    g.gain.setValueAtTime(v, t);
    const end = t + len * this.stepLen;
    g.gain.setTargetAtTime(0, end, smp.rel);
    src.g = g;
    src.connect(g).connect(this.role(roleOf(inst, s)).bus);
    src.start(t);
    // stop when silent (or at the end of a one-shot sample)
    const natural = t + (smp.buf.duration - 0.001) / rate;
    src.stop(smp.loop ? end + smp.rel * 6 : Math.min(natural, end + smp.rel * 6));
  }

  private src(id: SampleId, rate: number): NoteSrc | null {
    if (this.live.size >= this.maxSources) return null;
    const smp = this.bank.get(id);
    const src = this.ctx.createBufferSource() as NoteSrc;
    src.buffer = smp.buf;
    if (rate !== 1) src.playbackRate.value = rate;
    if (smp.loop) {
      src.loop = true;
      src.loopStart = smp.loop[0];
      src.loopEnd = smp.loop[1];
    }
    src.onended = this.ended_;
    this.live.add(src);
    musicStats.sources++;
    if (musicStats.sources > musicStats.peak) musicStats.peak = musicStats.sources;
    return src;
  }

  private ended_ = (ev: Event) => {
    const s = ev.target as NoteSrc;
    if (this.live.delete(s)) musicStats.sources--;
    s.disconnect();
    if (s.g) {
      s.g.disconnect();
      s.g = undefined;
    }
  };
}
