/**
 * Original procedural music loops (drum machine + bass + chords), pre-rendered once into seamless looping
 * AudioBuffers with an OfflineAudioContext. One looping buffer source per audible venue = cheap at runtime.
 * Also renders the crowd-babble bed and builds the fire-crackle buffer.
 */
import { noiseBuffer } from "./engine";

export type MusicStyle = "apres" | "techno" | "jazz" | "lounge";

const mtof = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** Tiny seeded RNG so every render of a style is the same loop. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Kit {
  readonly out: GainNode;
  private noise: AudioBuffer;
  constructor(readonly c: BaseAudioContext) {
    this.out = c.createGain();
    this.out.connect(c.destination);
    this.noise = noiseBuffer(c, 2, "white");
  }
  private g(t: number, peak: number, a: number, d: number, to: AudioNode = this.out): GainNode {
    const g = this.c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    g.connect(to);
    return g;
  }
  private o(type: OscillatorType, f: number, t: number, dur: number, to: AudioNode): OscillatorNode {
    const o = this.c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.connect(to);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }
  private n(t: number, dur: number, type: BiquadFilterType, f: number, q: number, to: AudioNode): void {
    const b = this.c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(to);
    const s = this.c.createBufferSource();
    s.buffer = this.noise;
    s.connect(b);
    s.start(t, Math.random() * 1.5, dur + 0.05);
  }
  kick(t: number, v = 1): void {
    const o = this.o("sine", 150, t, 0.4, this.g(t, 0.9 * v, 0.002, 0.38));
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  }
  clap(t: number, v = 1): void {
    this.n(t, 0.2, "bandpass", 1600, 1.2, this.g(t, 0.45 * v, 0.002, 0.16));
    this.n(t + 0.012, 0.1, "bandpass", 1900, 1.2, this.g(t + 0.012, 0.3 * v, 0.002, 0.08));
  }
  snare(t: number, v = 1): void {
    this.n(t, 0.2, "bandpass", 2400, 0.8, this.g(t, 0.4 * v, 0.002, 0.18));
    this.o("triangle", 190, t, 0.12, this.g(t, 0.3 * v, 0.002, 0.1));
  }
  hat(t: number, v = 1, open = false): void {
    this.n(t, open ? 0.25 : 0.06, "highpass", 7500, 0.7, this.g(t, 0.22 * v, 0.001, open ? 0.2 : 0.045));
  }
  shaker(t: number, v = 1): void {
    this.n(t, 0.1, "bandpass", 6000, 1.5, this.g(t, 0.1 * v, 0.02, 0.06));
  }
  brush(t: number, v = 1): void {
    this.n(t, 0.35, "bandpass", 3200, 0.6, this.g(t, 0.12 * v, 0.06, 0.25));
  }
  ride(t: number, v = 1): void {
    this.n(t, 0.4, "highpass", 6000, 0.7, this.g(t, 0.08 * v, 0.001, 0.35));
    this.o("sine", 5100, t, 0.5, this.g(t, 0.012 * v, 0.001, 0.45));
  }
  bass(t: number, note: number, dur: number, v = 1, type: OscillatorType = "sawtooth", cutoff = 500, env = 0): void {
    const lp = this.c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(cutoff + env, t);
    if (env) lp.frequency.exponentialRampToValueAtTime(cutoff, t + Math.min(dur, 0.18));
    lp.Q.value = env ? 9 : 1;
    lp.connect(this.g(t, 0.42 * v, 0.004, dur));
    this.o(type, mtof(note), t, dur, lp);
  }
  /** chord: accordion (detuned squares), pad (slow saw), rhodes (sine + bell), stab (short saw) */
  chord(t: number, notes: number[], dur: number, kind: "accordion" | "pad" | "rhodes" | "stab", v = 1): void {
    const lp = this.c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = kind === "accordion" ? 2600 : kind === "pad" ? 1400 : kind === "stab" ? 1800 : 3000;
    const a = kind === "pad" ? Math.min(0.6, dur * 0.4) : 0.006;
    lp.connect(this.g(t, (kind === "pad" ? 0.06 : 0.07) * v, a, dur));
    for (const n of notes) {
      const f = mtof(n);
      if (kind === "accordion") {
        this.o("square", f * 1.0035, t, dur + a, lp);
        this.o("square", f * 0.9965, t, dur + a, lp);
      } else if (kind === "pad") {
        this.o("sawtooth", f * 1.003, t, dur + a, lp);
        this.o("triangle", f * 0.997, t, dur + a, lp);
      } else if (kind === "rhodes") {
        this.o("sine", f, t, dur, lp);
        this.o("sine", f * 4.01, t, 0.25, this.g(t, 0.02 * v, 0.002, 0.2));
      } else this.o("sawtooth", f, t, dur, lp);
    }
  }
  lead(t: number, note: number, dur: number, kind: "accordion" | "bell" | "vibes", v = 1): void {
    const f = mtof(note);
    if (kind === "accordion") {
      const lp = this.c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 3000;
      lp.connect(this.g(t, 0.08 * v, 0.01, dur));
      this.o("square", f * 1.004, t, dur, lp);
      this.o("sawtooth", f * 0.996, t, dur, lp);
    } else {
      this.o("sine", f, t, dur, this.g(t, 0.12 * v, 0.003, dur));
      this.o("sine", f * (kind === "bell" ? 2.76 : 4), t, dur * 0.4, this.g(t, 0.03 * v, 0.002, dur * 0.3));
    }
  }
}

