// (intro2) The intro's sound: the score is the game's own procedural music (src/audio/songs.ts SongPlayer on the
// game's instrument bank: muzak for the sensible part of the holiday, après-ski schlager, the conga jenkka), plus a
// few synthesised one-shots (engine, brakes, siren, splash, thud...). It plays on the game's AudioContext, after
// the game's master gain (which is ducked to 0 on the title screen), with the player's volume settings applied.
// (intro3) The score is now the intro's own (src/intro/score.ts, notes on the bank's samples through a filter for
// the builds), and cues can be the game's own one-shots (src/audio/sfx.ts recipes: gunshots, punches, glass).
import { audio } from "../audio";
import { makeSong, SongPlayer, type GenreId, type Song } from "../audio/songs";
import type { Bank } from "../audio/bank";
import type { AudioSettings, Engine } from "../audio/engine";
import { playRecipe } from "../audio/sfx";
import type { Note, Sweep } from "./score";

/** (intro2) where the intro plays: the game's live context, or an offline one (src/intro/levels.ts measures the mix) */
export interface AudioEnv {
  ctx: BaseAudioContext;
  bank: Bank;
  dest: AudioNode;
  settings: AudioSettings;
  noise: AudioBuffer;
  /** (intro3) the game's sound engine (its one-shot recipes: gunshots, punches, glass...) */
  engine: Engine;
}

/** One-shots the music ducks under (seconds held at the dip, dip gain). */
const DUCK: Partial<Record<Sfx, [number, number]>> = {
  thud: [0.35, 0.5],
  splash: [0.6, 0.5],
  crunch: [0.25, 0.6],
  brake: [0.4, 0.65],
  shutter: [0.25, 0.6],
  snore: [0.8, 0.55],
  boom: [1.2, 0.6],
  siren: [0, 0.75], // held for the cue's length
  chime: [0.7, 0.6],
  rip: [0.2, 0.7],
  chirp: [0.3, 0.6],
};

export type Sfx =
  | "whoosh"
  | "brake"
  | "engine"
  | "siren"
  | "thud"
  | "splash"
  | "crunch"
  | "snore"
  | "shutter"
  | "bus"
  | "boom"
  | "wind"
  | "cheer"
  | "whoop"
  | "bark"
  | "bells"
  | "chime"
  | "rip"
  // (intro3) the jet: a passing roar (pitched on the score's A), the tyres, reverse thrust; and the game's own one-shots
  | "jet"
  | "reverse"
  | "chirp"
  | "game";

export interface Cue {
  t: number;
  sfx: Sfx;
  /** seconds (looping-ish sounds: engine, wind, siren) */
  dur?: number;
  vol?: number;
  /** (intro3) "game": the recipe name in src/audio/sfx.ts, its variant / pitch, and the music dip [hold s, gain] */
  name?: string;
  variant?: number;
  pitch?: number;
  duck?: [number, number];
}

/** A stretch of music: song `genre`/`seed` from `t0` to `t1` (intro seconds), starting `from` seconds into the song. */
export interface MusicSeg {
  t0: number;
  t1: number;
  genre: GenreId;
  seed: number;
  /** seconds into the song at t0, or "chorus" (the first chorus) */
  from: number | "chorus";
  vol?: number;
}

interface Playing {
  seg: MusicSeg;
  player: SongPlayer;
  gain: GainNode;
}

/** (intro3) score note level (the bank's samples are normalised hot; the mix sits near the game's venue music) */
const NOTE_GAIN = 0.5;

export class IntroAudio {
  private ctx: BaseAudioContext | null = null;
  private offline = false;
  private bank: Bank | null = null;
  private out: GainNode | null = null;
  private music: GainNode | null = null;
  private duck: GainNode | null = null;
  private sfx: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private offset = NaN; // ctx time = intro time + offset
  private cueIdx = 0;
  private playing: Playing[] = [];
  private songs = new Map<MusicSeg, Song>();
  private sources = new Set<AudioScheduledSourceNode>();
  private lastT = -1;
  private engine: Engine | null = null;
  private scoreIn: BiquadFilterNode | null = null;
  private noteIdx = 0;
  private sweepIdx = 0;
  private notes: Note[] = [];
  private sweeps: Sweep[] = [];
  /** debug: audio clock minus picture clock (s) at the last update, and how many times it re-anchored */
  drift = 0;
  anchors = 0;

