/**
 * (radio) Synthesised voices: no TTS, no samples. Both voices are one oscillator (a glottal-ish periodic wave)
 * through three parallel formant band-passes plus a filtered-noise channel for consonants, driven only by
 * AudioParam automation scheduled a little ahead on the audio clock (no per-sample JS). A handful of nodes each.
 *
 *   Talker   the presenters: Finnish-flavoured mumble (stress on the first syllable, phrase declination, breath
 *            pauses). A deterministic syllable stream from (seed, length), so every listener hears the same words.
 *   Singer   the songs' vocals: takes the generator's melody notes (SongPlayer.melHook), one vowel per note, a
 *            consonant onset, delayed vibrato, a doubled voice in the chorus and a short slap echo.
 *   sting()  the station ident: a brass / bell flourish from the instrument bank.
 */
import type { Bank, InstId, DrumId } from "../audio/bank";
import { rng } from "../audio/songs";

/** vowel formants (Hz): a e i o u ä ö y */
const VOW: [number, number, number][] = [
  [750, 1220, 2600],
  [480, 1900, 2550],
  [300, 2250, 3000],
  [470, 830, 2500],
  [330, 720, 2400],
  [680, 1680, 2500],
  [450, 1500, 2400],
  [300, 1650, 2200],
];
/** Finnish-ish vowel frequencies (a, e, i, o, u, ä, ö, y) */
const VW = [0.24, 0.17, 0.2, 0.1, 0.1, 0.1, 0.04, 0.05];
const pickVowel = (x: number): number => {
  for (let i = 0; i < VW.length; i++) if ((x -= VW[i]) <= 0) return i;
  return 0;
};

let noiseBuf: AudioBuffer | null = null;
function noise(c: BaseAudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === c.sampleRate) return noiseBuf;
  const b = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = b.getChannelData(0);
  let s = 12345;
  for (let i = 0; i < d.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) | 0;
    d[i] = ((s >>> 8) / 8388608 - 1) * 0.6;
  }
  noiseBuf = b;
  return b;
}

let glottal: PeriodicWave | null = null;
let glottalCtx: BaseAudioContext | null = null;
function glottalWave(c: BaseAudioContext): PeriodicWave {
  if (glottal && glottalCtx === c) return glottal;
  const n = 40;
  const re = new Float32Array(n),
    im = new Float32Array(n);
  for (let k = 1; k < n; k++) im[k] = Math.pow(k, -1.15) * (k % 2 ? 1 : 0.8);
  glottal = c.createPeriodicWave(re, im);
  glottalCtx = c;
  return glottal;
}

/** The shared voice body: source -> 3 formants (+ noise) -> out. */
class Tract {
  readonly out: GainNode;
  readonly f0: AudioParam;
  readonly amp: AudioParam;
  readonly nAmp: AudioParam;
  readonly nFreq: AudioParam;
  readonly F: AudioParam[] = [];
  private osc: OscillatorNode;
  private nsrc: AudioBufferSourceNode;
  private nodes: AudioNode[] = [];
  readonly detune: AudioParam;
  constructor(
    readonly c: BaseAudioContext,
    gains = [1, 0.55, 0.22],
    q = [6, 9, 11],
  ) {
    this.out = c.createGain();
    const osc = (this.osc = c.createOscillator());
    osc.setPeriodicWave(glottalWave(c));
    osc.frequency.value = 120;
    this.f0 = osc.frequency;
    this.detune = osc.detune;
    const vg = c.createGain();
    vg.gain.value = 0;
    this.amp = vg.gain;
    osc.connect(vg);
    for (let i = 0; i < 3; i++) {
      const bp = c.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = VOW[0][i];
      bp.Q.value = q[i];
      const g = c.createGain();
      g.gain.value = gains[i] * (1 + q[i] * 0.25);
      vg.connect(bp).connect(g).connect(this.out);
      this.F.push(bp.frequency);
      this.nodes.push(bp, g);
    }
    // a little of the raw source, low-passed (body)
    const body = c.createBiquadFilter();
    body.type = "lowpass";
    body.frequency.value = 900;
    const bg = c.createGain();
    bg.gain.value = 0.18;
    vg.connect(body).connect(bg).connect(this.out);
    const ns = (this.nsrc = c.createBufferSource());
    ns.buffer = noise(c);
    ns.loop = true;
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 3500;
    this.nFreq = hp.frequency;
    const ng = c.createGain();
    ng.gain.value = 0;
    this.nAmp = ng.gain;
    ns.connect(hp).connect(ng).connect(this.out);
    this.nodes.push(vg, body, bg, hp, ng);
    osc.start();
    ns.start();
  }
  vowel(v: number, t: number, form: number, tc = 0.025): void {
    const f = VOW[v];
    for (let i = 0; i < 3; i++) this.F[i].setTargetAtTime(f[i] * form, t, tc);
  }
  stop(at: number): void {
    this.amp.cancelScheduledValues(at);
    this.amp.setTargetAtTime(0, at, 0.02);
    this.nAmp.cancelScheduledValues(at);
    this.nAmp.setTargetAtTime(0, at, 0.02);
    try {
      this.osc.stop(at + 0.2);
      this.nsrc.stop(at + 0.2);
    } catch {
      /* already stopped */
    }
    const all = [this.osc, this.nsrc, ...this.nodes, this.out];
    this.osc.onended = () => {
      for (const n of all) n.disconnect();
    };
  }
}