interface StyleDef {
  bpm: number;
  bars: number;
  gain: number;
  play(k: Kit, bar: number, t0: number, step: number, r: () => number): void;
}

// chord tables (MIDI)
const G = [55, 59, 62], D = [50, 54, 57], Em = [52, 55, 59], C = [48, 52, 55];
const APRES_PROG = [G, D, Em, C];
const APRES_ROOT = [43, 38, 40, 36];

const Am = [57, 60, 64], F = [53, 57, 60];

const Gm7 = [55, 58, 62, 65], C7 = [48, 52, 55, 58], Fmaj7 = [53, 57, 60, 64], Dm7 = [50, 53, 57, 60];
const JAZZ_PROG = [Gm7, C7, Fmaj7, Dm7];
const JAZZ_ROOT = [43, 36, 41, 38];

const Cmaj7 = [60, 64, 67, 71], Am7 = [57, 60, 64, 67], Fmaj7b = [53, 57, 60, 64], G6 = [55, 59, 62, 64];
const LOUNGE_PROG = [Cmaj7, Am7, Fmaj7b, G6];

const STYLES: Record<MusicStyle, StyleDef> = {
  // après-ski schlager-pop: four on the floor, disco octave bass, accordion off-beats, a sing-along tune
  apres: {
    bpm: 128,
    bars: 8,
    gain: 0.9,
    play(k, bar, t0, st, r) {
      const ch = APRES_PROG[bar % 4];
      const root = APRES_ROOT[bar % 4];
      const melody = bar >= 4;
      for (let i = 0; i < 16; i++) {
        const t = t0 + i * st;
        if (i % 4 === 0) k.kick(t);
        if (i === 4 || i === 12) k.clap(t, 0.8);
        if (i % 4 === 2) {
          k.hat(t, 0.7, true);
          k.chord(t, ch.map((n) => n + 12), st * 1.5, "accordion", 0.9);
          k.bass(t, root + 12, st * 1.6, 0.8, "sawtooth", 700);
        }
        if (i % 4 === 0) k.bass(t, root, st * 1.6, 1, "sawtooth", 500);
        if (melody && [0, 3, 6, 8, 10, 12].includes(i) && r() > 0.15) {
          const n = ch[Math.floor(r() * 3)] + 24;
          k.lead(t, n, st * (i === 12 ? 3.5 : 1.8), "accordion");
        }
      }
    },
  },
  // club: driving minimal techno, acid-ish rolling bass, dub stabs
  techno: {
    bpm: 126,
    bars: 8,
    gain: 1,
    play(k, bar, t0, st, r) {
      const ch = bar % 4 < 2 ? Am : F;
      const root = bar % 4 < 2 ? 33 : 29;
      for (let i = 0; i < 16; i++) {
        const t = t0 + i * st;
        if (i % 4 === 0) k.kick(t, 1.1);
        if (i === 4 || i === 12) k.clap(t, 0.6);
        k.hat(t, i % 4 === 2 ? 0.8 : 0.25, false);
        if (i % 4 !== 0) {
          const n = root + (r() < 0.2 ? 12 : r() < 0.15 ? 3 : 0);
          k.bass(t, n, st * 0.9, 0.75, "sawtooth", 260 + 140 * Math.sin((bar * 16 + i) / 9), 900);
        }
        if (i === 6 && bar % 2 === 0) k.chord(t, ch, st * 3, "stab", 0.9);
        if (i === 10 && bar % 2 === 0) k.chord(t, ch, st * 2, "stab", 0.45);
      }
    },
  },
  // café: swung jazz trio, walking bass, rhodes comping, brushes and ride
  jazz: {
    bpm: 96,
    bars: 8,
    gain: 0.9,
    play(k, bar, t0, st, r) {
      const beat = st * 4;
      const sw = beat * (2 / 3); // swung "and"
      const ch = JAZZ_PROG[bar % 4];
      const root = JAZZ_ROOT[bar % 4];
      const next = JAZZ_ROOT[(bar + 1) % 4];
      const walk = [root, root + (r() < 0.5 ? 4 : 3), root + 7, next + (r() < 0.5 ? 1 : -1)];
      for (let b = 0; b < 4; b++) {
        const t = t0 + b * beat;
        k.bass(t, walk[b], beat * 0.9, 0.9, "triangle", 900);
        k.ride(t, b % 2 ? 1 : 0.7);
        if (b % 2 === 1) {
          k.ride(t + sw, 0.6);
          k.brush(t, 1);
        }
      }
      k.chord(t0, ch, beat * 1.2, "rhodes", 1);
      k.chord(t0 + beat + sw, ch, beat * 0.8, "rhodes", 0.8);
      if (bar % 2 === 1 && r() < 0.8) for (let i = 0; i < 3; i++) k.lead(t0 + beat * 2 + i * sw * 0.75, ch[Math.floor(r() * 4)] + 12, beat * 0.5, "vibes", 0.8);
    },
  },
  // restaurants / hotels / shops: soft pads, bells, a gentle shaker
  lounge: {
    bpm: 76,
    bars: 4,
    gain: 0.8,
    play(k, bar, t0, st, r) {
      const ch = LOUNGE_PROG[bar % 4];
      const beat = st * 4;
      k.chord(t0, ch, beat * 4, "pad", 1);
      k.bass(t0, ch[0] - 24, beat * 1.8, 0.8, "sine", 400);
      k.bass(t0 + beat * 2, ch[0] - 24 + 7, beat * 1.8, 0.6, "sine", 400);
      for (let i = 0; i < 8; i++) k.shaker(t0 + i * st * 2, i % 2 ? 0.6 : 1);
      for (let i = 0; i < 3; i++) if (r() < 0.6) k.lead(t0 + (i * 1.3 + 0.5) * beat, ch[Math.floor(r() * 4)] + 12, beat, "bell", 0.8);
    },
  },
};

