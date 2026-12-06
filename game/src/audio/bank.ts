/**
 * Instrument sample bank for the procedural music (src/audio/songs.ts). Every "sample" is synthesised in plain
 * JS once (wavetables, Karplus-Strong plucks, filtered noise) into a small mono AudioBuffer, built lazily on
 * first use (or warmed one per frame). The song scheduler then plays each note as one AudioBufferSourceNode
 * re-pitched with playbackRate (+ one GainNode for pitched notes), which is far cheaper than oscillator stacks.
 * No sample files: everything here is original and generated.
 *
 * Memory: ~45 buffers, pitched ones at 32 kHz / 22 kHz, about 4 MB in total.
 */

export type DrumId =
  | "kick"
  | "kickBig"
  | "kickSoft"
  | "snare"
  | "snareSoft"
  | "rim"
  | "clap"
  | "hatC"
  | "hatO"
  | "hatPedal"
  | "ride"
  | "crash"
  | "brush"
  | "shaker"
  | "tamb"
  | "congaHi"
  | "congaLo"
  | "cowbell"
  | "clave"
  | "tomHi"
  | "tomLo"
  | "sticks";
export type InstId =
  | "bassSynth"
  | "bassFinger"
  | "bassUpright"
  | "bassSub"
  | "tuba"
  | "accordion"
  | "organ"
  | "epiano"
  | "piano"
  | "gtrClean"
  | "gtrMute"
  | "gtrPower"
  | "gtrChug"
  | "gtrLead"
  | "strings"
  | "supersaw"
  | "pad"
  | "brass"
  | "leadSaw"
  | "leadSquare"
  | "clarinet"
  | "flute"
  | "vibes"
  | "bell"
  | "pluck"
  | "marimba";
export type SampleId = DrumId | InstId;

export interface Sample {
  buf: AudioBuffer;
  /** MIDI note the buffer was rendered at */
  base: number;
  /** sustain loop (seconds) or null for one-shots */
  loop: [number, number] | null;
  /** release time constant (s) for pitched notes */
  rel: number;
}

type Rate = "hi" | "mid" | "lo";
interface Def {
  rate: Rate;
  base: number;
  sec: number;
  loop?: [number, number];
  rel?: number;
  /** peak level after normalisation */
  lvl?: number;
  gen(o: Float32Array, sr: number, r: () => number): void;
}

const TAU = Math.PI * 2;
const mtof = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ DSP helpers (in place on Float32Arrays)