// ------------------------------------------------------------------ presenters

interface Syl {
  t: number;
  d: number;
  v: number;
  /** consonant: 0 none, 1 fricative (s / h), 2 plosive (k / p / t), 3 nasal / liquid (m n l r) */
  c: number;
  f0: number;
  amp: number;
  /** last syllable of a word (gap after it) */
  end: boolean;
}

export interface VoiceSpec {
  f0: number;
  form: number;
  rate: number;
  range: number;
}

/** Deterministic syllable stream for `dur` seconds of talk. */
export function syllables(seed: number, dur: number, v: VoiceSpec, from = 0.25): Syl[] {
  const r = rng(seed);
  const out: Syl[] = [];
  let t = from;
  while (t < dur - 0.6) {
    const words = 4 + Math.floor(r() * 8);
    const question = r() < 0.12;
    const phraseStart = t;
    for (let w = 0; w < words && t < dur - 0.6; w++) {
      const n = 1 + Math.floor(r() * 3.4);
      for (let k = 0; k < n; k++) {
        const last = w === words - 1 && k === n - 1;
        const d = ((0.1 + r() * 0.09) / v.rate) * (last ? 1.5 : 1) * (k === 0 ? 1.12 : 1);
        const pos = (t - phraseStart) / Math.max(1, words * 0.45);
        const decl = 1 - v.range * 1.2 * Math.min(1, pos);
        const stress = k === 0 ? 1 + v.range * (0.8 + r() * 0.6) : 1;
        let f0 = v.f0 * decl * stress * (1 + (r() - 0.5) * v.range * 0.5);
        if (last) f0 *= question ? 1.18 : 0.88;
        const cr = r();
        out.push({
          t,
          d,
          v: pickVowel(r()),
          c: cr < 0.3 ? 2 : cr < 0.5 ? 1 : cr < 0.78 ? 3 : 0,
          f0,
          amp: (k === 0 ? 1 : 0.78) * (0.85 + r() * 0.3),
          end: k === n - 1,
        });
        t += d;
      }
      t += 0.025 + r() * 0.05;
    }
    t += 0.28 + r() * 0.35; // breath
  }
  return out;
}

/** A presenter's voice reading a syllable stream from `t0` (context time). Schedules ~0.6 s ahead. */
export class Talker {
  private tract: Tract | null = null;
  private syl: Syl[] = [];
  private i = 0;
  private t0 = 0;
  private form = 1;
  key = "";
  constructor(
    private c: BaseAudioContext,
    private dest: AudioNode,
    private level = 0.5,
  ) {}

  /** speak a new stream starting at context time t0 (may be in the past: joins mid-sentence) */
  say(key: string, t0: number, seed: number, dur: number, v: VoiceSpec): void {
    this.hush(Math.max(this.c.currentTime, Math.min(t0, this.c.currentTime + 0.5)));
    this.key = key;
    this.t0 = t0;
    this.form = v.form;
    this.syl = syllables(seed, dur, v);
    const now = this.c.currentTime;
    this.i = 0;
    while (this.i < this.syl.length && t0 + this.syl[this.i].t < now + 0.02) this.i++;
    const tr = (this.tract = new Tract(this.c));
    tr.out.gain.value = this.level;
    tr.out.connect(this.dest);
    tr.f0.value = v.f0;
  }

  /** stop talking (fade) at context time `at` */
  hush(at = this.c.currentTime): void {
    if (this.tract) this.tract.stop(at);
    this.tract = null;
    this.key = "";
  }

  get busy(): boolean {
    return !!this.tract;
  }

