/**
 * Procedural indoor soundtrack (Web Audio, all original): a tiny 16-step sequencer with synthesized
 * drums, bass, chords and a lead, in a few styles (après schlager, humppa, techno, eurodance, tango,
 * jazz, lounge, muzak, "Lapland metal"), plus one-shot effects (löyly hiss, splash, flush, bell).
 */

export interface Style {
  name: string;
  bpm: number;
  swing?: number;
  /** semitone offsets of the chord roots, one per bar */
  prog: number[];
  minor?: boolean;
  kick: number[];
  snare: number[];
  hat: number[];
  /** bass pattern: step -> scale degree offset (semitones from root), -1 = rest */
  bass: number[];
  /** chord stab steps */
  stab: number[];
  wave: OscillatorType;
  lead?: boolean;
  dist?: boolean;
  vol: number;
}

const X = 1, _ = 0;
export const STYLES: Record<string, Style> = {
  schlager: {
    name: "Après-Ski Hits (Remastered in a Garage)", bpm: 124, prog: [0, 5, 7, 0], kick: [X, _, _, _, X, _, _, _, X, _, _, _, X, _, _, _], snare: [_, _, _, _, X, _, _, _, _, _, _, _, X, _, _, _],
    hat: [_, _, X, _, _, _, X, _, _, _, X, _, _, _, X, _], bass: [0, -1, -1, -1, 7, -1, -1, -1, 0, -1, -1, -1, 7, -1, -1, -1], stab: [2, 6, 10, 14], wave: "sawtooth", lead: true, vol: 0.9,
  },
  humppa: {
    name: "Humppa Classics Vol. 7", bpm: 168, prog: [0, 0, 7, 7, 5, 0, 7, 0], kick: [X, _, _, _, X, _, _, _, X, _, _, _, X, _, _, _], snare: [_, _, X, _, _, _, X, _, _, _, X, _, _, _, X, _],
    hat: [_, _, X, _, _, _, X, _, _, _, X, _, _, _, X, _], bass: [0, -1, -1, -1, 7, -1, -1, -1, 0, -1, -1, -1, 7, -1, -1, -1], stab: [2, 6, 10, 14], wave: "square", lead: true, vol: 0.8,
  },
  techno: {
    name: "Polar Night Techno (Extended Darkness Mix)", bpm: 128, prog: [0, 0, 3, -2], minor: true, kick: [X, _, _, _, X, _, _, _, X, _, _, _, X, _, _, _], snare: [_, _, _, _, X, _, _, _, _, _, _, _, X, _, _, _],
    hat: [_, _, X, _, _, _, X, _, _, _, X, _, _, _, X, X], bass: [-1, -1, 0, 0, -1, -1, 0, 12, -1, -1, 0, 0, -1, -1, 0, 3], stab: [3, 11], wave: "sawtooth", vol: 1,
  },
  eurodance: {
    name: "Eurodance 1997 (Reindeer Edition)", bpm: 140, prog: [0, -4, -7, -2], minor: true, kick: [X, _, _, _, X, _, _, _, X, _, _, _, X, _, _, _], snare: [_, _, _, _, X, _, _, _, _, _, _, _, X, _, _, _],
    hat: [_, _, X, _, _, _, X, _, _, _, X, _, _, _, X, _], bass: [-1, -1, 0, -1, -1, -1, 0, -1, -1, -1, 0, -1, -1, -1, 0, 12], stab: [0, 3, 6, 10, 12], wave: "sawtooth", lead: true, vol: 0.85,
  },
  tango: {
    name: "Finnish Tango Hour (Sad but Danceable)", bpm: 112, prog: [0, 0, 7, 7, 5, 5, 7, 0], minor: true, kick: [X, _, _, X, _, _, _, _, X, _, _, X, _, _, _, _], snare: [],
    hat: [], bass: [0, -1, -1, 7, -1, -1, 0, -1, 0, -1, -1, 7, -1, -1, 0, -1], stab: [0, 4, 8, 12], wave: "square", lead: true, vol: 0.75,
  },
  jazz: {
    name: "Cinnamon Bun Jazz Trio", bpm: 92, swing: 0.18, prog: [2, 7, 0, 0], kick: [X, _, _, _, _, _, _, _, X, _, _, _, _, _, _, _], snare: [],
    hat: [X, _, _, X, X, _, _, X, X, _, _, X, X, _, _, X], bass: [0, -1, -1, -1, 4, -1, -1, -1, 7, -1, -1, -1, 9, -1, -1, -1], stab: [0, 6, 10], wave: "sine", lead: true, vol: 0.7,
  },
  lounge: {
    name: "Hotel Lobby Muzak No. 9", bpm: 96, prog: [0, 9, 5, 7], kick: [X, _, _, _, _, _, _, _, X, _, X, _, _, _, _, _], snare: [_, _, _, _, X, _, _, _, _, _, _, _, X, _, _, _],
    hat: [X, _, X, _, X, _, X, _, X, _, X, _, X, _, X, _], bass: [0, -1, -1, 0, -1, -1, 7, -1, 0, -1, -1, 0, -1, -1, 7, -1], stab: [0, 8], wave: "triangle", vol: 0.6,
  },
  muzak: {
    name: "Supermarket Bossa (Aisle 4 Version)", bpm: 104, prog: [0, 5, 2, 7], kick: [X, _, _, X, _, _, _, _, X, _, _, X, _, _, _, _], snare: [_, _, _, _, _, _, X, _, _, _, _, _, _, _, X, _],
    hat: [X, X, X, X, X, X, X, X, X, X, X, X, X, X, X, X], bass: [0, -1, -1, 7, -1, -1, 0, -1, 0, -1, -1, 7, -1, -1, 0, -1], stab: [2, 5, 10, 13], wave: "triangle", lead: true, vol: 0.55,
  },
  metal: {
    name: "Lapland Metal: Hallelujah for Hard Snow", bpm: 150, prog: [0, 0, 3, 5, 0, 0, 7, 6], minor: true, kick: [X, _, X, _, X, _, X, _, X, _, X, _, X, _, X, _], snare: [_, _, _, _, X, _, _, _, _, _, _, _, X, _, _, _],
    hat: [X, _, X, _, X, _, X, _, X, _, X, _, X, _, X, _], bass: [0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 12, -1, 0, 0, 0, -1], stab: [0, 3, 6, 8, 11, 14], wave: "sawtooth", dist: true, vol: 0.8,
  },
  // live band at the arena (interiors/band.ts): louder, driving, guitar-ish distortion
  bandrock: {
    name: "Live: Lapland Schlager-Rock", bpm: 138, prog: [0, 5, 7, 5, 0, 5, 7, 7], kick: [X, _, _, _, X, _, X, _, X, _, _, _, X, _, X, _], snare: [_, _, _, _, X, _, _, _, _, _, _, _, X, _, _, X],
    hat: [X, _, X, _, X, _, X, _, X, _, X, _, X, _, X, _], bass: [0, -1, 0, -1, 0, -1, 7, -1, 0, -1, 0, -1, 12, -1, 7, -1], stab: [0, 3, 6, 8, 11, 14], wave: "sawtooth", lead: true, dist: true, vol: 1.15,
  },
  boogie: {
    name: "Live: Reindeer Boogie-Woogie", bpm: 150, swing: 0.15, prog: [0, 0, 5, 0, 7, 5, 0, 7], kick: [X, _, _, _, X, _, _, _, X, _, _, _, X, _, _, _], snare: [_, _, _, _, X, _, _, _, _, _, _, _, X, _, _, _],
    hat: [X, _, X, X, X, _, X, X, X, _, X, X, X, _, X, X], bass: [0, -1, 4, -1, 7, -1, 9, -1, 10, -1, 9, -1, 7, -1, 4, -1], stab: [2, 6, 10, 14], wave: "square", lead: true, vol: 1.05,
  },
};
export const JUKEBOX = ["schlager", "humppa", "eurodance", "tango", "metal", "jazz", "techno"];

