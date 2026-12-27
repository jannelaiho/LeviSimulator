import { clamp01 } from "../math.ts";

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
  muted: boolean;
}

const SETTINGS_KEY = "levisim.audio.v1";
export const DEFAULT_SETTINGS: AudioSettings = { master: 0.7, music: 0.6, sfx: 0.8, ambience: 0.8, muted: false };

export function loadSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<AudioSettings>;
      const n = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
      return {
        master: n(s.master, DEFAULT_SETTINGS.master),
        music: n(s.music, DEFAULT_SETTINGS.music),
        sfx: n(s.sfx, DEFAULT_SETTINGS.sfx),
        ambience: n(s.ambience, DEFAULT_SETTINGS.ambience),
        muted: !!s.muted,
      };
    }
  } catch {}
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: AudioSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {}
}

export class Smooth {
  private last = NaN;
  private missed = true;
  /** @param branch what the parameter shapes; writes to an unplugged branch are never used up, so they are left out */
  constructor(
    private ctx: BaseAudioContext,
    readonly param: AudioParam,
    private tc = 0.08,
    private branch: Fader | null = null,
    private eps = 0.002,
  ) {}
  set(v: number, tc = this.tc): void {
    if (this.branch) {
      if (!this.branch.plugged) {
        this.missed = true;
        return;
      }
      if (this.missed) {
        this.missed = false;
        this.now(v);
        return;
      }
    }
    const settles = v === 0 && this.last !== 0;
    if (!settles && Math.abs(v - this.last) <= this.eps * Math.max(1, Math.abs(v))) return;
    this.last = v;
    this.param.setTargetAtTime(v, this.ctx.currentTime, tc);
  }
  now(v: number): void {
    this.last = v;
    this.param.cancelScheduledValues(this.ctx.currentTime);
    this.param.setValueAtTime(v, this.ctx.currentTime);
  }
}

/** Unplugs a silent branch: browsers work out every sample of a branch whose gain is 0. */
export class Valve {
  open = false;
  private shutAt = 0;
  constructor(
    private from: AudioNode,
    private to: AudioNode | AudioParam,
    private linger: number,
  ) {}
  flow(on: boolean): void {
    if (on) {
      this.shutAt = 0;
      if (this.open) return;
      this.open = true;
      this.from.connect(this.to as AudioNode);
      return;
    }
    if (!this.open) return;
    const now = this.from.context.currentTime;
    if (this.shutAt === 0) this.shutAt = now + this.linger;
    else if (now >= this.shutAt) {
      this.open = false;
      this.from.disconnect(this.to as AudioNode);
    }
  }
}

const SETTLED_TCS = 10;

/**
 * The gain of a branch that is plugged in only while it is heard. `set` must be called every frame.
 * An unplugged source without a stop time never ends and would sound late, so what is fed by timed
 * notes sets `timed` and stays plugged in while the sound is off.
 */
export class Fader extends Smooth {
  private valve: Valve;
  private held = false;
  constructor(
    private e: Engine,
    g: GainNode,
    to: AudioNode | AudioParam,
    tc = 0.12,
    private timed = false,
  ) {
    super(e.ctx, g.gain, tc);
    this.valve = new Valve(g, to, tc * SETTLED_TCS);
  }
  get plugged(): boolean {
    return this.valve.open;
  }
  override set(v: number, tc?: number): void {
    if (this.e.resting && !this.timed) {
      this.valve.flow(false);
      this.held = true;
      return;
    }
    if (this.held) {
      this.held = false;
      this.now(v);
    } else super.set(v, tc);
    this.valve.flow(v !== 0);
  }
}

const REST_AFTER_S = 4;

export const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export { clamp01 };

const ECHO = { out: [2.2, 2.6], small: [0.6, 3.2], room: [1.0, 3], hall: [1.7, 2.6] } as const;
type Space = keyof typeof ECHO;
const SPACES = Object.keys(ECHO) as Space[];

export class Engine {
  readonly master: GainNode;
  readonly music: GainNode;
  readonly sfx: GainNode;
  readonly amb: GainNode;
  readonly ui: GainNode;
  /** follows the Music slider, past the drunk filter */
  readonly stage: GainNode;
  readonly post: GainNode;
  readonly reverbIn: GainNode;
  readonly pre: GainNode;
  readonly drunkLP: BiquadFilterNode;
  readonly sway: StereoPannerNode;
  readonly dry: GainNode;
  readonly wet: GainNode;
  readonly wobbleDepth: GainNode;
  readonly swayDepth: GainNode;
  readonly musicSend: GainNode;
  readonly sfxSend: GainNode;
  readonly limiter: DynamicsCompressorNode;
  readonly clip: WaveShaperNode;
  private conv: ConvolverNode;
  private convIn: GainNode;
  private reverbValve: Valve;
  private offSince = NaN;
  /** The sound has been off long enough to have faded out. */
  resting = false;
  private space: Space = "out";
  private echoes = new Map<Space, ConvolverNode>();
  private tailTimer: ReturnType<typeof setTimeout> | undefined;
  readonly white: AudioBuffer;
  readonly brown: AudioBuffer;
  private voices: number[] = [];
  private sharing: number[] = [];
  maxVoices = 24;
  settings: AudioSettings;
  private duck = 1;
  private masterS: Smooth;
  private busS: Smooth[];