  tick(now: number, ahead = 0.6): void {
    const tr = this.tract;
    if (!tr) return;
    while (this.i < this.syl.length && this.t0 + this.syl[this.i].t < now + ahead) {
      const s = this.syl[this.i++];
      const T = this.t0 + s.t;
      if (T < now) continue;
      const A = s.amp;
      tr.f0.setTargetAtTime(s.f0, T, 0.035);
      if (s.c === 2) {
        // plosive: closure, burst, then the vowel
        tr.amp.setTargetAtTime(0, T - 0.02, 0.006);
        tr.nFreq.setValueAtTime(2200, T);
        tr.nAmp.setTargetAtTime(0.55 * A, T, 0.002);
        tr.nAmp.setTargetAtTime(0, T + 0.012, 0.006);
        tr.vowel(s.v, T + 0.01, this.form);
        tr.amp.setTargetAtTime(A, T + 0.02, 0.012);
      } else if (s.c === 1) {
        tr.amp.setTargetAtTime(0.05, T - 0.01, 0.01);
        tr.nFreq.setValueAtTime(4200, T);
        tr.nAmp.setTargetAtTime(0.32 * A, T, 0.008);
        tr.nAmp.setTargetAtTime(0, T + 0.06, 0.01);
        tr.vowel(s.v, T + 0.05, this.form);
        tr.amp.setTargetAtTime(A, T + 0.06, 0.015);
      } else if (s.c === 3) {
        // nasal / liquid: a low, closed formant first
        tr.amp.setTargetAtTime(0.45 * A, T, 0.012);
        for (let k = 0; k < 3; k++) tr.F[k].setTargetAtTime([260, 1100, 2400][k] * this.form, T, 0.012);
        tr.vowel(s.v, T + 0.045, this.form, 0.02);
        tr.amp.setTargetAtTime(A, T + 0.045, 0.015);
      } else {
        tr.vowel(s.v, T, this.form);
        tr.amp.setTargetAtTime(A, T, 0.015);
      }
      // syllable decay; silence after a word end
      tr.amp.setTargetAtTime(s.end ? 0 : 0.35 * A, T + s.d * 0.78, s.end ? 0.02 : 0.03);
    }
    if (this.i >= this.syl.length && this.syl.length && now > this.t0 + this.syl[this.syl.length - 1].t + 1) this.hush(now);
  }
}

// ------------------------------------------------------------------ singer

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
/** debug: sung notes so far */
export const singStats = { notes: 0 };

/** The vocal line of a song (fed by SongPlayer.melHook). */
export class Singer {
  private tract: Tract | null = null;
  private dbl: Tract | null = null;
  private vib: OscillatorNode | null = null;
  private vibG: GainNode | null = null;
  private echo: DelayNode | null = null;
  private nodes: AudioNode[] = [];
  readonly out: GainNode;
  private form = 1;
  private shift = 0;
  private seed = 0;
  private lastEnd = 0;
  constructor(
    private c: BaseAudioContext,
    dest: AudioNode,
    level = 0.42,
  ) {
    this.out = c.createGain();
    this.out.gain.value = level;
    this.out.connect(dest);
  }

  /** set up for a song: m / f, the song's seed (vowel choice) */
  begin(voice: "m" | "f", seed: number): void {
    this.end();
    const c = this.c;
    this.form = voice === "f" ? 1.14 : 0.98;
    // the generator's melodies sit around C5..C6: women an octave down, men two
    this.shift = voice === "f" ? -12 : -24;
    this.seed = seed;
    const pre = c.createGain();
    const tr = (this.tract = new Tract(c, [1, 0.6, 0.3], [7, 10, 12]));
    const db = (this.dbl = new Tract(c, [1, 0.6, 0.3], [7, 10, 12]));
    db.out.gain.value = 0;
    tr.out.connect(pre);
    db.out.connect(pre);
    // delayed vibrato (cents) on both
    const vib = (this.vib = c.createOscillator());
    vib.frequency.value = 5.4;
    const vg = (this.vibG = c.createGain());
    vg.gain.value = 0;
    vib.connect(vg);
    vg.connect(tr.detune);
    vg.connect(db.detune);
    db.detune.value = 9;
    vib.start();
    // presence + slap echo
    const pk = c.createBiquadFilter();
    pk.type = "peaking";
    pk.frequency.value = 3000;
    pk.gain.value = 3;
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 140;
    pre.connect(hp).connect(pk).connect(this.out);
    const echo = (this.echo = c.createDelay(0.5));
    echo.delayTime.value = 0.125;
    const fb = c.createGain();
    fb.gain.value = 0.22;
    const wet = c.createGain();
    wet.gain.value = 0.2;
    pk.connect(echo).connect(fb).connect(echo);
    echo.connect(wet).connect(this.out);
    this.nodes = [pre, vg, pk, hp, echo, fb, wet];
    this.lastEnd = 0;
  }