  constructor(
    private cues: Cue[],
    private segs: MusicSeg[],
    env?: AudioEnv,
    score?: { notes: Note[]; sweeps: Sweep[] },
  ) {
    this.cues.sort((a, b) => a.t - b.t);
    const e = audio.e;
    if (!env) {
      if (!e || !audio.bank || !(e.ctx instanceof AudioContext)) return; // no sound yet (never happens after the Play click)
      env = { ctx: e.ctx, bank: audio.bank, dest: e.limiter, settings: e.settings, noise: e.white, engine: e };
    } else this.offline = true;
    const ctx = env.ctx;
    this.ctx = ctx;
    this.bank = env.bank;
    const s = env.settings;
    // after the game's master (ducked on the title screen): apply master / music / sfx volumes ourselves
    // (the same factors as src/audio/engine.ts applySettings)
    this.out = ctx.createGain();
    this.out.gain.value = s.muted ? 0 : s.master * 0.8;
    this.out.connect(env.dest);
    this.duck = ctx.createGain();
    this.duck.connect(this.out);
    this.music = ctx.createGain();
    this.music.gain.value = s.music * 0.9;
    this.music.connect(this.duck);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = s.sfx * 0.9;
    this.sfx.connect(this.out);
    this.noise = env.noise;
    this.engine = env.engine;
    // (intro3) the score's own bus: a low-pass for the builds, into the (ducked) music gain
    this.scoreIn = ctx.createBiquadFilter();
    this.scoreIn.type = "lowpass";
    this.scoreIn.Q.value = 0.9;
    this.scoreIn.frequency.value = 18000;
    this.scoreIn.connect(this.music);
    if (score) {
      this.notes = score.notes;
      this.sweeps = score.sweeps;
    }
    for (const seg of segs) this.songs.set(seg, makeSong(seg.genre, seg.seed));
  }

  get running(): boolean {
    return !!this.ctx && (this.offline || this.ctx.state === "running");
  }

  /** Synthesise the instrument samples the score needs before the intro starts (no hitch on the first note). */
  warm(): void {
    const bank = this.bank;
    if (!bank) return;
    for (const s of this.songs.values()) for (const id of [s.lead, s.chord, s.bass, s.pad]) bank.get(id);
    for (const id of new Set(this.notes.map((n) => n.id))) bank.get(id);
  }