  constructor(
    readonly ctx: BaseAudioContext,
    settings: AudioSettings = DEFAULT_SETTINGS,
  ) {
    this.settings = { ...settings };
    const c = ctx;
    this.limiter = c.createDynamicsCompressor();
    this.limiter.threshold.value = -10;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.2;
    this.clip = c.createWaveShaper();
    this.clip.curve = softClipCurve();
    this.limiter.connect(this.clip).connect(c.destination);
    this.master = c.createGain();
    this.master.gain.value = 0;
    this.master.connect(this.limiter);

    this.pre = c.createGain();
    this.drunkLP = c.createBiquadFilter();
    this.drunkLP.type = "lowpass";
    this.drunkLP.frequency.value = 20000;
    this.drunkLP.Q.value = 0.5;
    this.sway = c.createStereoPanner();
    this.dry = c.createGain();
    this.wet = c.createGain();
    this.wet.gain.value = 0;
    const wobble = c.createDelay(0.1);
    wobble.delayTime.value = 0.018;
    this.pre.connect(this.drunkLP).connect(this.sway);
    this.sway.connect(this.dry).connect(this.master);
    this.sway.connect(wobble).connect(this.wet);
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.37;
    this.wobbleDepth = c.createGain();
    this.wobbleDepth.gain.value = 0;
    lfo.connect(this.wobbleDepth).connect(wobble.delayTime);
    lfo.start();
    const lfo2 = c.createOscillator();
    lfo2.frequency.value = 0.11;
    this.swayDepth = c.createGain();
    this.swayDepth.gain.value = 0;
    lfo2.connect(this.swayDepth);
    lfo2.start();

    const bus = (to: AudioNode) => {
      const g = c.createGain();
      g.connect(to);
      return g;
    };
    this.music = bus(this.pre);
    this.sfx = bus(this.pre);
    this.amb = bus(this.pre);
    this.ui = bus(this.master);
    this.stage = bus(this.master);
    this.post = bus(this.master);

    const conv = this.echo("out");
    conv.connect(this.pre);
    this.conv = conv;
    this.reverbIn = c.createGain();
    this.convIn = c.createGain();
    this.convIn.connect(conv);
    this.reverbValve = new Valve(this.reverbIn, this.convIn, 0.1);
    this.musicSend = c.createGain();
    this.musicSend.gain.value = 0.05;
    this.music.connect(this.musicSend).connect(this.reverbIn);
    this.sfxSend = c.createGain();
    this.sfxSend.gain.value = 0.08;
    this.sfx.connect(this.sfxSend).connect(this.reverbIn);

    this.white = noiseBuffer(c, 4, "white");
    this.brown = noiseBuffer(c, 4, "brown");
    this.masterS = new Smooth(c, this.master.gain, 0.25);
    this.busS = [this.music, this.sfx, this.amb, this.ui, this.stage].map((g) => new Smooth(c, g.gain, 0.05));
    this.applySettings();
  }

  applySettings(): void {
    const s = this.settings;
    this.busS[0].set(s.music * 0.9);
    this.busS[1].set(s.sfx);
    this.busS[2].set(s.ambience);
    this.busS[3].set(s.sfx * 0.8);
    this.busS[4].set(s.music);
    this.setDuck(this.duck);
  }

  setDuck(v: number, tc = 0.25): void {
    this.duck = v;
    const s = this.settings;
    const off = s.muted || s.master === 0;
    this.masterS.set(off ? 0 : s.master * 0.8 * v, tc);
    if (!off) this.offSince = NaN;
    else if (Number.isNaN(this.offSince)) this.offSince = this.ctx.currentTime;
    this.resting = this.ctx.currentTime - this.offSince >= REST_AFTER_S;
    this.reverbValve.flow(!this.resting);
  }

  /** The echo of a place is slow to make (10 to 20 ms), so each is made once and kept. */
  private echo(space: Space): ConvolverNode {
    let conv = this.echoes.get(space);
    if (!conv) {
      const [seconds, decay] = ECHO[space];
      conv = this.ctx.createConvolver();
      conv.buffer = impulse(this.ctx, seconds, decay, space === "small" || space === "room");
      this.echoes.set(space, conv);
    }
    return conv;
  }

  /** Makes the echo of one more room size; false while some are left. */
  prepareEcho(): boolean {
    for (const space of SPACES) {
      if (this.echoes.has(space)) continue;
      this.echo(space);
      break;
    }
    return this.echoes.size === SPACES.length;
  }