/** Fold the tail past `loop` samples back into the start so the buffer loops seamlessly. */
function folded(c: BaseAudioContext, src: AudioBuffer, loop: number): AudioBuffer {
  const out = c.createBuffer(src.numberOfChannels, loop, src.sampleRate);
  for (let ch = 0; ch < src.numberOfChannels; ch++) {
    const s = src.getChannelData(ch);
    const d = out.getChannelData(ch);
    d.set(s.subarray(0, loop));
    for (let i = loop; i < s.length; i++) d[i - loop] += s[i];
  }
  return out;
}

export function styleLength(style: MusicStyle): number {
  const s = STYLES[style];
  return (s.bars * 4 * 60) / s.bpm;
}

/** Render one style's loop (mono). `target` is the context the buffer will be played in. */
export async function renderMusic(target: BaseAudioContext, style: MusicStyle): Promise<AudioBuffer> {
  const s = STYLES[style];
  const sr = target.sampleRate;
  const loopSec = styleLength(style);
  const loop = Math.round(loopSec * sr);
  const c = new OfflineAudioContext(1, loop + Math.round(sr * 2.5), sr);
  const k = new Kit(c);
  k.out.gain.value = s.gain;
  const r = rng(style.length * 977 + s.bpm);
  const st = 60 / s.bpm / 4;
  for (let bar = 0; bar < s.bars; bar++) s.play(k, bar, bar * 16 * st + 0.002, st, r);
  const buf = await c.startRendering();
  return folded(target, buf, loop);
}

