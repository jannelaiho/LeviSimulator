// Procedural soundtrack for the intro (Web Audio API only): a ~105 BPM funk/hip-hop beat plus sound effects
// (whooshes, shutter clicks, slams, brake screech, slide whistle...). Everything is scheduled from the
// intro's own clock with a short look-ahead, so it stays in sync with the visuals.

export const BPM = 105;
export const BEAT = 60 / BPM;
const STEP = BEAT / 4; // 16th note

export type Sfx =
  | "whoosh"
  | "shutter"
  | "slam"
  | "boom"
  | "brake"
  | "honk"
  | "whistle"
  | "thud"
  | "splash"
  | "scratch"
  | "riser"
  | "plane"
  | "crash"
  | "punch"
  | "clink"
  | "gulp"
  | "chant"
  | "cheer"
  | "bell"
  | "slurp"
  | "engine"
  | "groan"
  | "snore";

export interface Cue {
  t: number; // intro seconds
  sfx: Sfx;
}

/** Music arrangement by beat ranges (see timeline). */
export interface Arrangement {
  introEnd: number; // beat when the full groove starts
  breakStart: number; // freeze-frame: groove stops
  breakEnd: number;
  finaleStart: number;
  end: number;
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// two-bar funk bass line (16 steps per bar), MIDI notes, 0 = rest
const E1 = 28, G1 = 31, A1 = 33, B1 = 35, D2 = 38, E2 = 40;
const BASS: number[] = [
  E1, 0, 0, E2, 0, E1, 0, G1, A1, 0, 0, A1, 0, B1, D2, 0,
  E1, 0, 0, E2, 0, E1, 0, 0, D2, 0, B1, 0, A1, 0, G1, 0,
];
const KICK = [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0];
const SNARE = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0];
const HAT = [1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0];

export class IntroAudio {
  readonly ctx: AudioContext;
  private master: GainNode;
  private bus: GainNode; // music
  private sfxBus: GainNode;
  private noise: AudioBuffer;
  private offset = 0; // ctx time = intro time + offset
  private started = false;
  private nextStep = 0; // next 16th step index to schedule
  private cueIdx = 0;
  private sources: AudioScheduledSourceNode[] = [];

  constructor(private cues: Cue[], private arr: Arrangement) {
    this.ctx = new AudioContext();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.32;
    this.master.connect(comp).connect(this.ctx.destination);
    this.bus = this.ctx.createGain();
    this.bus.connect(this.master);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.8;
    this.sfxBus.connect(this.master);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.cues.sort((a, b) => a.t - b.t);
  }

  get running(): boolean {
    return this.ctx.state === "running";
  }