  setSpace(space: Space): void {
    if (space === this.space) return;
    this.space = space;
    const old = this.conv;
    const conv = this.echo(space);
    this.convIn.disconnect(old);
    this.convIn.connect(conv);
    conv.connect(this.pre);
    this.conv = conv;
    clearTimeout(this.tailTimer);
    this.tailTimer = setTimeout(() => {
      for (const e of this.echoes.values()) if (e !== this.conv) e.disconnect();
    }, 3000);
  }

  claim(n: number, dur: number, share = 0): boolean {
    const now = this.ctx.currentTime;
    const v = this.voices;
    let w = 0;
    for (let i = 0; i < v.length; i++) if (v[i] > now) v[w++] = v[i];
    v.length = w;
    if (w + n > this.maxVoices) return false;
    if (share > 0) {
      const sh = this.sharing;
      let k = 0;
      for (let i = 0; i < sh.length; i++) if (sh[i] > now) sh[k++] = sh[i];
      sh.length = k;
      if (k + n > share) return false;
      for (let i = 0; i < n; i++) sh.push(now + dur);
    }
    for (let i = 0; i < n; i++) v.push(now + dur);
    return true;
  }

  get activeVoices(): number {
    const now = this.ctx.currentTime;
    let n = 0;
    for (const t of this.voices) if (t > now) n++;
    return n;
  }

  gain(v = 1, to?: AudioNode | AudioParam): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = v;
    if (to instanceof AudioParam) g.connect(to);
    else if (to) g.connect(to);
    return g;
  }

  filter(type: BiquadFilterType, f: number, q = 0.7, to?: AudioNode): BiquadFilterNode {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    if (to) b.connect(to);
    return b;
  }

  env(p: AudioParam, t: number, peak: number, a: number, d: number): void {
    p.setValueAtTime(0.0001, t);
    p.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + Math.max(0.001, a));
    p.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  noise(t: number, dur: number, out: AudioNode, brown = false): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = brown ? this.brown : this.white;
    s.loop = true;
    s.connect(out);
    s.start(t, Math.random() * 3, dur + 0.05);
    return s;
  }

  osc(type: OscillatorType, f: number, t: number, dur: number, out: AudioNode): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }

  panner(x = 0, y = 0, z = 0, ref = 4, rolloff = 1, max = 400): PannerNode {
    const p = this.ctx.createPanner();
    p.panningModel = "equalpower";
    p.distanceModel = "inverse";
    p.refDistance = ref;
    p.rolloffFactor = rolloff;
    p.maxDistance = max;
    setPos(p, x, y, z);
    return p;
  }

  setListener(x: number, y: number, z: number, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number): void {
    if (!Number.isFinite(x + y + z + fx + fy + fz + ux + uy + uz)) return; // never throw out of the frame loop
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = x;
      l.positionY.value = y;
      l.positionZ.value = z;
      l.forwardX.value = fx;
      l.forwardY.value = fy;
      l.forwardZ.value = fz;
      l.upX.value = ux;
      l.upY.value = uy;
      l.upZ.value = uz;
    } else {
      (l as { setPosition(x: number, y: number, z: number): void }).setPosition(x, y, z);
      (l as { setOrientation(...a: number[]): void }).setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }
}

export function setPos(p: PannerNode, x: number, y: number, z: number): void {
  if (!Number.isFinite(x + y + z)) return; // a NaN source position must never throw out of the frame loop
  if (p.positionX) {
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
  } else (p as { setPosition(x: number, y: number, z: number): void }).setPosition(x, y, z);
}

export function noiseBuffer(c: BaseAudioContext, seconds: number, kind: "white" | "brown"): AudioBuffer {
  const len = Math.floor(c.sampleRate * seconds);
  const b = c.createBuffer(1, len, c.sampleRate);
  const d = b.getChannelData(0);
  if (kind === "white") for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  else {
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
  }
  const fade = Math.floor(c.sampleRate * 0.05);
  for (let i = 0; i < fade; i++) {
    const a = i / fade;
    d[i] = d[i] * a + d[len - fade + i] * (1 - a);
  }
  return b;
}

export function impulse(c: BaseAudioContext, seconds: number, decay: number, early = false): AudioBuffer {
  const len = Math.floor(c.sampleRate * seconds);
  const b = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const k = 0.15 + 0.8 * (1 - t);
      lp += k * (Math.random() * 2 - 1 - lp);
      d[i] = lp * Math.pow(1 - t, decay) * (i < c.sampleRate * 0.01 ? i / (c.sampleRate * 0.01) : 1);
    }
    if (early)
      for (let k = 0; k < 6; k++) {
        const at = Math.floor(c.sampleRate * (0.004 + Math.random() * 0.035));
        if (at < len) d[at] += (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.06);
      }
  }
  return b;
}

function softClipCurve(): Float32Array<ArrayBuffer> {
  const n = 2048;
  const c = new Float32Array(n);
  const knee = 0.7,
    room = 0.18;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + room * Math.tanh((a - knee) / room);
    c[i] = Math.sign(x) * y;
  }
  return c;
}
