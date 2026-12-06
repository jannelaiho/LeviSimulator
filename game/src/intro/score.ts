// (intro3) The intro's own score: a 145 bpm humppa-techno on the game's instrument bank (src/audio/bank.ts).
// Four-on-the-floor kick, a tuba oom-pah on 1 and 3 with a synth bass on every off-beat, accordion chord stabs
// on the off-beats ("pah"), claps on 2 and 4, sixteenth hats, and a folk-dance hook in A minor over
// Am - F - C - G. The form follows the cut: the jet roar and a filtered build, the drop on the yard sale,
// a dead stop at the blackout, a rebuild from the pistol shot, the second drop on the chase, one breath for
// the morning and a final hit on the title. Every note is a plain (time, sample, pitch) event, so the music
// is the same every run and lands on the cuts (all shots start on the beat grid from T = 0).
import type { SampleId } from "../audio/bank";

export const BPM = 145;
export const BEAT = 60 / BPM;

export interface Note {
  t: number;
  id: SampleId;
  /** MIDI pitch (drums: -1 = as sampled) */
  midi: number;
  vel: number;
  /** held seconds (pitched instruments) */
  len: number;
}

/** score filter: from t, glide towards cutoff f (Hz) with time constant tc (s) */
export interface Sweep {
  t: number;
  f: number;
  tc: number;
}

/** section starts, in beats from T = 0 */
export interface Form {
  build: number;
  drop: number;
  stop: number;
  rebuild: number;
  drop2: number;
  breath: number;
  title: number;
  hit: number;
  end: number;
}

const PROG = [
  { root: 45, tuba: 33, fifth: 40, chord: [57, 60, 64] }, // Am
  { root: 41, tuba: 29, fifth: 36, chord: [57, 60, 65] }, // F (A C F)
  { root: 48, tuba: 36, fifth: 43, chord: [55, 60, 64] }, // C (G C E)
  { root: 43, tuba: 31, fifth: 38, chord: [55, 59, 62] }, // G
];
/** the hook, in eighths over four bars (-1 rest) */
const HOOK = [
  [76, -1, 76, 74, 72, 74, 76, -1],
  [77, -1, 77, 76, 74, 72, 69, -1],
  [79, -1, 79, 77, 76, 74, 72, -1],
  [74, 71, 74, 79, 77, 76, 74, 71],
];