const MAJ = [0, 2, 4, 5, 7, 9, 11];
const MIN = [0, 2, 3, 5, 7, 8, 10];

export class InteriorAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private shaper: WaveShaperNode | null = null;
  private timer = 0;
  private style: Style | null = null;
  private styleId = "";
  private step = 0;
  private next = 0;
  private lastKick = -10;
  private barCount = 0;
  private seed = 1;
  private ambience: AudioBufferSourceNode | null = null;
  enabled = true;

  private ensure(): AudioContext | null {
    if (!this.enabled) return null;
    if (this.ctx) return this.ctx;
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.32;
      this.master.connect(ctx.destination);
      this.music = ctx.createGain();
      this.music.gain.value = 0;
      this.music.connect(this.master);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.shaper = ctx.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) {
        const x = (i / 1023) * 2 - 1;
        curve[i] = Math.tanh(x * 6);
      }
      this.shaper.curve = curve;
      const sg = ctx.createGain();
      sg.gain.value = 0.25;
      this.shaper.connect(sg);
      sg.connect(this.music);
      return ctx;
    } catch {
      this.enabled = false;
      return null;
    }
  }

  get currentName(): string {
    return this.style?.name ?? "";
  }
  get currentId(): string {
    return this.styleId;
  }

  /** 0..1, 1 right on a kick. */
  beat(): number {
    if (!this.ctx || !this.style) return 0;
    const dt = this.ctx.currentTime - this.lastKick;
    return dt < 0 ? 0 : Math.max(0, 1 - dt * 5);
  }
  get bar(): number {
    return this.barCount + this.step / 16;
  }

  play(styleId: string, volume = 1): void {
    const ctx = this.ensure();
    if (!ctx || !this.music) return;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    this.stopAmbience();
    if (styleId === "sauna") {
      this.style = null;
      this.styleId = styleId;
      this.music.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
      this.startAmbience();
      return;
    }
    const st = STYLES[styleId] ?? STYLES.schlager;
    this.style = st;
    this.styleId = styleId;
    this.seed = (this.seed * 1103515245 + 12345) >>> 0;
    this.music.gain.cancelScheduledValues(ctx.currentTime);
    this.music.gain.setTargetAtTime(0.55 * st.vol * volume, ctx.currentTime, 0.3);
    if (!this.timer) {
      this.step = 0;
      this.barCount = 0;
      this.next = ctx.currentTime + 0.1;
      this.timer = window.setInterval(() => this.schedule(), 30);
    }
  }

  stop(): void {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    this.music.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
    this.stopAmbience();
    window.setTimeout(() => {
      if (this.music && this.music.gain.value < 0.02 && this.timer) {
        clearInterval(this.timer);
        this.timer = 0;
        this.style = null;
      }
    }, 900);
  }

  private startAmbience(): void {
    const ctx = this.ctx!;
    // crackling stove: filtered noise with random gain
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 2400;
    f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.value = 0.04;
    src.connect(f).connect(g).connect(this.master!);
    src.start();
    this.ambience = src;
  }
  private stopAmbience(): void {
    try {
      this.ambience?.stop();
    } catch {
      /* already stopped */
    }
    this.ambience = null;
  }

  private rnd(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private schedule(): void {
    const ctx = this.ctx;
    const st = this.style;
    if (!ctx || !st) return;
    const stepDur = 60 / st.bpm / 4;
    while (this.next < ctx.currentTime + 0.15) {
      const s = this.step;
      const t = this.next + (s % 2 ? (st.swing ?? 0) * stepDur : 0);
      const root = 45 + st.prog[this.barCount % st.prog.length]; // A2-based
      const scale = st.minor ? MIN : MAJ;
      if (st.kick[s]) {
        this.kick(t, st.dist ? 0.9 : 1);
        this.lastKick = t;
      }
      if (st.snare[s]) this.snare(t);
      if (st.hat[s]) this.hat(t, s % 4 === 2 ? 0.07 : 0.035);
      const bn = st.bass[s];
      if (bn !== undefined && bn >= 0) this.tone(t, this.midi(root - 12 + bn), stepDur * (st.dist ? 0.9 : 1.6), st.dist ? "sawtooth" : "triangle", 0.32, st.dist ? 600 : 900, !!st.dist);
      if (st.stab.includes(s)) {
        const third = st.minor ? 3 : 4;
        const chord = [0, third, 7, st.name.includes("Jazz") ? 10 + (st.minor ? 0 : 1) : 12];
        for (const c of chord) this.tone(t, this.midi(root + 12 + c), stepDur * (st.dist ? 1.8 : 1.2), st.wave, st.dist ? 0.1 : 0.06, st.dist ? 2400 : 2200, !!st.dist, st.wave === "square" ? 5 : 0);
      }
      if (st.lead && (s % 2 === 0) && this.rnd() < 0.55) {
        const deg = Math.floor(this.rnd() * 5) + (this.rnd() < 0.3 ? 5 : 0);
        const n = root + 24 + scale[deg % 7] + (deg >= 7 ? 12 : 0);
        this.tone(t, this.midi(n), stepDur * (1 + Math.floor(this.rnd() * 3)), st.wave === "sine" ? "sine" : "square", 0.05, 3000, false, 6);
      }
      this.next += stepDur;
      this.step = (s + 1) % 16;
      if (this.step === 0) this.barCount++;
    }
  }

  private midi(n: number): number {
    return 440 * Math.pow(2, (n - 69) / 12);
  }

  private tone(t: number, f: number, dur: number, wave: OscillatorType, vol: number, cutoff: number, dist: boolean, vibrato = 0): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = wave;
    o.frequency.value = f;
    if (vibrato) {
      const l = ctx.createOscillator();
      l.frequency.value = vibrato;
      const lg = ctx.createGain();
      lg.gain.value = f * 0.006;
      l.connect(lg).connect(o.frequency);
      l.start(t);
      l.stop(t + dur + 0.1);
    }
    const flt = ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(flt).connect(g).connect(dist && this.shaper ? this.shaper : this.music!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  private kick(t: number, vol: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.music!);
    o.start(t);
    o.stop(t + 0.32);
  }
  private noiseHit(t: number, dur: number, vol: number, type: BiquadFilterType, freq: number, dest?: AudioNode): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(dest ?? this.music!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
  private snare(t: number): void {
    this.noiseHit(t, 0.16, 0.35, "bandpass", 1800);
    this.tone(t, 190, 0.08, "triangle", 0.2, 1200, false);
  }
  private hat(t: number, dur: number): void {
    this.noiseHit(t, dur, 0.13, "highpass", 7500);
  }

  /** One-shot effects, independent of the music bus. */
  sfx(kind: "hiss" | "splash" | "flush" | "bell" | "knock" | "lift" | "door" | "scratch" | "crunch"): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const t = ctx.currentTime + 0.01;
    const m = this.master;
    switch (kind) {
      case "hiss": {
        // löyly: water on hot stones
        this.noiseHit(t, 2.2, 0.5, "highpass", 3000, m);
        this.noiseHit(t + 0.05, 1.4, 0.35, "bandpass", 900, m);
        break;
      }
      case "splash":
        this.noiseHit(t, 1.0, 0.7, "lowpass", 1400, m);
        this.noiseHit(t + 0.15, 0.8, 0.3, "bandpass", 500, m);
        break;
      case "flush":
        this.noiseHit(t, 2.5, 0.4, "lowpass", 900, m);
        break;
      case "bell": {
        for (const [f, v] of [[2093, 0.25], [4186, 0.08], [2637, 0.1]] as const) {
          const o = ctx.createOscillator();
          o.frequency.value = f;
          const g = ctx.createGain();
          g.gain.setValueAtTime(v, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
          o.connect(g).connect(m);
          o.start(t);
          o.stop(t + 1.7);
        }
        break;
      }
      case "knock":
        for (let i = 0; i < 3; i++) this.noiseHit(t + i * 0.18, 0.07, 0.6, "lowpass", 500, m);
        break;
      case "lift": {
        const o = ctx.createOscillator();
        o.frequency.value = 880;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.15, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
        o.connect(g).connect(m);
        o.start(t);
        o.stop(t + 0.6);
        break;
      }
      case "door":
        this.noiseHit(t, 0.25, 0.35, "lowpass", 300, m);
        break;
      case "scratch":
        this.noiseHit(t, 0.3, 0.4, "bandpass", 1200, m);
        break;
      case "crunch":
        this.noiseHit(t, 0.12, 0.3, "bandpass", 2500, m);
        this.noiseHit(t + 0.15, 0.12, 0.3, "bandpass", 2200, m);
        break;
    }
  }
}