  /** Every frame with the intro clock T (seconds). */
  update(T: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.running) return;
    const now = ctx.currentTime;
    // re-anchor when the visuals and the audio clock drift apart (slow frames, a hidden tab)
    this.drift = Number.isFinite(this.offset) ? now - (T + this.offset) : 0;
    if (!Number.isFinite(this.offset) || Math.abs(now - (T + this.offset)) > 0.25) {
      this.anchors++;
      this.offset = now - T + 0.05;
      if (this.lastT < 0) {
        while (this.cueIdx < this.cues.length && this.cues[this.cueIdx].t < T - 0.05) this.cueIdx++;
        while (this.noteIdx < this.notes.length && this.notes[this.noteIdx].t < T - 0.03) this.noteIdx++;
        let f = 18000;
        while (this.sweepIdx < this.sweeps.length && this.sweeps[this.sweepIdx].t < T) f = this.sweeps[this.sweepIdx++].f;
        this.scoreIn?.frequency.setValueAtTime(f, now);
      }
    }
    this.lastT = T;
    // music segments
    for (const seg of this.segs) {
      const on = this.playing.find((p) => p.seg === seg);
      if (!on && T >= seg.t0 - 0.05 && T < seg.t1 - 0.3) this.startSeg(seg, T);
    }
    for (const p of this.playing.slice()) {
      if (T >= p.seg.t1) this.endSeg(p, 0.12);
      else p.player.tick(now);
    }
    // (intro3) the score: notes and filter sweeps up to 0.2 s ahead
    while (this.noteIdx < this.notes.length && this.notes[this.noteIdx].t <= T + 0.2) {
      const n = this.notes[this.noteIdx++];
      if (n.t < T - 0.05) continue;
      this.playNote(n, Math.max(now, n.t + this.offset));
    }
    while (this.sweepIdx < this.sweeps.length && this.sweeps[this.sweepIdx].t <= T + 0.2) {
      const w = this.sweeps[this.sweepIdx++];
      this.scoreIn!.frequency.setTargetAtTime(w.f, Math.max(now, w.t + this.offset), w.tc);
    }
    // one-shots up to 0.15 s ahead
    while (this.cueIdx < this.cues.length && this.cues[this.cueIdx].t <= T + 0.15) {
      const c = this.cues[this.cueIdx++];
      if (c.t < T - 0.3) continue; // missed (seek)
      this.play(c, Math.max(now, c.t + this.offset));
    }
  }

  private playNote(n: Note, when: number): void {
    const ctx = this.ctx!,
      smp = this.bank!.get(n.id);
    const src = ctx.createBufferSource();
    src.buffer = smp.buf;
    const rate = n.midi < 0 ? 1 : Math.pow(2, (n.midi - smp.base) / 12);
    if (rate !== 1) src.playbackRate.value = rate;
    if (smp.loop) {
      src.loop = true;
      src.loopStart = smp.loop[0];
      src.loopEnd = smp.loop[1];
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(n.vel * NOTE_GAIN, when);
    const end = when + n.len;
    g.gain.setTargetAtTime(0, end, Math.max(0.02, smp.rel));
    src.connect(g).connect(this.scoreIn!);
    src.start(when);
    const natural = when + (smp.buf.duration - 0.001) / rate;
    src.stop(smp.loop ? end + smp.rel * 6 + 0.05 : Math.min(natural, end + smp.rel * 6 + 0.05));
    this.track(src);
    const prev = src.onended;
    src.onended = (ev) => {
      prev?.call(src, ev);
      g.disconnect();
    };
  }

  private startSeg(seg: MusicSeg, T: number): void {
    const ctx = this.ctx!,
      bank = this.bank!;
    const song = this.songs.get(seg)!;
    const player = new SongPlayer(ctx, bank);
    const gain = ctx.createGain();
    gain.gain.value = seg.vol ?? 1;
    player.out.connect(gain).connect(this.music!);
    let from = typeof seg.from === "number" ? seg.from : 0;
    if (seg.from === "chorus") {
      const ch = song.sections.find((s) => s.kind === "chorus");
      from = ch ? ch.at * song.barLen : 0;
    }
    // bar 0 of the song sits `from` seconds before the segment start (joins mid-song like the game's venues do)
    const t0 = ctx.currentTime + (seg.t0 - T) - from;
    player.start(song, t0, 0.02);
    player.tick(ctx.currentTime);
    this.playing.push({ seg, player, gain });
  }

  private endSeg(p: Playing, fade: number): void {
    const ctx = this.ctx!;
    p.player.stop(fade);
    const g = p.gain;
    g.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
    setTimeout(() => g.disconnect(), (fade + 0.6) * 1000);
    this.playing.splice(this.playing.indexOf(p), 1);
  }

  /**
   * (intro2) The intro time the audio is at (what is being heard now), or null before it is anchored / when not
   * running. The picture follows it gently, so the conga's kicks stay on the jenkka's beats even when the frame
   * clock and the audio clock drift apart.
   */
  heardT(): number | null {
    const ctx = this.ctx;
    if (!ctx || !this.running || this.offline || !Number.isFinite(this.offset)) return null;
    return ctx.currentTime - this.offset;
  }

  /** Fade everything out and let go of the nodes. */
  stop(fade = 0.3): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const p of this.playing.slice()) this.endSeg(p, fade);
    const out = this.out!;
    out.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
    const srcs = [...this.sources];
    setTimeout(
      () => {
        for (const s of srcs) {
          try {
            s.stop();
          } catch {
            /* already stopped */
          }
        }
        out.disconnect();
      },
      (fade + 0.8) * 1000,
    );
    this.ctx = null;
  }

  // ------------------------------------------------------------ one-shots (synthesised)

  private play(c: Cue, when: number): void {
    const out = this.sfx!;
    const v = c.vol ?? 1;
    const dur = c.dur ?? 1;
    const dk = c.duck ?? DUCK[c.sfx];
    if (dk && this.duck) {
      // the score steps back for the hits (a quick dip, a slower recovery)
      const g = this.duck.gain,
        hold = dk[0] || dur;
      g.setTargetAtTime(dk[1], Math.max(this.ctx!.currentTime, when - 0.04), 0.025);
      g.setTargetAtTime(1, when + hold, 0.22);
    }
    switch (c.sfx) {
      case "game": {
        if (this.engine && c.name) playRecipe(this.engine, c.name, when, out, { gain: v, pitch: c.pitch ?? 1, variant: c.variant ?? 0 });
        break;
      }
      case "jet": {
        // a jet passing low: the fan whine (on the score's A), a broadband roar, a Doppler drop at the pass
        const pass = when + dur * 0.62;
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.6 * v, pass);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        const lp = this.filter("lowpass", 900, 0.7, g);
        lp.frequency.setValueAtTime(700, when);
        lp.frequency.exponentialRampToValueAtTime(3200, pass);
        lp.frequency.exponentialRampToValueAtTime(500, when + dur);
        this.noiseSrc(when, dur, lp);
        const w = this.gain(out);
        w.gain.setValueAtTime(0.0001, when);
        w.gain.exponentialRampToValueAtTime(0.06 * v, pass);
        w.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        for (const [f, k] of [
          [880, 1],
          [1760, 0.5],
          [220, 2],
        ] as const) {
          const o = this.osc(k === 2 ? "sawtooth" : "sine", f * 1.04, when, dur, k === 2 ? this.filter("lowpass", 500, 1, w) : w);
          o.frequency.setValueAtTime(f * 1.04, pass - 0.1);
          o.frequency.exponentialRampToValueAtTime(f * 0.94, pass + 0.25);
        }
        break;
      }
      case "reverse": {
        // reverse thrust: a deep roar swelling and dying away
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.5 * v, when + dur * 0.35);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        this.noiseSrc(when, dur, this.filter("lowpass", 650, 0.8, g));
        this.osc("sawtooth", 55, when, dur, this.filter("lowpass", 240, 1.5, g));
        break;
      }
      case "chirp": {
        // tyres spinning up on touchdown (two quick squeals and a thump)
        for (let k = 0; k < 2; k++) {
          const g = this.gain(out);
          this.env(g, when + k * 0.09, 0.14 * v, 0.004, 0.12);
          this.noiseSrc(when + k * 0.09, 0.16, this.filter("bandpass", 2400 - k * 500, 4, g));
        }
        const t = this.gain(out);
        this.env(t, when, 0.5 * v, 0.003, 0.25);
        const o = this.osc("sine", 90, when, 0.3, t);
        o.frequency.exponentialRampToValueAtTime(40, when + 0.2);
        break;
      }
      case "whoosh": {
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.35 * v, when + dur * 0.6);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        const bp = this.filter("bandpass", 400, 1.5, g);
        bp.frequency.setValueAtTime(300, when);
        bp.frequency.exponentialRampToValueAtTime(2400, when + dur * 0.6);
        bp.frequency.exponentialRampToValueAtTime(600, when + dur);
        this.noiseSrc(when, dur, bp);
        break;
      }
      case "bus": {
        // diesel coach passing: low rumble with a Doppler drop
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.3 * v, when + dur * 0.75);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        const lp = this.filter("lowpass", 420, 1.5, g);
        const o = this.osc("sawtooth", 52, when, dur, lp);
        o.frequency.setValueAtTime(56, when + dur * 0.72);
        o.frequency.exponentialRampToValueAtTime(44, when + dur * 0.85);
        this.noiseSrc(when, dur, this.filter("lowpass", 900, 0.7, g));
        break;
      }
      case "engine": {
        // two-stroke snowmobile: buzzy, rising
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.13 * v, when + 0.15);
        g.gain.setValueAtTime(0.13 * v, when + dur - 0.25);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        const lp = this.filter("lowpass", 1400, 2, g);
        const o = this.osc("sawtooth", 95, when, dur, lp);
        o.frequency.linearRampToValueAtTime(130, when + dur);
        const o2 = this.osc("square", 47, when, dur, lp);
        o2.frequency.linearRampToValueAtTime(65, when + dur);
        break;
      }
      case "siren": {
        // Finnish two-tone (hi-lo), ~0.9 s per pair
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.09 * v, when + 0.1);
        g.gain.setValueAtTime(0.09 * v, when + dur - 0.2);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        const o = this.osc("square", 660, when, dur, this.filter("lowpass", 2200, 1, g));
        for (let k = 0; k * 0.45 < dur; k++) o.frequency.setValueAtTime(k % 2 ? 494 : 660, when + k * 0.45);
        break;
      }
      case "whoop": {
        const g = this.gain(out);
        this.env(g, when, 0.1 * v, 0.02, 0.5);
        const o = this.osc("square", 400, when, 0.55, this.filter("lowpass", 2000, 1, g));
        o.frequency.exponentialRampToValueAtTime(900, when + 0.25);
        o.frequency.exponentialRampToValueAtTime(500, when + 0.5);
        break;
      }
      case "brake": {
        const g = this.gain(out);
        this.env(g, when, 0.25 * v, 0.03, 0.6);
        this.noiseSrc(when, 0.8, this.filter("bandpass", 1800, 0.8, g)); // skis / tracks scrubbing on packed snow
        break;
      }
      case "crunch": {
        for (let k = 0; k < 3; k++) {
          const g = this.gain(out);
          this.env(g, when + k * 0.05, 0.3 * v, 0.002, 0.08);
          this.noiseSrc(when + k * 0.05, 0.12, this.filter("bandpass", 900 + k * 500, 1.2, g));
        }
        break;
      }
      case "thud": {
        const g = this.gain(out);
        this.env(g, when, 0.8 * v, 0.002, 0.25);
        const o = this.osc("sine", 110, when, 0.3, g);
        o.frequency.exponentialRampToValueAtTime(45, when + 0.2);
        const n = this.gain(out);
        this.env(n, when, 0.45 * v, 0.002, 0.3);
        this.noiseSrc(when, 0.35, this.filter("lowpass", 1100, 1, n));
        break;
      }
      case "splash": {
        const g = this.gain(out);
        this.env(g, when, 0.36 * v, 0.005, 0.7); // (intro2) level-matched to the game's own splash (+4 dB: it is the gag)
        const bp = this.filter("bandpass", 1200, 0.6, g);
        bp.frequency.setValueAtTime(2600, when);
        bp.frequency.exponentialRampToValueAtTime(380, when + 0.6);
        this.noiseSrc(when, 0.8, bp);
        const o = this.osc("sine", 300, when, 0.2, this.gain(g));
        o.frequency.exponentialRampToValueAtTime(90, when + 0.15);
        break;
      }
      case "snore": {
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.25 * v, when + 0.35);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.9);
        this.noiseSrc(when, 0.95, this.filter("lowpass", 380, 6, g));
        this.osc("sawtooth", 52, when, 0.9, this.filter("lowpass", 300, 2, g));
        break;
      }
      case "shutter": {
        for (const [dt, f] of [
          [0, 3500],
          [0.07, 2200],
        ] as const) {
          const g = this.gain(out);
          this.env(g, when + dt, 0.6 * v, 0.001, 0.035);
          this.noiseSrc(when + dt, 0.06, this.filter("bandpass", f, 1.5, g));
        }
        break;
      }
      case "boom": {
        // the title hit: low sine drop + a soft cymbal
        const g = this.gain(out);
        this.env(g, when, 0.8 * v, 0.005, 2.4);
        const o = this.osc("sine", 82, when, 2.6, g);
        o.frequency.exponentialRampToValueAtTime(34, when + 1.6);
        const n = this.gain(out);
        this.env(n, when, 0.16 * v, 0.003, 2.2);
        this.noiseSrc(when, 2.4, this.filter("highpass", 5000, 0.5, n));
        break;
      }
      case "wind": {
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.12 * v, when + 0.6);
        g.gain.setValueAtTime(0.12 * v, when + dur - 0.6);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        const bp = this.filter("bandpass", 500, 0.8, g);
        bp.frequency.setValueAtTime(380, when);
        bp.frequency.linearRampToValueAtTime(700, when + dur * 0.5);
        bp.frequency.linearRampToValueAtTime(420, when + dur);
        this.noiseSrc(when, dur, bp);
        break;
      }
      case "bark": {
        // sled dogs: two quick yips (a falling saw through a throat-ish band)
        for (let k = 0; k < 2; k++) {
          const w = when + k * 0.17;
          const g = this.gain(out);
          this.env(g, w, 0.28 * v, 0.006, 0.12);
          const o = this.osc("sawtooth", 620 - k * 60, w, 0.14, this.filter("bandpass", 1100, 2.2, g));
          o.frequency.exponentialRampToValueAtTime(330, w + 0.11);
        }
        break;
      }
      case "bells": {
        // sleigh bells: little bright pings, in the reindeer's walking rhythm
        for (let k = 0; k * 0.16 < dur; k++) {
          const w = when + k * 0.16 + (k % 3) * 0.013;
          const g = this.gain(out);
          this.env(g, w, (0.05 + 0.03 * (k % 2)) * v, 0.002, 0.16);
          const f = k % 3 === 0 ? 2650 : k % 3 === 1 ? 3150 : 2900;
          this.osc("sine", f, w, 0.2, g);
          this.osc("sine", f * 1.51, w, 0.12, g);
        }
        break;
      }
      case "chime": {
        // the card sparkle: a quick rising arpeggio
        [1318.5, 1760, 2637].forEach((f, k) => {
          const g = this.gain(out);
          this.env(g, when + k * 0.07, 0.11 * v, 0.004, 0.7);
          this.osc("sine", f, when + k * 0.07, 0.8, g);
          this.osc("triangle", f * 2, when + k * 0.07, 0.3, this.gain(g)).frequency.setValueAtTime(f * 2, when + k * 0.07);
        });
        break;
      }
      case "rip": {
        // foil tearing
        const g = this.gain(out);
        this.env(g, when, 0.32 * v, 0.004, 0.2);
        const bp = this.filter("bandpass", 1800, 1.4, g);
        bp.frequency.setValueAtTime(1500, when);
        bp.frequency.exponentialRampToValueAtTime(4200, when + 0.18);
        this.noiseSrc(when, 0.24, bp);
        break;
      }
      case "cheer": {
        const g = this.gain(out);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.07 * v, when + 0.25); // (intro2) near the game's crowd cheer level
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        const bp = this.filter("bandpass", 1100, 0.8, g);
        for (let i = 0; i < 8; i++) {
          const o = this.osc("sawtooth", 220 + i * 23, when + i * 0.02, dur, bp);
          o.frequency.exponentialRampToValueAtTime(330 + i * 31, when + 0.5);
        }
        this.noiseSrc(when, dur, this.filter("bandpass", 2200, 0.5, g));
        break;
      }
    }
  }

  private env(g: GainNode, when: number, peak: number, attack: number, decay: number): void {
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
  }
  private osc(type: OscillatorType, f: number, when: number, dur: number, out: AudioNode): OscillatorNode {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, when);
    o.connect(out);
    o.start(when);
    o.stop(when + dur + 0.05);
    this.track(o);
    return o;
  }
  private noiseSrc(when: number, dur: number, out: AudioNode): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.connect(out);
    s.start(when, Math.random() * 1.5);
    s.stop(when + dur + 0.05);
    this.track(s);
    return s;
  }
  private track(s: AudioScheduledSourceNode): void {
    this.sources.add(s);
    s.onended = () => this.sources.delete(s);
  }
  private gain(out: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.connect(out);
    return g;
  }
  private filter(type: BiquadFilterType, f: number, q: number, out: AudioNode): BiquadFilterNode {
    const b = this.ctx!.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(out);
    return b;
  }
}