  resume(): void {
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  /** Called every frame with the intro clock (seconds). */
  update(t: number): void {
    if (this.ctx.state !== "running") return;
    if (!this.started) {
      this.started = true;
      this.offset = this.ctx.currentTime - t + 0.05;
      this.nextStep = Math.ceil(t / STEP);
      while (this.cueIdx < this.cues.length && this.cues[this.cueIdx].t < t) this.cueIdx++;
    }
    const horizon = this.ctx.currentTime + 0.2 - this.offset; // schedule up to this intro time
    while (this.nextStep * STEP < horizon) {
      this.scheduleStep(this.nextStep, this.nextStep * STEP + this.offset);
      this.nextStep++;
    }
    while (this.cueIdx < this.cues.length && this.cues[this.cueIdx].t < horizon) {
      const c = this.cues[this.cueIdx++];
      this.playSfx(c.sfx, Math.max(this.ctx.currentTime, c.t + this.offset));
    }
  }

  /** Fade out and close. */
  async stop(fade = 0.4): Promise<void> {
    const now = this.ctx.currentTime;
    try {
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(0, now + fade);
    } catch {
      /* closed */
    }
    await new Promise((r) => setTimeout(r, fade * 1000 + 50));
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources = [];
    if (this.ctx.state !== "closed") await this.ctx.close().catch(() => undefined);
  }

  // ------------------------------------------------------------ music

  private scheduleStep(step: number, when: number): void {
    const beat = step / 4;
    const a = this.arr;
    if (beat >= a.end) return;
    const s16 = step % 16;
    const bar32 = step % 32;
    const swing = s16 % 2 === 1 ? STEP * 0.18 : 0;
    const w = when + swing;

    if (beat < a.introEnd) {
      // intro: pad + hats coming in, kick on the last bar
      if (s16 === 0 && step % 32 === 0) this.pad(when, BEAT * 8, 0.05 + 0.05 * (beat / a.introEnd));
      if (beat >= 4 && HAT[s16]) this.hat(w, 0.25 * (beat / a.introEnd));
      if (beat >= a.introEnd - 4 && (s16 === 0 || s16 === 8)) this.kick(when, 0.6);
      return;
    }
    if (beat >= a.breakStart && beat < a.breakEnd) {
      // freeze-frame break: a held stab and ticking hats
      if (beat < a.breakStart + 0.01) return;
      if (s16 % 4 === 0 && beat > a.breakStart + 1) this.hat(w, 0.12);
      if (beat >= a.breakEnd - 1 && s16 % 2 === 0) this.snare(when, 0.25 + (beat - a.breakEnd + 1) * 0.4);
      return;
    }
    const finale = beat >= a.finaleStart;
    const hype = beat >= a.breakEnd && !finale;
    if (finale) {
      // half-time outro
      if (step % 32 === 0) this.pad(when, BEAT * 8, 0.09);
      if (s16 === 0) this.kick(when, 1);
      if (s16 === 8 && beat < a.end - 4) this.snare(when, 0.8);
      if (s16 % 4 === 2 && beat < a.end - 4) this.hat(w, 0.25);
      if (s16 === 0 && beat < a.end - 4) this.bass(when, E1, BEAT * 1.5);
      return;
    }
    if (KICK[s16]) this.kick(when, 1);
    if (SNARE[s16]) this.snare(when, 0.9);
    if (HAT[s16]) this.hat(w, s16 === 14 ? 0.5 : 0.32, s16 === 14 ? 0.18 : 0.04);
    if (hype && s16 === 15) this.snare(w, 0.25);
    const n = BASS[bar32];
    if (n) this.bass(w, n, STEP * 1.6);
    if (hype && (s16 === 6 || s16 === 14)) this.stab(w, 0.18);
    if (!hype && step % 64 === 60) this.stab(w, 0.14);
  }

  private env(g: GainNode, when: number, peak: number, attack: number, decay: number): void {
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
  }

  private osc(type: OscillatorType, f: number, when: number, dur: number, out: AudioNode): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, when);
    o.connect(out);
    o.start(when);
    o.stop(when + dur + 0.05);
    this.track(o);
    return o;
  }

  private noiseSrc(when: number, dur: number, out: AudioNode): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.connect(out);
    s.start(when, Math.random() * 1.5);
    s.stop(when + dur + 0.05);
    this.track(s);
    return s;
  }

  private track(s: AudioScheduledSourceNode): void {
    this.sources.push(s);
    s.onended = () => {
      const i = this.sources.indexOf(s);
      if (i >= 0) this.sources.splice(i, 1);
    };
  }

  private gain(out: AudioNode = this.bus): GainNode {
    const g = this.ctx.createGain();
    g.connect(out);
    return g;
  }

  private filter(type: BiquadFilterType, f: number, q = 1, out: AudioNode = this.bus): BiquadFilterNode {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(out);
    return b;
  }

  kick(when: number, vol: number): void {
    const g = this.gain();
    this.env(g, when, 0.9 * vol, 0.002, 0.32);
    const o = this.osc("sine", 140, when, 0.4, g);
    o.frequency.exponentialRampToValueAtTime(42, when + 0.12);
    const c = this.gain();
    this.env(c, when, 0.25 * vol, 0.001, 0.02);
    this.noiseSrc(when, 0.03, this.filter("highpass", 2000, 1, c));
  }

  snare(when: number, vol: number): void {
    const g = this.gain();
    this.env(g, when, 0.45 * vol, 0.002, 0.18);
    this.noiseSrc(when, 0.25, this.filter("bandpass", 1900, 0.7, g));
    const t = this.gain();
    this.env(t, when, 0.3 * vol, 0.002, 0.08);
    const o = this.osc("triangle", 220, when, 0.12, t);
    o.frequency.exponentialRampToValueAtTime(160, when + 0.08);
  }

  hat(when: number, vol: number, decay = 0.04): void {
    const g = this.gain();
    this.env(g, when, 0.22 * vol, 0.001, decay);
    this.noiseSrc(when, decay + 0.05, this.filter("highpass", 7500, 0.8, g));
  }

  bass(when: number, note: number, dur: number): void {
    const g = this.gain();
    this.env(g, when, 0.4, 0.005, dur);
    const lp = this.filter("lowpass", 900, 6, g);
    lp.frequency.setValueAtTime(1100, when);
    lp.frequency.exponentialRampToValueAtTime(220, when + dur);
    this.osc("sawtooth", midi(note), when, dur + 0.05, lp);
    this.osc("square", midi(note) / 2, when, dur + 0.05, lp);
  }

  stab(when: number, vol: number): void {
    // Em9 brass-ish stab
    const g = this.gain();
    this.env(g, when, vol, 0.01, 0.22);
    const lp = this.filter("lowpass", 3000, 2, g);
    lp.frequency.setValueAtTime(3500, when);
    lp.frequency.exponentialRampToValueAtTime(700, when + 0.25);
    for (const n of [52, 55, 59, 62, 66]) {
      this.osc("sawtooth", midi(n) * 1.003, when, 0.3, lp);
      this.osc("sawtooth", midi(n) * 0.997, when, 0.3, lp);
    }
  }

  pad(when: number, dur: number, vol: number): void {
    const g = this.gain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    const lp = this.filter("lowpass", 600, 1, g);
    lp.frequency.setValueAtTime(400, when);
    lp.frequency.linearRampToValueAtTime(1600, when + dur * 0.8);
    for (const n of [40, 47, 52, 55, 59, 62]) {
      this.osc("sawtooth", midi(n) * 1.004, when, dur, lp);
      this.osc("sawtooth", midi(n) * 0.996, when, dur, lp);
    }
  }

  // ------------------------------------------------------------ sound effects

  playSfx(kind: Sfx, when: number): void {
    const out = this.sfxBus;
    switch (kind) {
      case "whoosh": {
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when - 0.25);
        g.gain.exponentialRampToValueAtTime(0.5, when - 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.15);
        const bp = this.filter("bandpass", 500, 2.5, g);
        bp.frequency.setValueAtTime(400, when - 0.25);
        bp.frequency.exponentialRampToValueAtTime(4500, when + 0.1);
        this.noiseSrc(when - 0.25, 0.45, bp);
        break;
      }
      case "shutter": {
        for (const [dt, f] of [
          [0, 3500],
          [0.07, 2200],
        ] as const) {
          const g = this.gain(out);
          this.env(g, when + dt, 0.8, 0.001, 0.035);
          this.noiseSrc(when + dt, 0.06, this.filter("bandpass", f, 1.5, g));
        }
        break;
      }
      case "slam": {
        const g = this.gain(out);
        this.env(g, when, 0.9, 0.003, 0.5);
        const o = this.osc("sine", 160, when, 0.6, g);
        o.frequency.exponentialRampToValueAtTime(38, when + 0.3);
        const n = this.gain(out);
        this.env(n, when, 0.5, 0.001, 0.12);
        this.noiseSrc(when, 0.15, this.filter("lowpass", 1800, 1, n));
        break;
      }
      case "boom": {
        const g = this.gain(out);
        this.env(g, when, 1, 0.005, 2.2);
        const o = this.osc("sine", 90, when, 2.4, g);
        o.frequency.exponentialRampToValueAtTime(30, when + 1.5);
        this.stab(when, 0.3);
        this.playSfx("crash", when);
        break;
      }
      case "crash": {
        const g = this.gain(out);
        this.env(g, when, 0.35, 0.002, 1.6);
        this.noiseSrc(when, 1.8, this.filter("highpass", 4000, 0.5, g));
        break;
      }
      case "brake": {
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.22, when + 0.05);
        g.gain.setValueAtTime(0.22, when + 0.7);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.95);
        const bp = this.filter("bandpass", 1400, 8, g);
        const o = this.osc("sawtooth", 1250, when, 1, bp);
        const lfo = this.osc("sine", 23, when, 1, this.gain());
        const lg = this.ctx.createGain();
        lg.gain.value = 90;
        lfo.disconnect();
        lfo.connect(lg).connect(o.frequency);
        o.frequency.linearRampToValueAtTime(950, when + 0.9);
        const n = this.gain(out);
        this.env(n, when, 0.2, 0.02, 0.8);
        this.noiseSrc(when, 0.9, this.filter("bandpass", 2500, 1, n));
        break;
      }
      case "honk": {
        for (const [dt, len] of [
          [0, 0.18],
          [0.26, 0.45],
        ]) {
          const g = this.gain(out);
          g.gain.setValueAtTime(0.0001, when + dt);
          g.gain.exponentialRampToValueAtTime(0.16, when + dt + 0.01);
          g.gain.setValueAtTime(0.16, when + dt + len);
          g.gain.exponentialRampToValueAtTime(0.0001, when + dt + len + 0.04);
          const lp = this.filter("lowpass", 1800, 1, g);
          this.osc("square", 392, when + dt, len + 0.05, lp);
          this.osc("square", 494, when + dt, len + 0.05, lp);
        }
        break;
      }
      case "whistle": {
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.18, when + 0.04);
        g.gain.setValueAtTime(0.18, when + 0.55);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.7);
        const o = this.osc("sine", 1700, when, 0.75, g);
        o.frequency.exponentialRampToValueAtTime(280, when + 0.65);
        const v = this.osc("sine", 9, when, 0.75, this.gain());
        const vg = this.ctx.createGain();
        vg.gain.value = 30;
        v.disconnect();
        v.connect(vg).connect(o.frequency);
        break;
      }
      case "thud": {
        const g = this.gain(out);
        this.env(g, when, 0.9, 0.002, 0.25);
        const o = this.osc("sine", 110, when, 0.3, g);
        o.frequency.exponentialRampToValueAtTime(45, when + 0.2);
        const n = this.gain(out);
        this.env(n, when, 0.4, 0.002, 0.2);
        this.noiseSrc(when, 0.25, this.filter("lowpass", 700, 1, n));
        break;
      }
      case "splash": {
        const g = this.gain(out);
        this.env(g, when, 0.6, 0.005, 0.5);
        const bp = this.filter("bandpass", 1200, 0.6, g);
        bp.frequency.setValueAtTime(2500, when);
        bp.frequency.exponentialRampToValueAtTime(400, when + 0.5);
        this.noiseSrc(when, 0.6, bp);
        break;
      }
      case "scratch": {
        // record scratch: fast back-and-forth filtered noise + pitch
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        const bp = this.filter("bandpass", 1000, 3, g);
        const pts = [0, 0.07, 0.13, 0.22, 0.3];
        pts.forEach((p, i) => {
          g.gain.exponentialRampToValueAtTime(i % 2 ? 0.05 : 0.6, when + p + 0.03);
          bp.frequency.exponentialRampToValueAtTime(i % 2 ? 500 : 2600, when + p + 0.05);
        });
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.4);
        this.noiseSrc(when, 0.45, bp);
        break;
      }
      case "riser": {
        const dur = BEAT * 4;
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.25, when + dur);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.05);
        const bp = this.filter("bandpass", 300, 3, g);
        bp.frequency.setValueAtTime(300, when);
        bp.frequency.exponentialRampToValueAtTime(6000, when + dur);
        this.noiseSrc(when, dur + 0.1, bp);
        break;
      }
      case "punch": {
        // cartoon thwack: low thump + bright slap
        const g = this.gain(out);
        this.env(g, when, 0.9, 0.002, 0.16);
        const o = this.osc("sine", 190, when, 0.2, g);
        o.frequency.exponentialRampToValueAtTime(55, when + 0.12);
        const n = this.gain(out);
        this.env(n, when, 0.7, 0.001, 0.06);
        this.noiseSrc(when, 0.08, this.filter("bandpass", 1600, 1.2, n));
        break;
      }
      case "clink": {
        for (const [f, d] of [
          [2350, 0],
          [3120, 0.004],
          [4410, 0.01],
        ]) {
          const g = this.gain(out);
          this.env(g, when + d, 0.12, 0.001, 0.35);
          this.osc("sine", f, when + d, 0.4, g);
        }
        break;
      }
      case "gulp": {
        const g = this.gain(out);
        this.env(g, when, 0.5, 0.005, 0.12);
        const o = this.osc("sine", 320, when, 0.15, g);
        o.frequency.exponentialRampToValueAtTime(110, when + 0.12);
        break;
      }
      case "chant": {
        // a crowd shouting "JUO!": detuned voices through two vowel formants
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.35, when + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.32);
        const f1 = this.filter("bandpass", 380, 4, g);
        const f2 = this.filter("bandpass", 850, 5, g);
        f1.frequency.linearRampToValueAtTime(520, when + 0.25);
        const mix = this.ctx.createGain();
        mix.gain.value = 0.5;
        mix.connect(f1);
        mix.connect(f2);
        for (let i = 0; i < 8; i++) {
          const o = this.osc("sawtooth", 140 + ((i * 37) % 90), when, 0.34, mix);
          o.frequency.linearRampToValueAtTime(160 + ((i * 37) % 90), when + 0.15);
        }
        const j = this.gain(out);
        this.env(j, when, 0.2, 0.002, 0.04);
        this.noiseSrc(when, 0.06, this.filter("highpass", 3000, 1, j));
        break;
      }
      case "cheer": {
        const dur = 1.4;
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.3, when + 0.25);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        const bp = this.filter("bandpass", 1100, 0.8, g);
        for (let i = 0; i < 10; i++) {
          const o = this.osc("sawtooth", 220 + i * 23, when + i * 0.02, dur, bp);
          o.frequency.exponentialRampToValueAtTime(380 + i * 31, when + 0.5);
        }
        this.noiseSrc(when, dur, this.filter("bandpass", 2200, 0.5, g));
        break;
      }
      case "bell": {
        for (const d of [0, 0.32]) {
          for (const f of [820, 1290, 2010]) {
            const g = this.gain(out);
            this.env(g, when + d, 0.14, 0.001, 1.2);
            this.osc("sine", f, when + d, 1.3, g);
          }
        }
        break;
      }
      case "slurp": {
        for (const d of [0, 0.45, 0.9]) {
          const g = this.gain(out);
          this.env(g, when + d, 0.35, 0.02, 0.25);
          const bp = this.filter("bandpass", 700, 7, g);
          bp.frequency.setValueAtTime(600, when + d);
          bp.frequency.exponentialRampToValueAtTime(1900, when + d + 0.2);
          this.noiseSrc(when + d, 0.3, bp);
        }
        break;
      }
      case "engine": {
        const dur = BEAT * 4;
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.16, when + 0.1);
        g.gain.setValueAtTime(0.16, when + dur - 0.2);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        const lp = this.filter("lowpass", 900, 3, g);
        const o = this.osc("sawtooth", 62, when, dur, lp);
        o.frequency.linearRampToValueAtTime(118, when + dur);
        const o2 = this.osc("square", 31, when, dur, lp);
        o2.frequency.linearRampToValueAtTime(59, when + dur);
        break;
      }
      case "groan": {
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.25, when + 0.1);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.9);
        const f = this.filter("bandpass", 500, 3, g);
        const o = this.osc("sawtooth", 120, when, 0.95, f);
        o.frequency.linearRampToValueAtTime(82, when + 0.9);
        break;
      }
      case "snore": {
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.3, when + 0.25);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.7);
        this.noiseSrc(when, 0.75, this.filter("lowpass", 380, 6, g));
        this.osc("sawtooth", 55, when, 0.7, this.filter("lowpass", 300, 2, g));
        break;
      }
      case "plane": {
        const dur = BEAT * 11;
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.2, when + 1.5);
        g.gain.setValueAtTime(0.2, when + dur - 1.5);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        const lp = this.filter("lowpass", 500, 2, g);
        this.osc("sawtooth", 78, when, dur, lp);
        this.osc("sawtooth", 79.3, when, dur, lp);
        this.noiseSrc(when, dur, this.filter("lowpass", 350, 1, g));
        break;
      }
    }
  }
}