export function buildScore(f: Form): { notes: Note[]; sweeps: Sweep[] } {
  const N: Note[] = [];
  const at = (b: number) => b * BEAT;
  const drum = (b: number, id: SampleId, vel: number) => N.push({ t: at(b), id, midi: -1, vel, len: 0.5 });
  const note = (b: number, id: SampleId, midi: number, vel: number, beats: number) => N.push({ t: at(b), id, midi, vel, len: beats * BEAT });

  // ---- intro: under the jet. A low drone and a pad, the kick comes in at touchdown-ish, hats after
  note(0, "bassSub", 33, 0.5, f.build);
  for (const m of PROG[0].chord) note(0, "pad", m, 0.22, f.build);
  for (let b = 4; b < f.build; b++) drum(b, "kickSoft", 0.55);
  for (let b = 6; b < f.build; b += 0.5) drum(b, "hatC", b % 1 ? 0.32 : 0.2);

  // ---- build: kick, a snare roll speeding up (eighths, then sixteenths), the hook teased on a pluck
  for (let b = f.build; b < f.drop; b++) drum(b, "kick", 0.75);
  for (let b = f.build; b < f.drop; b += f.drop - b > 2 ? 0.5 : 0.25) drum(b, "snare", 0.25 + 0.6 * ((b - f.build) / (f.drop - f.build)));
  for (let b = f.build; b < f.drop; b += 0.5) {
    const k = Math.floor((b - f.build) * 2);
    note(b, "pluck", [57, 64, 69, 72][k % 4] + (b - f.build > (f.drop - f.build) / 2 ? 12 : 0), 0.3, 0.4);
  }
  note(f.build, "bassSub", 33, 0.45, f.drop - f.build);

  // ---- the grooves
  const groove = (b0: number, b1: number, second: boolean) => {
    for (let b = b0; b < b1; b++) {
      const r = b - b0,
        bar = Math.floor(r / 4),
        q = r % 4;
      const ch = PROG[bar % 4];
      drum(b, q === 0 && bar % 4 === 0 ? "kickBig" : "kick", q === 0 ? 1 : 0.9);
      if (q === 1 || q === 3) drum(b, "clap", 0.7);
      if (q === 0 && bar % 4 === 0) drum(b, "crash", 0.55);
      for (let s = 0; s < 4; s++) drum(b + s / 4, "hatC", s === 2 ? 0.42 : s % 2 ? 0.24 : 0.3);
      drum(b + 0.5, "hatO", 0.3);
      // oom-pah: tuba on 1 and 3 (root, fifth), synth bass on every off-beat
      if (q === 0) note(b, "tuba", ch.tuba, 0.95, 0.9);
      if (q === 2) note(b, "tuba", ch.fifth, 0.85, 0.9);
      note(b + 0.5, "bassSynth", ch.root, 0.7, 0.4);
      // accordion "pah" on the off-beats
      for (const m of ch.chord) note(b + 0.5, "accordion", m, 0.3, 0.32);
      // the hook (from the second bar of a groove), doubled
      if (bar >= 1 || second) {
        const line = HOOK[bar % 4];
        for (let e = 0; e < 2; e++) {
          const m = line[q * 2 + e];
          if (m < 0) continue;
          const nb = b + e / 2;
          note(nb, "accordion", m, 0.55, 0.45);
          note(nb, second ? "leadSaw" : "supersaw", m - 12, second ? 0.3 : 0.26, 0.42);
          if (second && e === 0 && q % 2 === 0) note(nb, "brass", m - 12, 0.32, 0.4);
        }
      }
      // a snare fill into every fourth bar
      if (bar % 4 === 3 && q === 3) for (let s = 0; s < 4; s++) drum(b + s / 4, "snare", 0.45 + s * 0.12);
    }
  };
  drum(f.drop, "crash", 0.8);
  groove(f.drop, f.stop, false);

  // ---- dead stop (the blackout), then the rebuild from the pistol shot: kick and bass in a closed filter
  for (let b = f.rebuild; b < f.drop2; b++) {
    drum(b, "kick", 0.85);
    note(b + 0.5, "bassSynth", 45, 0.6, 0.4);
    drum(b + 0.5, "hatO", 0.25);
  }
  for (let b = f.drop2 - 2; b < f.drop2; b += 0.25) drum(b, "snare", 0.35 + 0.5 * ((b - f.drop2 + 2) / 2));
  drum(f.drop2, "crash", 0.85);
  groove(f.drop2, f.breath, true);

  // ---- the breath: the pad alone, a slow tuba; then a roll and the title hit
  for (const m of PROG[1].chord) note(f.breath, "pad", m, 0.24, f.title - f.breath);
  note(f.breath, "tuba", 29, 0.5, 1.5);
  note(f.breath + 2, "tuba", 36, 0.45, 1.5);
  for (let b = f.title; b < f.hit; b += 0.25) drum(b, "snare", 0.3 + 0.55 * ((b - f.title) / Math.max(0.25, f.hit - f.title)));
  for (let b = f.title; b < f.hit; b++) drum(b, "tomLo", 0.6);
  const hold = Math.max(2, f.end - f.hit);
  drum(f.hit, "kickBig", 1);
  drum(f.hit, "crash", 0.9);
  note(f.hit, "tuba", 33, 1, 2);
  note(f.hit, "bassSub", 33, 0.6, hold);
  for (const m of PROG[0].chord) {
    note(f.hit, "accordion", m + 12, 0.45, 2.5);
    note(f.hit, "strings", m, 0.4, hold);
    note(f.hit, "supersaw", m, 0.22, 3);
  }
  // a last oom-pah under the title card
  for (let b = f.hit + 1; b < f.end - 2; b++) {
    if (b % 2 === 1) note(b + 0.5, "accordion", 69, 0.18, 0.25);
  }

  const sweeps: Sweep[] = [
    { t: 0, f: 700, tc: 0.01 },
    { t: at(f.build), f: 15000, tc: (at(f.drop) - at(f.build)) / 2.2 },
    { t: at(f.drop) - 0.02, f: 18000, tc: 0.01 },
    { t: at(f.rebuild), f: 600, tc: 0.01 },
    { t: at(f.rebuild) + 0.05, f: 14000, tc: (at(f.drop2) - at(f.rebuild)) / 2.2 },
    { t: at(f.drop2) - 0.02, f: 18000, tc: 0.01 },
    { t: at(f.breath), f: 1400, tc: 0.15 },
    { t: at(f.title), f: 18000, tc: 0.2 },
  ];
  N.sort((a, b) => a.t - b.t);
  return { notes: N, sweeps };
}