  /** a melody note: true = sung (verse / chorus), false = leave it to the instrument */
  note(t: number, midi: number, dur: number, vel: number, kind: string): boolean {
    const tr = this.tract,
      db = this.dbl;
    if (!tr || !db || (kind !== "verse" && kind !== "chorus")) return false;
    singStats.notes++;
    const r = rng((this.seed * 31 + Math.round(t * 50)) >>> 0);
    const f = mtof(midi + this.shift);
    const v = pickVowel(r());
    const A = 0.55 + 0.45 * vel;
    const legato = t - this.lastEnd < 0.03;
    // consonant onset on most notes
    const cons = !legato && r() < 0.7;
    if (cons) {
      tr.amp.setTargetAtTime(0.05, t - 0.03, 0.008);
      tr.nFreq.setValueAtTime(r() < 0.5 ? 4500 : 2500, t - 0.03);
      tr.nAmp.setTargetAtTime(0.18, t - 0.03, 0.006);
      tr.nAmp.setTargetAtTime(0, t, 0.008);
    }
    tr.f0.setTargetAtTime(f, t - 0.01, legato ? 0.03 : 0.008);
    db.f0.setTargetAtTime(f, t - 0.01, legato ? 0.03 : 0.008);
    tr.vowel(v, t, this.form, 0.03);
    db.vowel(v, t, this.form * 1.02, 0.03);
    tr.amp.setTargetAtTime(A, t, 0.02);
    db.amp.setTargetAtTime(kind === "chorus" ? A * 0.6 : 0, t, 0.02);
    const vg = this.vibG!.gain;
    vg.setTargetAtTime(0, t, 0.03);
    if (dur > 0.32) vg.setTargetAtTime(22, t + 0.18, 0.12);
    const end = t + Math.max(0.09, dur - 0.05);
    tr.amp.setTargetAtTime(0, end, 0.035);
    db.amp.setTargetAtTime(0, end, 0.035);
    this.lastEnd = end;
    return true;
  }

  end(at = this.c.currentTime): void {
    this.tract?.stop(at);
    this.dbl?.stop(at);
    this.tract = this.dbl = null;
    if (this.vib) {
      try {
        this.vib.stop(at + 0.3);
      } catch {
        /* stopped */
      }
      const nodes = [this.vib, ...this.nodes];
      this.vib.onended = () => {
        for (const n of nodes) n.disconnect();
      };
    }
    this.vib = this.vibG = null;
    this.echo = null;
    this.nodes = [];
  }

  get active(): boolean {
    return !!this.tract;
  }

  /** sing a short fixed phrase (the ident): notes [midi, dur] from t */
  phrase(t: number, notes: [number, number][]): void {
    let x = t;
    for (const [m, d] of notes) {
      this.note(x, m - this.shift, d * 0.92, 0.9, "chorus");
      x += d;
    }
  }
}

// ------------------------------------------------------------------ the ident sting

function sample(c: BaseAudioContext, bank: Bank, out: AudioNode, id: InstId | DrumId, t: number, midi: number, dur: number, vel: number): void {
  const smp = bank.get(id);
  const src = c.createBufferSource();
  src.buffer = smp.buf;
  const rate = Math.pow(2, (midi - smp.base) / 12);
  if (rate !== 1) src.playbackRate.value = rate;
  if (smp.loop) {
    src.loop = true;
    src.loopStart = smp.loop[0];
    src.loopEnd = smp.loop[1];
  }
  const g = c.createGain();
  g.gain.setValueAtTime(vel, t);
  g.gain.setTargetAtTime(0, t + dur, smp.rel);
  src.connect(g).connect(out);
  src.start(t);
  src.stop(t + dur + smp.rel * 6);
  src.onended = () => {
    src.disconnect();
    g.disconnect();
  };
}

/** Station ident: drum hit, brass chord, a rising bell run and a held chord (about 3.2 s). Key from the seed. */
export function sting(c: BaseAudioContext, bank: Bank, out: AudioNode, t: number, seed: number): number {
  const key = 55 + (seed % 5);
  sample(c, bank, out, "kickBig", t, 36, 0.3, 0.9);
  sample(c, bank, out, "crash", t, 60, 1.2, 0.5);
  for (const iv of [0, 4, 7]) sample(c, bank, out, "brass", t, key + iv, 0.45, 0.55);
  const run = [0, 4, 7, 12, 16];
  run.forEach((iv, i) => sample(c, bank, out, "bell", t + 0.45 + i * 0.11, key + 12 + iv, 0.4, 0.45));
  for (const iv of [-12, 0, 5, 9]) sample(c, bank, out, iv < 0 ? "bassSynth" : "brass", t + 1.05, key + iv, 1.6, 0.5);
  sample(c, bank, out, "crash", t + 1.05, 60, 1.6, 0.4);
  for (const iv of [0, 4, 7]) sample(c, bank, out, "strings", t + 1.05, key + 12 + iv, 2.0, 0.35);
  return key;
}