const VOWELS: [number, number][] = [
  [730, 1090],
  [270, 2290],
  [530, 1840],
  [300, 870],
  [570, 840],
  [440, 1020],
  [660, 1720],
  [390, 1990],
];

/** Crowd babble: several formant "talkers" with random syllables and phrase pauses (8 s loop). */
export async function renderBabble(target: BaseAudioContext, talkers = 7, seconds = 8, seed = 7): Promise<AudioBuffer> {
  const sr = target.sampleRate;
  const loop = Math.round(seconds * sr);
  const c = new OfflineAudioContext(1, loop + sr, sr);
  const r = rng(seed);
  const out = c.createGain();
  out.gain.value = 0.5;
  out.connect(c.destination);
  const nb = noiseBuffer(c, 1, "white");
  for (let k = 0; k < talkers; k++) {
    const base = 95 + r() * 150;
    const tk = c.createGain();
    tk.gain.value = 0.5 + r() * 0.6;
    tk.connect(out);
    let t = r() * 0.8;
    while (t < seconds) {
      const syl = 2 + Math.floor(r() * 7);
      for (let s = 0; s < syl && t < seconds; s++) {
        const d = 0.07 + r() * 0.15;
        const [F1, F2] = VOWELS[Math.floor(r() * VOWELS.length)];
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + d * 0.3);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        g.connect(tk);
        const pre = c.createGain();
        for (const [f, q] of [[F1, 5], [F2, 8]] as const) {
          const b = c.createBiquadFilter();
          b.type = "bandpass";
          b.frequency.value = f * (0.9 + r() * 0.2);
          b.Q.value = q;
          pre.connect(b).connect(g);
        }
        const o = c.createOscillator();
        o.type = "sawtooth";
        const f0 = base * (1 + 0.15 * Math.sin(t * 3 + k)) * (1 - s / syl * 0.12);
        o.frequency.setValueAtTime(f0, t);
        o.frequency.linearRampToValueAtTime(f0 * (0.9 + r() * 0.2), t + d);
        o.connect(pre);
        o.start(t);
        o.stop(t + d + 0.02);
        if (r() < 0.35) {
          // consonant
          const n = c.createBufferSource();
          n.buffer = nb;
          const hp = c.createBiquadFilter();
          hp.type = "highpass";
          hp.frequency.value = 2500 + r() * 3000;
          const ng = c.createGain();
          ng.gain.value = 0.15;
          n.connect(hp).connect(ng).connect(tk);
          n.start(t, r(), 0.03);
        }
        t += d + 0.02 + r() * 0.05;
      }
      t += 0.25 + r() * 1.1;
    }
  }
  return folded(target, await c.startRendering(), loop);
}

/** Fire crackle: a soft roar plus random pops and snaps (4 s loop). */
export function crackleBuffer(c: BaseAudioContext, seconds = 4): AudioBuffer {
  const sr = c.sampleRate;
  const len = Math.floor(sr * seconds);
  const b = c.createBuffer(1, len, sr);
  const d = b.getChannelData(0);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    lp += 0.05 * (Math.random() * 2 - 1 - lp);
    d[i] = lp * 0.35;
  }
  const pops = Math.floor(seconds * 14);
  for (let k = 0; k < pops; k++) {
    const at = Math.floor(Math.random() * len);
    const amp = Math.pow(Math.random(), 2.5) * 0.9 + 0.05;
    const dur = Math.floor(sr * (0.002 + Math.random() * 0.012));
    let hp = 0;
    for (let i = 0; i < dur; i++) {
      const j = (at + i) % len;
      const n = Math.random() * 2 - 1;
      hp = n - hp * 0.3;
      d[j] += hp * amp * Math.pow(1 - i / dur, 3);
    }
  }
  return b;
}