const TBL = 2048;
const tables = new Map<string, Float32Array>();
/** Band-limited single-cycle wavetable: sum of harmonics amp(n) for n = 1..maxH (normalised). */
function table(key: string, maxH: number, amp: (n: number) => number): Float32Array {
  const k = key + ":" + maxH;
  let t = tables.get(k);
  if (t) return t;
  t = new Float32Array(TBL + 1);
  let peak = 0;
  for (let i = 0; i < TBL; i++) {
    let v = 0;
    const th = (i / TBL) * TAU;
    for (let n = 1; n <= maxH; n++) {
      const a = amp(n);
      if (a) v += a * Math.sin(n * th);
    }
    t[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  for (let i = 0; i < TBL; i++) t[i] /= peak || 1;
  t[TBL] = t[0];
  tables.set(k, t);
  return t;
}
const sawAmp = (n: number) => 1 / n;
const maxH = (f: number, limit: number) => Math.max(1, Math.floor(limit / f));

/** Add a wavetable oscillator into o. fm(t) = frequency multiplier (vibrato / scoops). */
function wt(o: Float32Array, sr: number, tbl: Float32Array, f: number, amp: number, ph0 = 0, fm?: (t: number) => number): void {
  let ph = ph0 * TBL;
  const inc = (f / sr) * TBL;
  for (let i = 0; i < o.length; i++) {
    const ip = ph | 0;
    const fr = ph - ip;
    o[i] += amp * (tbl[ip] + (tbl[ip + 1] - tbl[ip]) * fr);
    ph += fm ? inc * fm(i / sr) : inc;
    if (ph >= TBL) ph -= TBL;
  }
}

/** attack (linear) then exponential decay to a sustain level */
function env(o: Float32Array, sr: number, a: number, tau: number, sus = 0, from = 0): void {
  const na = Math.max(1, Math.floor(a * sr));
  for (let i = from; i < o.length; i++) {
    const j = i - from;
    const t = (j - na) / sr;
    o[i] *= j < na ? j / na : sus + (1 - sus) * Math.exp(-t / tau);
  }
}
function lp1(o: Float32Array, sr: number, fc: number): void {
  const a = 1 - Math.exp((-TAU * fc) / sr);
  let y = 0;
  for (let i = 0; i < o.length; i++) o[i] = y += a * (o[i] - y);
}
function hp1(o: Float32Array, sr: number, fc: number): void {
  const a = 1 - Math.exp((-TAU * fc) / sr);
  let y = 0;
  for (let i = 0; i < o.length; i++) {
    y += a * (o[i] - y);
    o[i] -= y;
  }
}
/** RBJ biquad (lowpass / highpass / bandpass), optional per-sample cutoff function. */
function biq(o: Float32Array, sr: number, type: "lp" | "hp" | "bp", f: number | ((t: number) => number), q: number): void {
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    a1 = 0,
    a2 = 0;
  const coef = (fc: number) => {
    const w = (TAU * Math.min(fc, sr * 0.45)) / sr;
    const c = Math.cos(w),
      al = Math.sin(w) / (2 * q);
    const a0 = 1 + al;
    if (type === "lp") {
      b0 = (1 - c) / 2 / a0;
      b1 = (1 - c) / a0;
      b2 = b0;
    } else if (type === "hp") {
      b0 = (1 + c) / 2 / a0;
      b1 = -(1 + c) / a0;
      b2 = b0;
    } else {
      b0 = al / a0;
      b1 = 0;
      b2 = -al / a0;
    }
    a1 = (-2 * c) / a0;
    a2 = (1 - al) / a0;
  };
  const dyn = typeof f === "function";
  if (!dyn) coef(f as number);
  for (let i = 0; i < o.length; i++) {
    if (dyn && (i & 31) === 0) coef((f as (t: number) => number)(i / sr));
    const x = o[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    o[i] = y;
  }
}
function noise(o: Float32Array, r: () => number, amp: number, from = 0, to = o.length): void {
  for (let i = from; i < to; i++) o[i] += amp * (r() * 2 - 1);
}
/** Karplus-Strong plucked string added into o. damp ~0.99..0.999, bright = excitation lowpass (Hz). */
function ks(o: Float32Array, sr: number, f: number, amp: number, damp: number, bright: number, r: () => number, from = 0): void {
  const N = sr / f - 0.5;
  const L = Math.ceil(N) + 2;
  const buf = new Float32Array(L);
  // excitation: lowpassed noise burst
  const a = 1 - Math.exp((-TAU * bright) / sr);
  let y = 0;
  for (let i = 0; i < L; i++) buf[i] = y += a * (r() * 2 - 1 - y);
  let mean = 0;
  for (let i = 0; i < L; i++) mean += buf[i];
  mean /= L;
  for (let i = 0; i < L; i++) buf[i] = (buf[i] - mean) * 3;
  const hist = new Float32Array(o.length - from + L);
  hist.set(buf, 0);
  for (let i = L; i < hist.length; i++) {
    const p = i - N;
    const ip = Math.floor(p);
    const fr = p - ip;
    const s0 = hist[ip] + (hist[ip + 1] - hist[ip]) * fr;
    const s1 = hist[ip - 1] + (hist[ip] - hist[ip - 1]) * fr;
    hist[i] = damp * 0.5 * (s0 + s1);
  }
  for (let i = from; i < o.length; i++) o[i] += amp * hist[i - from + L];
}
/** Add a decaying sine partial (recursive oscillator: no sin/exp per sample). */
function partial(o: Float32Array, sr: number, f: number, amp: number, tau: number, ph = 0): void {
  if (f >= sr * 0.45) return;
  const w = (TAU * f) / sr;
  const k = 2 * Math.cos(w);
  let y1 = Math.sin(ph - w),
    y2 = Math.sin(ph - 2 * w);
  let a = amp;
  const dec = Math.exp(-1 / (tau * sr));
  for (let i = 0; i < o.length; i++) {
    const y = k * y1 - y2;
    y2 = y1;
    y1 = y;
    o[i] += a * y;
    a *= dec;
  }
}
function drive(o: Float32Array, k: number): void {
  const n = Math.tanh(k);
  for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] * k) / n;
}
/** Metallic 808-style cluster of square waves (hats, cymbals, cowbell). */
function metal(o: Float32Array, sr: number, freqs: number[], amp: number): void {
  const ph = freqs.map(() => 0);
  for (let i = 0; i < o.length; i++) {
    let v = 0;
    for (let k = 0; k < freqs.length; k++) {
      ph[k] += freqs[k] / sr;
      if (ph[k] >= 1) ph[k] -= 1;
      v += ph[k] < 0.5 ? 1 : -1;
    }
    o[i] += (amp * v) / freqs.length;
  }
}
/** Pitch-swept sine (drums). f(t) in Hz. */
function sweep(o: Float32Array, sr: number, f: (t: number) => number, amp: number, tau: number, a = 0.001): void {
  let ph = 0;
  const na = Math.max(1, a * sr);
  for (let i = 0; i < o.length; i++) {
    const t = i / sr;
    ph += (TAU * f(t)) / sr;
    o[i] += amp * Math.sin(ph) * Math.exp(-t / tau) * (i < na ? i / na : 1);
  }
}
/** Bake a click-free sustain loop: crossfade the end of [s, e) with the audio before s. */
function bakeLoop(o: Float32Array, sr: number, s: number, e: number): void {
  const S = Math.floor(s * sr),
    E = Math.floor(e * sr);
  const F = Math.min(Math.floor(0.08 * sr), S);
  for (let i = 0; i < F; i++) {
    const w = i / F;
    o[E - F + i] = o[E - F + i] * (1 - w) + o[S - F + i] * w;
  }
}
function tmp(n: number): Float32Array {
  return new Float32Array(n);
}

// ------------------------------------------------------------------ instrument definitions

const ensemble = (o: Float32Array, sr: number, f: number, cents: number[], tbl: Float32Array, vib = 0, vibF = 5) => {
  cents.forEach((c, k) => {
    const fm = vib ? (t: number) => 1 + vib * Math.sin(TAU * (vibF + k * 0.13) * t + k) : undefined;
    wt(o, sr, tbl, f * Math.pow(2, c / 1200), 1 / cents.length, (k * 0.37) % 1, fm);
  });
};
const delayedVib = (depth: number, rate: number, start: number) => (t: number) =>
  1 + depth * Math.min(1, Math.max(0, (t - start) / 0.4)) * Math.sin(TAU * rate * t);

const DEFS: Record<SampleId, Def> = {
  // ---------------- drums
  kick: {
    rate: "hi",
    base: 0,
    sec: 0.45,
    lvl: 1,
    gen(o, sr, r) {
      sweep(o, sr, (t) => 46 + 110 * Math.exp(-t / 0.028), 1, 0.17);
      const c = tmp(Math.floor(sr * 0.01));
      noise(c, r, 1);
      lp1(c, sr, 4000);
      env(c, sr, 0.0005, 0.0018);
      for (let i = 0; i < c.length; i++) o[i] += c[i] * 0.35;
      drive(o, 1.4);
    },
  },
  kickBig: {
    rate: "hi",
    base: 0,
    sec: 0.7,
    lvl: 1,
    gen(o, sr, r) {
      sweep(o, sr, (t) => 44 + 90 * Math.exp(-t / 0.035), 1, 0.3);
      const c = tmp(Math.floor(sr * 0.012));
      noise(c, r, 1);
      lp1(c, sr, 3000);
      env(c, sr, 0.0005, 0.002);
      for (let i = 0; i < c.length; i++) o[i] += c[i] * 0.3;
      drive(o, 2);
    },
  },
  kickSoft: {
    rate: "hi",
    base: 0,
    sec: 0.35,
    lvl: 0.8,
    gen(o, sr, r) {
      sweep(o, sr, (t) => 58 + 50 * Math.exp(-t / 0.02), 1, 0.11);
      const c = tmp(Math.floor(sr * 0.03));
      noise(c, r, 1);
      lp1(c, sr, 1500);
      env(c, sr, 0.001, 0.006);
      for (let i = 0; i < c.length; i++) o[i] += c[i] * 0.4;
    },
  },
  snare: {
    rate: "hi",
    base: 0,
    sec: 0.35,
    lvl: 0.85,
    gen(o, sr, r) {
      sweep(o, sr, (t) => 190 * (1 + 0.15 * Math.exp(-t / 0.01)), 0.55, 0.045);
      sweep(o, sr, () => 330, 0.25, 0.03);
      const n = tmp(o.length);
      noise(n, r, 1);
      hp1(n, sr, 1200);
      lp1(n, sr, 9000);
      env(n, sr, 0.001, 0.075);
      for (let i = 0; i < o.length; i++) o[i] += n[i] * 0.75;
    },
  },
  snareSoft: {
    rate: "hi",
    base: 0,
    sec: 0.3,
    lvl: 0.5,
    gen(o, sr, r) {
      sweep(o, sr, () => 210, 0.4, 0.03);
      const n = tmp(o.length);
      noise(n, r, 1);
      hp1(n, sr, 1800);
      lp1(n, sr, 7000);
      env(n, sr, 0.002, 0.06);
      for (let i = 0; i < o.length; i++) o[i] += n[i] * 0.6;
    },
  },
  rim: {
    rate: "hi",
    base: 0,
    sec: 0.12,
    lvl: 0.55,
    gen(o, sr, r) {
      sweep(o, sr, () => 1700, 0.5, 0.008);
      sweep(o, sr, () => 420, 0.4, 0.015);
      const n = tmp(o.length);
      noise(n, r, 1);
      biq(n, sr, "bp", 2600, 2);
      env(n, sr, 0.0005, 0.012);
      for (let i = 0; i < o.length; i++) o[i] += n[i] * 0.6;
    },
  },
  clap: {
    rate: "hi",
    base: 0,
    sec: 0.35,
    lvl: 0.75,
    gen(o, sr, r) {
      noise(o, r, 1);
      biq(o, sr, "bp", 1250, 1.3);
      for (let i = 0; i < o.length; i++) {
        const t = i / sr;
        let e = 0;
        for (const d of [0, 0.011, 0.022]) if (t >= d) e = Math.max(e, Math.exp(-(t - d) / 0.0045));
        if (t >= 0.03) e = Math.max(e, 0.6 * Math.exp(-(t - 0.03) / 0.07));
        o[i] *= e;
      }
    },
  },
  hatC: {
    rate: "hi",
    base: 0,
    sec: 0.12,
    lvl: 0.35,
    gen(o, sr, r) {
      metal(
        o,
        sr,
        [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 2.1),
        0.7,
      );
      noise(o, r, 0.5);
      biq(o, sr, "hp", 7200, 0.8);
      env(o, sr, 0.0005, 0.022);
    },
  },
  hatO: {
    rate: "hi",
    base: 0,
    sec: 0.6,
    lvl: 0.3,
    gen(o, sr, r) {
      metal(
        o,
        sr,
        [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 2.1),
        0.7,
      );
      noise(o, r, 0.5);
      biq(o, sr, "hp", 6800, 0.8);
      env(o, sr, 0.001, 0.16);
    },
  },
  hatPedal: {
    rate: "hi",
    base: 0,
    sec: 0.1,
    lvl: 0.2,
    gen(o, sr, r) {
      noise(o, r, 1);
      biq(o, sr, "bp", 6000, 1.2);
      env(o, sr, 0.003, 0.014);
    },
  },
  ride: {
    rate: "hi",
    base: 0,
    sec: 1.6,
    lvl: 0.25,
    gen(o, sr, r) {
      metal(
        o,
        sr,
        [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 3.3),
        0.4,
      );
      noise(o, r, 0.25);
      biq(o, sr, "bp", 5200, 0.9);
      env(o, sr, 0.001, 0.5);
      sweep(o, sr, () => 3150, 0.12, 0.7);
    },
  },
  crash: {
    rate: "hi",
    base: 0,
    sec: 2.2,
    lvl: 0.4,
    gen(o, sr, r) {
      metal(
        o,
        sr,
        [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 2.7),
        0.6,
      );
      noise(o, r, 0.6);
      biq(o, sr, "hp", 3800, 0.7);
      env(o, sr, 0.002, 0.65);
    },
  },
  brush: {
    rate: "hi",
    base: 0,
    sec: 0.35,
    lvl: 0.3,
    gen(o, sr, r) {
      noise(o, r, 1);
      biq(o, sr, "bp", 4200, 0.6);
      env(o, sr, 0.025, 0.08);
    },
  },
  shaker: {
    rate: "hi",
    base: 0,
    sec: 0.12,
    lvl: 0.22,
    gen(o, sr, r) {
      noise(o, r, 1);
      biq(o, sr, "bp", 6500, 1.1);
      env(o, sr, 0.012, 0.025);
    },
  },
  tamb: {
    rate: "hi",
    base: 0,
    sec: 0.3,
    lvl: 0.25,
    gen(o, sr, r) {
      metal(
        o,
        sr,
        [5100, 6300, 7400, 8900].map((f) => f / 3),
        0.5,
      );
      noise(o, r, 0.6);
      biq(o, sr, "hp", 6000, 0.9);
      env(o, sr, 0.002, 0.06);
    },
  },
  congaHi: {
    rate: "hi",
    base: 0,
    sec: 0.35,
    lvl: 0.55,
    gen(o, sr, r) {
      sweep(o, sr, (t) => 330 * (1 + 0.12 * Math.exp(-t / 0.008)), 1, 0.11);
      const n = tmp(Math.floor(sr * 0.02));
      noise(n, r, 1);
      biq(n, sr, "bp", 1800, 1.5);
      env(n, sr, 0.0005, 0.004);
      for (let i = 0; i < n.length; i++) o[i] += n[i] * 0.4;
    },
  },
  congaLo: {
    rate: "hi",
    base: 0,
    sec: 0.45,
    lvl: 0.55,
    gen(o, sr, r) {
      sweep(o, sr, (t) => 215 * (1 + 0.12 * Math.exp(-t / 0.01)), 1, 0.16);
      const n = tmp(Math.floor(sr * 0.02));
      noise(n, r, 1);
      biq(n, sr, "bp", 1300, 1.5);
      env(n, sr, 0.0005, 0.004);
      for (let i = 0; i < n.length; i++) o[i] += n[i] * 0.3;
    },
  },
  cowbell: {
    rate: "hi",
    base: 0,
    sec: 0.4,
    lvl: 0.3,
    gen(o, sr) {
      metal(o, sr, [562, 845], 1);
      biq(o, sr, "bp", 900, 1.8);
      for (let i = 0; i < o.length; i++) {
        const t = i / sr;
        o[i] *= 0.7 * Math.exp(-t / 0.025) + 0.3 * Math.exp(-t / 0.12);
      }
    },
  },
  clave: {
    rate: "hi",
    base: 0,
    sec: 0.12,
    lvl: 0.35,
    gen(o, sr) {
      sweep(o, sr, () => 2500, 1, 0.025);
      sweep(o, sr, () => 1250, 0.2, 0.02);
    },
  },
  tomHi: {
    rate: "hi",
    base: 0,
    sec: 0.5,
    lvl: 0.7,
    gen(o, sr, r) {
      sweep(o, sr, (t) => 150 * (1 + 0.35 * Math.exp(-t / 0.04)), 1, 0.18);
      const n = tmp(Math.floor(sr * 0.05));
      noise(n, r, 1);
      lp1(n, sr, 3000);
      env(n, sr, 0.001, 0.01);
      for (let i = 0; i < n.length; i++) o[i] += n[i] * 0.3;
    },
  },
  tomLo: {
    rate: "hi",
    base: 0,
    sec: 0.6,
    lvl: 0.7,
    gen(o, sr, r) {
      sweep(o, sr, (t) => 98 * (1 + 0.35 * Math.exp(-t / 0.05)), 1, 0.24);
      const n = tmp(Math.floor(sr * 0.05));
      noise(n, r, 1);
      lp1(n, sr, 2500);
      env(n, sr, 0.001, 0.012);
      for (let i = 0; i < n.length; i++) o[i] += n[i] * 0.3;
    },
  },
  sticks: {
    rate: "hi",
    base: 0,
    sec: 0.1,
    lvl: 0.4,
    gen(o, sr, r) {
      sweep(o, sr, () => 1900, 0.8, 0.012);
      sweep(o, sr, () => 2900, 0.3, 0.008);
      const n = tmp(Math.floor(sr * 0.01));
      noise(n, r, 1);
      hp1(n, sr, 3000);
      env(n, sr, 0.0003, 0.002);
      for (let i = 0; i < n.length; i++) o[i] += n[i] * 0.4;
    },
  },

  // ---------------- bass
  bassSynth: {
    rate: "lo",
    base: 36,
    sec: 1.6,
    loop: [0.6, 1.5],
    rel: 0.04,
    lvl: 0.9,
    gen(o, sr) {
      const f = mtof(36);
      wt(o, sr, table("saw", maxH(f, 5000), sawAmp), f, 0.7);
      wt(
        o,
        sr,
        table("sq", maxH(f, 5000), (n) => (n % 2 ? 1 / n : 0)),
        f * 0.5,
        0.5,
      );
      biq(o, sr, "lp", (t) => 700 + 1600 * Math.exp(-t / 0.07), 1.6);
      env(o, sr, 0.004, 0.25, 0.75);
    },
  },
  bassSub: {
    rate: "lo",
    base: 36,
    sec: 1.6,
    loop: [0.6, 1.5],
    rel: 0.05,
    lvl: 0.65,
    gen(o, sr) {
      const f = mtof(36);
      wt(
        o,
        sr,
        table("tri", 9, (n) => (n % 2 ? (((n - 1) / 2) % 2 ? -1 : 1) / (n * n) : 0)),
        f,
        1,
      );
      wt(o, sr, table("saw", maxH(f, 2000), sawAmp), f, 0.18);
      lp1(o, sr, 900);
      env(o, sr, 0.005, 0.3, 0.8);
    },
  },
  bassFinger: {
    rate: "lo",
    base: 36,
    sec: 2.2,
    rel: 0.06,
    lvl: 0.9,
    gen(o, sr, r) {
      ks(o, sr, mtof(36), 1, 0.9975, 1400, r);
      lp1(o, sr, 1600);
      sweep(o, sr, () => mtof(36), 0.25, 0.08, 0.003);
      env(o, sr, 0.002, 0.9, 0);
    },
  },
  bassUpright: {
    rate: "lo",
    base: 36,
    sec: 1.6,
    rel: 0.05,
    lvl: 0.9,
    gen(o, sr, r) {
      ks(o, sr, mtof(36), 1, 0.994, 650, r);
      sweep(o, sr, () => mtof(36), 0.35, 0.18, 0.004);
      lp1(o, sr, 1100);
      env(o, sr, 0.004, 0.45, 0);
    },
  },
  tuba: {
    rate: "lo",
    base: 36,
    sec: 1.6,
    loop: [0.5, 1.5],
    rel: 0.06,
    lvl: 0.9,
    gen(o, sr) {
      const f = mtof(36);
      const amps = [1, 0.75, 0.55, 0.35, 0.22, 0.13, 0.08, 0.05];
      wt(
        o,
        sr,
        table("tuba", 8, (n) => amps[n - 1] ?? 0),
        f,
        1,
        0,
        (t) => 1 - 0.02 * Math.exp(-t / 0.03),
      );
      biq(o, sr, "lp", (t) => 500 + 900 * Math.exp(-t / 0.12), 0.9);
      env(o, sr, 0.03, 0.3, 0.8);
    },
  },

  // ---------------- keys / chords
  accordion: {
    rate: "mid",
    base: 60,
    sec: 2.2,
    loop: [0.6, 2.1],
    rel: 0.07,
    lvl: 0.7,
    gen(o, sr) {
      const f = mtof(60);
      const tb = table("reed", maxH(f, 7800), (n) => Math.pow(n, -0.75) * (n % 2 ? 1 : 0.55));
      wt(o, sr, tb, f * Math.pow(2, 7 / 1200), 0.5, 0.1, (t) => 1 + 0.0015 * Math.sin(TAU * 4.3 * t));
      wt(o, sr, tb, f * Math.pow(2, -6 / 1200), 0.5, 0.6);
      lp1(o, sr, 4200);
      env(o, sr, 0.025, 0.2, 0.85);
    },
  },
  organ: {
    rate: "mid",
    base: 60,
    sec: 2.2,
    loop: [0.5, 2.1],
    rel: 0.03,
    lvl: 0.6,
    gen(o, sr) {
      const f = mtof(60);
      const bars: Record<number, number> = { 1: 1, 2: 0.75, 3: 0.55, 4: 0.35, 6: 0.2, 8: 0.22 };
      wt(
        o,
        sr,
        table("organ", 8, (n) => bars[n] ?? 0),
        f,
        0.8,
      );
      wt(
        o,
        sr,
        table("sine", 1, () => 1),
        f * 0.5,
        0.45,
      );
      for (let i = 0; i < o.length; i++) o[i] *= 1 + 0.12 * Math.sin(TAU * 6.2 * (i / sr));
      const p = tmp(o.length);
      wt(
        p,
        sr,
        table("sine", 1, () => 1),
        f * 3,
        0.35,
      );
      env(p, sr, 0.002, 0.15);
      for (let i = 0; i < o.length; i++) o[i] += p[i];
      env(o, sr, 0.006, 1, 1);
    },
  },
  epiano: {
    rate: "mid",
    base: 60,
    sec: 3,
    rel: 0.12,
    lvl: 0.8,
    gen(o, sr) {
      const f = mtof(60);
      for (let i = 0; i < o.length; i++) {
        const t = i / sr;
        const I = 1.5 * Math.exp(-t / 0.35) + 0.25;
        o[i] = Math.sin(TAU * f * t + I * Math.sin(TAU * f * t)) * Math.exp(-t / 1.1) + 0.18 * Math.sin(TAU * f * 7.02 * t) * Math.exp(-t / 0.045);
      }
      env(o, sr, 0.002, 1e9, 1);
    },
  },
  piano: {
    rate: "mid",
    base: 60,
    sec: 3,
    rel: 0.12,
    lvl: 0.8,
    gen(o, sr, r) {
      const f = mtof(60);
      const B = 0.0004;
      for (let n = 1; n <= 14; n++) {
        const fn = n * f * Math.sqrt(1 + B * n * n);
        if (fn > 7800) break;
        const a = Math.pow(n, -1.1) * (n === 1 ? 1 : 0.8);
        const tau = 1.8 / (1 + 0.45 * (n - 1));
        partial(o, sr, fn, a * 0.6, tau, n);
        partial(o, sr, fn * 1.0007, a * 0.4, tau * 0.9, n * 2); // second string, slightly detuned
      }
      const h = tmp(Math.floor(sr * 0.02));
      noise(h, r, 1);
      lp1(h, sr, 2500);
      env(h, sr, 0.0005, 0.004);
      for (let i = 0; i < h.length; i++) o[i] += h[i] * 0.25;
      env(o, sr, 0.0015, 1e9, 1);
    },
  },
  gtrClean: {
    rate: "mid",
    base: 52,
    sec: 2.2,
    rel: 0.08,
    lvl: 0.8,
    gen(o, sr, r) {
      ks(o, sr, mtof(52), 1, 0.9965, 3200, r);
      biq(o, sr, "bp", 1400, 0.4);
    },
  },
  gtrMute: {
    rate: "mid",
    base: 60,
    sec: 0.3,
    rel: 0.03,
    lvl: 0.7,
    gen(o, sr, r) {
      for (const k of [0, 4, 7]) ks(o, sr, mtof(60 + k), 0.4, 0.975, 2600, r, Math.floor((sr * 0.004 * k) / 4));
      hp1(o, sr, 250);
      env(o, sr, 0.001, 0.06);
    },
  },
  gtrPower: {
    rate: "mid",
    base: 40,
    sec: 2.4,
    loop: [0.9, 2.3],
    rel: 0.06,
    lvl: 0.6,
    gen(o, sr, r) {
      const f = mtof(40);
      for (const [m, d] of [
        [1, 0],
        [1.4983, 0.006],
        [2, 0.012],
      ] as const)
        ks(o, sr, f * m, 0.5, 0.9995, 2500, r, Math.floor(d * sr));
      hp1(o, sr, 90);
      drive(o, 7);
      biq(o, sr, "lp", 3000, 0.8);
      biq(o, sr, "lp", 4500, 0.6);
      env(o, sr, 0.002, 1.2, 0.55);
    },
  },
  gtrChug: {
    rate: "mid",
    base: 40,
    sec: 0.35,
    rel: 0.03,
    lvl: 0.6,
    gen(o, sr, r) {
      const f = mtof(40);
      for (const m of [1, 1.4983, 2]) ks(o, sr, f * m, 0.5, 0.985, 1600, r);
      hp1(o, sr, 90);
      drive(o, 6);
      biq(o, sr, "lp", 2200, 0.8);
      env(o, sr, 0.001, 0.07);
    },
  },
  gtrLead: {
    rate: "mid",
    base: 64,
    sec: 2.2,
    loop: [0.8, 2.1],
    rel: 0.08,
    lvl: 0.55,
    gen(o, sr, r) {
      ks(o, sr, mtof(64), 1, 0.9993, 3000, r);
      drive(o, 5);
      biq(o, sr, "lp", 3600, 0.8);
      env(o, sr, 0.002, 1.5, 0.6);
    },
  },
  strings: {
    rate: "mid",
    base: 60,
    sec: 3,
    loop: [1.0, 2.9],
    rel: 0.35,
    lvl: 0.55,
    gen(o, sr) {
      const f = mtof(60);
      ensemble(o, sr, f, [-11, -5, 0, 6, 12], table("saw", maxH(f, 7000), sawAmp), 0.003, 5.2);
      lp1(o, sr, 2600);
      lp1(o, sr, 5000);
      env(o, sr, 0.22, 1e9, 1);
    },
  },
  supersaw: {
    rate: "mid",
    base: 60,
    sec: 2,
    loop: [0.5, 1.9],
    rel: 0.12,
    lvl: 0.55,
    gen(o, sr) {
      const f = mtof(60);
      ensemble(o, sr, f, [-24, -15, -7, 0, 7, 15, 24], table("saw", maxH(f, 7800), sawAmp));
      lp1(o, sr, 5500);
      env(o, sr, 0.004, 0.6, 0.75);
    },
  },
  pad: {
    rate: "mid",
    base: 60,
    sec: 3.5,
    loop: [1.2, 3.4],
    rel: 0.5,
    lvl: 0.55,
    gen(o, sr) {
      const f = mtof(60);
      ensemble(
        o,
        sr,
        f,
        [-8, 8],
        table("tri", 9, (n) => (n % 2 ? (((n - 1) / 2) % 2 ? -1 : 1) / (n * n) : 0)),
        0.002,
        0.3,
      );
      ensemble(o, sr, f * 2, [-6, 6], table("saw", maxH(f * 2, 4000), sawAmp));
      lp1(o, sr, 1500);
      env(o, sr, 0.45, 1e9, 1);
    },
  },
  brass: {
    rate: "mid",
    base: 60,
    sec: 1.8,
    loop: [0.6, 1.7],
    rel: 0.07,
    lvl: 0.6,
    gen(o, sr) {
      const f = mtof(60);
      ensemble(o, sr, f, [-5, 5], table("saw", maxH(f, 7800), sawAmp), 0, 0);
      biq(o, sr, "lp", (t) => 1700 + 2200 * Math.min(1, t / 0.05) * Math.exp(-t / 0.25), 0.9);
      env(o, sr, 0.018, 0.3, 0.75);
    },
  },
  leadSaw: {
    rate: "mid",
    base: 72,
    sec: 2,
    loop: [0.7, 1.9],
    rel: 0.07,
    lvl: 0.55,
    gen(o, sr) {
      const f = mtof(72);
      const tb = table("saw", maxH(f, 7800), sawAmp);
      wt(o, sr, tb, f * Math.pow(2, 5 / 1200), 0.5, 0, delayedVib(0.005, 5.5, 0.25));
      wt(o, sr, tb, f * Math.pow(2, -5 / 1200), 0.5, 0.5, delayedVib(0.005, 5.5, 0.25));
      lp1(o, sr, 4200);
      env(o, sr, 0.008, 0.4, 0.8);
    },
  },
  leadSquare: {
    rate: "mid",
    base: 72,
    sec: 2,
    loop: [0.7, 1.9],
    rel: 0.06,
    lvl: 0.5,
    gen(o, sr) {
      const f = mtof(72);
      wt(
        o,
        sr,
        table("pulse30", maxH(f, 7800), (n) => Math.sin(Math.PI * n * 0.3) / n),
        f,
        1,
        0,
        delayedVib(0.004, 5.8, 0.3),
      );
      lp1(o, sr, 3800);
      env(o, sr, 0.006, 0.4, 0.8);
    },
  },
  clarinet: {
    rate: "mid",
    base: 60,
    sec: 2,
    loop: [0.7, 1.9],
    rel: 0.06,
    lvl: 0.6,
    gen(o, sr, r) {
      const f = mtof(60);
      const A: Record<number, number> = { 1: 1, 2: 0.03, 3: 0.6, 4: 0.03, 5: 0.38, 6: 0.02, 7: 0.22, 9: 0.11, 11: 0.05 };
      wt(
        o,
        sr,
        table("clar", 11, (n) => A[n] ?? 0),
        f,
        1,
        0,
        delayedVib(0.003, 5, 0.3),
      );
      const b = tmp(o.length);
      noise(b, r, 1);
      biq(b, sr, "bp", 1500, 1.2);
      for (let i = 0; i < o.length; i++) o[i] += b[i] * 0.04;
      env(o, sr, 0.035, 0.4, 0.85);
    },
  },
  flute: {
    rate: "mid",
    base: 72,
    sec: 2.2,
    loop: [0.8, 2.1],
    rel: 0.09,
    lvl: 0.6,
    gen(o, sr, r) {
      const f = mtof(72);
      const A = [1, 0.22, 0.07, 0.03];
      wt(
        o,
        sr,
        table("flute", 4, (n) => A[n - 1] ?? 0),
        f,
        1,
        0,
        delayedVib(0.006, 5, 0.25),
      );
      const b = tmp(o.length);
      noise(b, r, 1);
      biq(b, sr, "bp", f * 2, 2);
      for (let i = 0; i < o.length; i++) o[i] += b[i] * 0.07;
      env(o, sr, 0.06, 0.5, 0.85);
    },
  },
  vibes: {
    rate: "mid",
    base: 72,
    sec: 2.5,
    rel: 0.25,
    lvl: 0.6,
    gen(o, sr) {
      const f = mtof(72);
      for (let i = 0; i < o.length; i++) {
        const t = i / sr;
        o[i] = (Math.sin(TAU * f * t) * Math.exp(-t / 1.0) + 0.22 * Math.sin(TAU * f * 4 * t) * Math.exp(-t / 0.12)) * (1 + 0.25 * Math.sin(TAU * 5.4 * t));
      }
      env(o, sr, 0.002, 1e9, 1);
    },
  },
  bell: {
    rate: "mid",
    base: 84,
    sec: 2,
    rel: 0.3,
    lvl: 0.45,
    gen(o, sr) {
      const f = mtof(84);
      for (const [m, a, tau] of [
        [1, 1, 1.2],
        [2.76, 0.4, 0.5],
        [5.4, 0.2, 0.25],
        [8.93, 0.08, 0.1],
      ])
        partial(o, sr, f * m, a, tau);
      env(o, sr, 0.001, 1e9, 1);
    },
  },
  pluck: {
    rate: "mid",
    base: 72,
    sec: 0.9,
    rel: 0.05,
    lvl: 0.55,
    gen(o, sr, r) {
      ks(o, sr, mtof(72), 1, 0.993, 5000, r);
      lp1(o, sr, 5000);
    },
  },
  marimba: {
    rate: "mid",
    base: 72,
    sec: 1,
    rel: 0.08,
    lvl: 0.6,
    gen(o, sr) {
      const f = mtof(72);
      partial(o, sr, f, 1, 0.32);
      partial(o, sr, f * 3.93, 0.3, 0.04);
      env(o, sr, 0.001, 1e9, 1);
    },
  },
};

const IDS = Object.keys(DEFS) as SampleId[];

/** Lazily synthesised instrument buffers for one AudioContext. */
export class Bank {
  private s = new Map<SampleId, Sample>();
  private warmIdx = 0;
  constructor(readonly ctx: BaseAudioContext) {}

  private rateOf(r: Rate): number {
    const sr = this.ctx.sampleRate;
    return r === "hi" ? Math.min(sr, 48000) : r === "mid" ? Math.min(sr, 32000) : Math.min(sr, 22050);
  }

  get(id: SampleId): Sample {
    let s = this.s.get(id);
    if (s) return s;
    const d = DEFS[id];
    const sr = this.rateOf(d.rate);
    const o = new Float32Array(Math.floor(d.sec * sr));
    let h = 0;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    d.gen(o, sr, rng(h));
    // normalise, de-click the tail of one-shots, bake the loop
    let peak = 0;
    for (let i = 0; i < o.length; i++) peak = Math.max(peak, Math.abs(o[i]));
    const k = (d.lvl ?? 0.8) / (peak || 1);
    for (let i = 0; i < o.length; i++) o[i] *= k;
    if (d.loop) bakeLoop(o, sr, d.loop[0], d.loop[1]);
    else {
      const F = Math.min(o.length, Math.floor(sr * 0.02));
      for (let i = 0; i < F; i++) o[o.length - 1 - i] *= i / F;
    }
    const buf = this.ctx.createBuffer(1, o.length, sr);
    buf.copyToChannel(o, 0);
    s = { buf, base: d.base, loop: d.loop ?? null, rel: d.rel ?? 0.05 };
    this.s.set(id, s);
    return s;
  }

  /** Build one not-yet-built sample (spread the work over frames). Returns false when all are built. */
  warm(): boolean {
    while (this.warmIdx < IDS.length && this.s.has(IDS[this.warmIdx])) this.warmIdx++;
    if (this.warmIdx >= IDS.length) return false;
    this.get(IDS[this.warmIdx++]);
    return true;
  }
}
