/**
 * Game audio: polls the game state every frame and drives a small, fixed set of looping layers (wind, ski
 * hiss, village hum, crowd, fire, venue music, lift machinery, traffic, siren, tinnitus) plus pooled
 * one-shots (footsteps, crashes, lift clacks, ravens, cash...). Other modules can fire one-shots with
 * `audio.play(name, pos?, opts?)` (see README.md). Everything is procedural; no assets.
 */
import type * as THREE from "three";
import type { SimState } from "../sim/types";
import type { LiftType, VenueData, VenueKind, World } from "../types";
import { clamp01, Engine, loadSettings, rnd, saveSettings, setPos, Smooth, type AudioSettings } from "./engine";
import { crackleBuffer, renderBabble, renderMusic, type MusicStyle } from "./music";
import { hasSfx, playRecipe, SFX_NAMES, type SfxOpts } from "./sfx";

export type { AudioSettings } from "./engine";
export type { SfxOpts } from "./sfx";

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface PlayOpts extends SfxOpts {
  /** seconds from now */
  delay?: number;
  /** bus: "sfx" (default), "amb", "ui" (not affected by the drunk filter), "music" */
  bus?: "sfx" | "amb" | "ui" | "music";
  /** distance (m) at which a positioned sound is at full volume (default 5) */
  ref?: number;
  /** extra reverb send 0..1 for positioned sounds (distant ravens, dogs) */
  reverb?: number;
}

/** Extra per-frame info from main.ts (UI state; the NPC system is probed read-only). */
export interface AudioFrameInfo {
  /** in the game proper (not on the title screen) */
  playing: boolean;
  /** help / map open etc. (sim paused) */
  paused?: boolean;
  menu?: boolean;
  map?: boolean;
  help?: boolean;
  /** NpcSystem (optional; positions of traffic / pedestrians are read from it) */
  npcs?: unknown;
}

interface VenueEmitter {
  v: VenueData;
  x: number;
  y: number;
  z: number;
  style: MusicStyle | null;
  /** loudness outside the door */
  leak: number;
  open: [number, number];
  fire: boolean;
  rate: number;
  offset: number;
}

interface MusicSlot {
  src: AudioBufferSourceNode | null;
  key: string;
  lp: BiquadFilterNode;
  lpS: Smooth;
  g: Smooth;
  pan: PannerNode;
}

interface VSlot {
  osc: OscillatorNode;
  freq: Smooth;
  lp: Smooth;
  eng: Smooth;
  tyreF: Smooth;
  tyre: Smooth;
  pan: PannerNode;
  ref: object | null;
  kind: number;
  lx: number;
  lz: number;
  ld: number;
  vr: number;
}

interface Station {
  x: number;
  y: number;
  z: number;
  type: LiftType;
}

type VLike = { active?: boolean; type?: number; x: number; y: number; z: number; v?: number; honkT?: number };
type BodyLike = { x: number; z: number; y?: number; role?: string | null };

const INSIDE_STYLE: Partial<Record<VenueKind, [MusicStyle, number]>> = {
  bar: ["apres", 0.75],
  club: ["techno", 0.95],
  cafe: ["jazz", 0.6],
  restaurant: ["lounge", 0.5],
  hotel: ["lounge", 0.3],
  shop: ["lounge", 0.22],
  rental: ["lounge", 0.22],
};
const CHATTER: Partial<Record<VenueKind, number>> = { bar: 0.5, club: 0.35, restaurant: 0.3, cafe: 0.25, hotel: 0.12, shop: 0.1, rental: 0.12, sauna: 0.06 };

const UI_KEYS = ["menu", "map", "help"] as const;
const inHours = (h: number, [a, b]: [number, number]) => (a <= b ? h >= a && h < b : h >= a || h < b);
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
};

export class GameAudio {
  e: Engine | null = null;
  private ctx: AudioContext | null = null;
  private settings: AudioSettings = loadSettings();
  private listeners: ((s: AudioSettings) => void)[] = [];
  private ready = false;
  private buffers: Partial<Record<MusicStyle | "babble" | "babble2" | "crackle", AudioBuffer>> = {};
  private gestured = false;

  // layers (created in build())
  private L!: {
    windBP: Smooth; wind: Smooth; rumble: Smooth; rush: Smooth; rushF: Smooth;
    hiss: Smooth; hissF: Smooth; scrape: Smooth; scrapeF: Smooth; chatter: Smooth; powder: Smooth;
    traffic: Smooth; village: Smooth; crowd: Smooth; crowdLP: Smooth; crowdPan: PannerNode;
    fire: Smooth; firePan: PannerNode; mach: Smooth; machPan: PannerNode;
    siren: Smooth; sirenOsc: OscillatorNode; sirenPan: PannerNode; tin: Smooth;
    drunkLP: Smooth; wet: Smooth; dry: Smooth; wobble: Smooth; sway: Smooth; musicSend: Smooth; sfxSend: Smooth;
    babbleSrcs: AudioBufferSourceNode[]; crackleSrc: AudioBufferSourceNode | null; fireIn: GainNode; crowdIn: GainNode; villageIn: GainNode;
  };
  private music: MusicSlot[] = [];
  private veh: VSlot[] = [];

  // world caches
  private worldRef: World | null = null;
  private venues: VenueEmitter[] = [];
  private stations: Station[] = [];
  private liftType = new Map<string, LiftType>();

  // polling state
  private clock = 0;
  private slowT = 0;
  private lastMode = "";
  private lastStep = 0;
  private airT = 0;
  private whooshed = false;
  private poleT = 0;
  private poleSide = 0;
  private breathT = 0;
  private breathIn = 0;
  private runT = 0;
  private towerIdx = -1;
  private creakT = 3;
  private machT = 2;
  private forestT = 12;
  private dogT = 40;
  private crowdT = 6;
  private insideT = 2;
  /** Inside-venue music level multiplier (0 while an interior jukebox plays its own track). */
  venueMusicGain = 1;
  private loylyT = 10;
  private heartT = 0;
  private sirenT = 0;
  private sirenHi = false;
  private prev = { money: NaN, drinks: 0, pass: false, fun: 0, warmth: 100, time: 0, crashes: 0, venueLine: "" };
  private ui = { menu: false, map: false, help: false };
  private village = 0;
  private nearBar = 0;
  private crowdN = 0;
  private crowdX = 0;
  private crowdZ = 0;
  private bodies: BodyLike[] = [];
  private honks = new WeakMap<object, number>();
  private toastObs: MutationObserver | null = null;
  private toastPending: number[] = [];
  private lastUiSound = 0;
  private lastX = 0;
  private lastZ = 0;
  private lastY = 0;
  /** last update cost (ms), for profiling */
  updateMs = 0;

  constructor() {
    if (typeof window === "undefined") return;
    const kick = () => this.start();
    window.addEventListener("pointerdown", kick, true);
    window.addEventListener("keydown", kick, true);
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend().catch(() => undefined);
      else if (this.gestured) void this.ctx.resume().catch(() => undefined);
    });
  }

  // ------------------------------------------------------------------ public API

  /** Create / resume the AudioContext. Call from a user gesture (done automatically on the first click/key). */
  start(): void {
    this.gestured = true;
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext({ latencyHint: "interactive" });
        void this.attach(this.ctx);
      }
      if (this.ctx.state === "suspended" && !document.hidden) void this.ctx.resume().catch(() => undefined);
    } catch (err) {
      console.warn("[audio] unavailable", err);
    }
  }

  get state(): AudioContextState | "none" {
    return this.ctx ? this.ctx.state : "none";
  }

  /** Build the graph on a context (an OfflineAudioContext works too: used for the WAV previews). */
  async attach(ctx: BaseAudioContext): Promise<void> {
    this.e = new Engine(ctx, this.settings);
    this.build();
    this.ready = true; // noise beds run right away; music / babble join when rendered
    const [babble, babble2, apres, techno, jazz, lounge] = await Promise.all([
      renderBabble(ctx, 7, 8, 7),
      renderBabble(ctx, 5, 7, 99),
      renderMusic(ctx, "apres"),
      renderMusic(ctx, "techno"),
      renderMusic(ctx, "jazz"),
      renderMusic(ctx, "lounge"),
    ]);
    Object.assign(this.buffers, { babble, babble2, apres, techno, jazz, lounge, crackle: crackleBuffer(ctx) });
    this.startBeds();
  }

  /** Fire a one-shot. pos = world position (spatialised), else non-positional. Returns false if skipped. */
  play(name: string, pos?: Vec3Like | null, opts: PlayOpts = {}): boolean {
    const e = this.e;
    if (!e || !hasSfx(name)) return false;
    if (e.ctx.state !== "running" && !(e.ctx instanceof OfflineAudioContext)) return false;
    const t = e.ctx.currentTime + 0.005 + (opts.delay ?? 0);
    const bus = opts.bus === "ui" ? e.ui : opts.bus === "amb" ? e.amb : opts.bus === "music" ? e.music : e.sfx;
    let out: AudioNode = bus;
    // a bad position (NaN / missing y) must never throw out of the game loop: play it unpositioned
    if (pos && !(Number.isFinite(pos.x) && Number.isFinite(pos.y) && Number.isFinite(pos.z))) pos = null;
    try {
      if (pos) {
        const p = e.panner(pos.x, pos.y, pos.z, opts.ref ?? 5, 1, 2000);
        p.connect(bus);
        if (opts.reverb) p.connect(e.gain(opts.reverb, e.reverbIn));
        out = p;
      }
      return playRecipe(e, name, t, out, opts);
    } catch (err) {
      console.warn("audio.play", name, err);
      return false;
    }
  }

  private analyser: AnalyserNode | null = null;
  private abuf: Float32Array<ArrayBuffer> | null = null;
  /** Debug: RMS (linear, 0..1) of the master output over the last ~43 ms. */
  rms(): number {
    const e = this.e;
    if (!e) return 0;
    if (!this.analyser) {
      this.analyser = e.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      e.limiter.connect(this.analyser);
      this.abuf = new Float32Array(this.analyser.fftSize);
    }
    this.analyser.getFloatTimeDomainData(this.abuf!);
    let s = 0;
    for (const v of this.abuf!) s += v * v;
    return Math.sqrt(s / this.abuf!.length);
  }

  /** Debug: number of transient voices playing. */
  get voices(): number {
    return this.e ? this.e.activeVoices : 0;
  }

  /** All one-shot names. */
  get names(): string[] {
    return SFX_NAMES();
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  setSettings(s: Partial<AudioSettings>): void {
    Object.assign(this.settings, s);
    saveSettings(this.settings);
    if (this.e) {
      this.e.settings = { ...this.settings };
      this.e.applySettings();
    }
    for (const l of this.listeners) l(this.getSettings());
  }

  toggleMute(): boolean {
    this.setSettings({ muted: !this.settings.muted });
    return this.settings.muted;
  }

  onSettings(fn: (s: AudioSettings) => void): void {
    this.listeners.push(fn);
  }

  // ------------------------------------------------------------------ graph

  private loopSrc(buf: AudioBuffer, out: AudioNode, offset = 0): AudioBufferSourceNode {
    const s = this.e!.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.connect(out);
    s.start(this.e!.ctx.currentTime, offset % buf.duration);
    return s;
  }

  private build(): void {
    const e = this.e!;
    const c = e.ctx;
    const S = (p: AudioParam, tc = 0.12) => new Smooth(c, p, tc);
    const g0 = (to: AudioNode) => e.gain(0, to);

    // shared noise sources (one white, one brown) feed all noise layers through their own filters
    const white = e.gain(1);
    const brown = e.gain(1);
    this.loopSrc(e.white, white);
    this.loopSrc(e.brown, brown);

    const windG = g0(e.amb);
    const windBP = e.filter("bandpass", 500, 0.9, windG);
    white.connect(windBP);
    const rumbleG = g0(e.amb);
    brown.connect(e.filter("lowpass", 160, 0.7, rumbleG));

    const rushG = g0(e.sfx);
    const rushBP = e.filter("bandpass", 1400, 0.5, rushG);
    white.connect(e.filter("highpass", 600, 0.7, rushBP));

    const hissG = g0(e.sfx);
    const hissBP = e.filter("bandpass", 1800, 0.6, e.filter("highpass", 350, 0.7, hissG));
    white.connect(hissBP);

    // edge scrape with chatter (amplitude modulated by a ~32 Hz LFO)
    const scrapeG = g0(e.sfx);
    const scrapeAM = e.gain(1, scrapeG);
    const scrapeBP = e.filter("bandpass", 2800, 2.5, scrapeAM);
    white.connect(scrapeBP);
    const chatterDepth = e.gain(0, scrapeAM.gain);
    const lfo = c.createOscillator();
    lfo.type = "square";
    lfo.frequency.value = 32;
    lfo.connect(chatterDepth);
    lfo.start();

    const powderG = g0(e.sfx);
    brown.connect(e.filter("lowpass", 800, 0.7, powderG));

    const trafficG = g0(e.amb);
    brown.connect(e.filter("lowpass", 110, 0.9, trafficG));

    const villageG = g0(e.amb);
    const villageIn = e.gain(1, e.filter("lowpass", 900, 0.7, villageG));

    const crowdPan = e.panner(0, 0, 0, 6, 1);
    crowdPan.connect(e.amb);
    const crowdG = g0(crowdPan);
    const crowdLP = e.filter("lowpass", 3000, 0.7, crowdG);
    const crowdIn = e.gain(1, crowdLP);

    const firePan = e.panner(0, 0, 0, 3, 1.2);
    firePan.connect(e.amb);
    const fireG = g0(firePan);
    const fireIn = e.gain(1, e.filter("lowpass", 5000, 0.7, fireG));

    // lift station machinery: bull-wheel rumble + motor hum
    const machPan = e.panner(0, 0, 0, 8, 1);
    machPan.connect(e.amb);
    const machG = g0(machPan);
    brown.connect(e.filter("lowpass", 90, 4, machG));
    const motor = c.createOscillator();
    motor.type = "sawtooth";
    motor.frequency.value = 47;
    motor.connect(e.filter("lowpass", 220, 1, e.gain(0.25, machG)));
    motor.start();

    // police siren (two-tone)
    const sirenPan = e.panner(0, 0, 0, 10, 1);
    sirenPan.connect(e.sfx);
    const sirenG = g0(sirenPan);
    const sirenOsc = c.createOscillator();
    sirenOsc.type = "square";
    sirenOsc.frequency.value = 440;
    sirenOsc.connect(e.filter("lowpass", 2200, 0.7, sirenG));
    sirenOsc.start();

    // tinnitus (post drunk chain)
    const tinG = g0(e.post);
    const tin = c.createOscillator();
    tin.frequency.value = 6100;
    tin.connect(tinG);
    tin.start();

    this.L = {
      windBP: S(windBP.frequency, 0.5), wind: S(windG.gain, 0.4), rumble: S(rumbleG.gain, 0.5),
      rush: S(rushG.gain, 0.15), rushF: S(rushBP.frequency, 0.2),
      hiss: S(hissG.gain, 0.06), hissF: S(hissBP.frequency, 0.08), scrape: S(scrapeG.gain, 0.06), scrapeF: S(scrapeBP.frequency, 0.1),
      chatter: S(chatterDepth.gain, 0.1), powder: S(powderG.gain, 0.08),
      traffic: S(trafficG.gain, 0.6), village: S(villageG.gain, 0.6), crowd: S(crowdG.gain, 0.5), crowdLP: S(crowdLP.frequency, 0.3), crowdPan,
      fire: S(fireG.gain, 0.4), firePan, mach: S(machG.gain, 0.5), machPan,
      siren: S(sirenG.gain, 0.3), sirenOsc, sirenPan, tin: S(tinG.gain, 0.3),
      drunkLP: S(e.drunkLP.frequency, 0.4), wet: S(e.wet.gain, 0.5), dry: S(e.dry.gain, 0.5), wobble: S(e.wobbleDepth.gain, 0.5), sway: S(e.swayDepth.gain, 0.5),
      musicSend: S(e.musicSend.gain, 0.5), sfxSend: S(e.sfxSend.gain, 0.5),
      babbleSrcs: [], crackleSrc: null, fireIn, crowdIn, villageIn,
    };

    for (let i = 0; i < 2; i++) {
      const pan = e.panner(0, 0, 0, 7, 1.1, 2000);
      pan.connect(e.music);
      const g = g0(pan);
      const lp = e.filter("lowpass", 600, 1.2, g);
      this.music.push({ src: null, key: "", lp, lpS: S(lp.frequency, 0.25), g: S(g.gain, 0.3), pan });
    }

    for (let i = 0; i < 3; i++) {
      const pan = e.panner(0, 0, 0, 6, 1, 2000);
      pan.connect(e.sfx);
      const sum = e.gain(1, pan);
      const engG = g0(sum);
      const lp = e.filter("lowpass", 400, 2, engG);
      const osc = c.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 40;
      osc.connect(lp);
      osc.start();
      const tyreG = g0(sum);
      const tyreBP = e.filter("bandpass", 500, 1, tyreG);
      white.connect(tyreBP);
      this.veh.push({
        osc, freq: S(osc.frequency, 0.08), lp: S(lp.frequency, 0.1), eng: S(engG.gain, 0.15), tyreF: S(tyreBP.frequency, 0.2), tyre: S(tyreG.gain, 0.15),
        pan, ref: null, kind: -1, lx: 0, lz: 0, ld: 0, vr: 0,
      });
    }
  }

  private startBeds(): void {
    const b = this.buffers;
    const L = this.L;
    if (b.babble) L.babbleSrcs.push(this.loopSrc(b.babble, L.crowdIn));
    if (b.babble2) L.babbleSrcs.push(this.loopSrc(b.babble2, L.villageIn, 2.3));
    if (b.crackle) L.crackleSrc = this.loopSrc(b.crackle, L.fireIn);
  }

  // ------------------------------------------------------------------ world caches

  private cacheWorld(world: World): void {
    this.worldRef = world;
    const f = world.features;
    this.venues = f.venues.map((v) => {
      const [style, leak, open]: [MusicStyle | null, number, [number, number]] =
        v.kind === "bar" ? ["apres", 0.9, [12, 3]] :
        /areena|arena/i.test(v.name) ? ["apres", 1.9, [21, 1]] : // live band (interiors/band.ts): loud through the doors
        v.kind === "club" ? ["techno", 1.1, [21, 4]] :
        v.kind === "cafe" ? ["jazz", 0.4, [8, 20]] :
        v.kind === "restaurant" ? ["lounge", 0.22, [11, 23]] :
        v.kind === "hotel" ? ["lounge", 0.15, [0, 24]] : [null, 0, [0, 0]];
      const h = hash(v.id);
      return {
        v, x: v.door[0], z: v.door[1], y: world.heightAt(v.door[0], v.door[1]) + 1.6,
        style, leak, open, fire: v.kind === "bar" || v.kind === "club", rate: 0.96 + h * 0.08, offset: h * 30,
      };
    });
    this.stations = [];
    for (const l of f.lifts) {
      this.liftType.set(l.id, l.type);
      if (l.type === "magic_carpet" || l.points.length < 2) continue;
      for (const pt of [l.points[0], l.points[l.points.length - 1]]) this.stations.push({ x: pt[0], z: pt[1], y: world.heightAt(pt[0], pt[1]) + 3, type: l.type });
    }
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, state: SimState, camera: THREE.Camera, world: World, info: AudioFrameInfo = { playing: true }): void {
    const e = this.e;
    if (!e || !this.ready) return;
    if (this.ctx && this.ctx.state !== "running") return;
    const t0 = performance.now();
    if (this.worldRef !== world) this.cacheWorld(world);
    dt = Math.min(dt, 0.1);
    this.clock += dt;
    const L = this.L;
    const p = state.player;
    const st = state.stats;
    const hour = (state.time % 1440) / 60;
    const night = hour >= 19 || hour < 7;
    const inside = p.mode === "inside" || !!state.interior;
    const mode = p.mode;

    // listener = camera
    const m = camera.matrixWorld.elements;
    this.cam[0] = m[12];
    this.cam[1] = m[13];
    this.cam[2] = m[14];
    e.setListener(m[12], m[13], m[14], -m[8], -m[9], -m[10], m[4], m[5], m[6]);

    // ---- mix: title / intro / pause / blackout
    let duck = info.playing ? (info.paused ? 0.55 : 1) : 0;
    const b = state.blackout;
    let blackFade = 0;
    if (b) blackFade = b.t < 1.5 ? b.t / 1.5 : b.t < 3 ? 1 : Math.max(0, 1 - (b.t - 3) / 1.5);
    duck *= 1 - 0.75 * blackFade;
    e.setDuck(duck, info.playing ? 0.4 : 0.05);

    // ---- drunk / hangover master filter
    const intox = st.intox;
    const d = clamp01((intox - 15) / 70);
    const hang = intox < 20 ? clamp01((st.hangover - 25) / 60) : 0;
    let lp = Math.exp(Math.log(18000) + (Math.log(900) - Math.log(18000)) * Math.pow(d, 1.3));
    lp = Math.min(lp, 18000 - hang * 15500);
    if (blackFade > 0) lp = Math.min(lp, 18000 * (1 - blackFade) + 220 * blackFade);
    L.drunkLP.set(lp);
    L.wet.set(0.55 * d);
    L.dry.set(1 - 0.3 * d);
    L.wobble.set(0.0045 * d);
    L.sway.set(0.55 * d);
    // tinnitus: rises as you black out, rings on while waking up; faint during a bad hangover
    L.tin.set(b ? (b.t < 1.5 ? 0.04 * (b.t / 1.5) : b.t < 3 ? 0.045 : 0.045 * Math.max(0, 1 - (b.t - 3) / 1.5)) : hang > 0.6 ? 0.004 : 0, 0.3);
    if (intox > 68 || (b && b.t < 3)) {
      this.heartT -= dt;
      if (this.heartT <= 0) {
        const bpm = b ? 60 : 72 + (intox - 68) * 2;
        this.heartT = 60 / bpm;
        this.play("heartbeat", null, { bus: "ui", gain: 0.3 + clamp01((intox - 68) / 30) * 0.5 });
      }
    }

    // ---- UI transitions
    this.uiSounds(info);
    this.statEvents(state, inside);

    if (!info.playing) {
      this.updateMs = performance.now() - t0;
      return;
    }

    // ---- slow polling (10 Hz): neighbourhood
    this.slowT -= dt;
    if (this.slowT <= 0) {
      this.slowT = 0.1;
      this.slowScan(p.x, p.z, info.npcs);
    }

    // ---- environment
    const fell = clamp01((p.y - 300) / 200);
    const gust = 0.5 + 0.5 * Math.sin(this.clock * 0.31) * Math.sin(this.clock * 0.173 + 1) + 0.2 * Math.sin(this.clock * 1.3);
    const spd = mode === "drive" ? 0 : p.speed;
    const onLift = mode === "lift";
    const lt = p.liftId ? this.liftType.get(p.liftId) : undefined;
    const inCabin = onLift && lt === "gondola";
    const out = inside ? 0.08 : inCabin ? 0.35 : mode === "drive" ? 0.3 : 1;
    L.wind.set(out * (0.04 + 0.06 * fell + 0.07 * fell * gust + (onLift ? 0.04 : 0) + 0.02 * gust));
    L.windBP.set(inside ? 250 : 380 + 500 * gust * (0.4 + fell));
    L.rumble.set(out * (0.04 + 0.08 * fell * gust));
    const rushAmt = Math.pow(clamp01((spd - 3) / 28), 1.5) + (onLift ? 0.06 + 0.1 * fell : 0);
    L.rush.set(out * 0.32 * rushAmt);
    L.rushF.set(900 + spd * 50);
    L.musicSend.set(inside ? 0.14 : 0.04);
    L.sfxSend.set(inside ? 0.12 : 0.05 + 0.06 * this.village);

    const v = this.village;
    L.traffic.set((inside ? 0.15 : mode === "drive" ? 0.3 : 1) * 0.06 * v);
    L.village.set(inside ? 0 : 0.09 * v * (hour >= 9 || hour < 2 ? 1 : 0.4));

    // ---- player
    this.playerSounds(dt, state, inside, lt);

    // ---- venues: music leak / inside music + chatter + fire
    this.venueSounds(dt, state, inside, hour, night);

    // ---- lifts: station machinery, tower clacks, creaks
    this.liftSounds(dt, state, lt);

    // ---- traffic & NPC crowd
    this.trafficSounds(dt, state, info.npcs);
    if (!inside) {
      const n = this.crowdN;
      L.crowd.set(0.32 * Math.min(1, n / 7) * (night ? 1.2 : 1));
      L.crowdLP.set(2600);
      setPos(L.crowdPan, this.crowdX, p.y + 1.5, this.crowdZ);
      this.crowdT -= dt;
      if (this.crowdT <= 0) {
        this.crowdT = rnd(5, 14) / (1 + this.nearBar * (night ? 2 : 1));
        const bd = this.bodies.length ? this.bodies[Math.floor(Math.random() * this.bodies.length)] : null;
        if (bd && n >= 2) {
          const r = Math.random();
          const name = this.nearBar > 0.3 && r < 0.3 && hour >= 14 ? "kippis" : r < 0.75 ? "laugh" : this.nearBar > 0.3 ? "cheer" : "laugh";
          this.play(name, { x: bd.x, y: (bd.y ?? p.y) + 1.6, z: bd.z }, { gain: 0.5, ref: 4 });
        }
      }
    }

    // ---- nature: frozen trees, ravens, distant dogs
    if (!inside) {
      this.forestT -= dt;
      if (this.forestT <= 0) {
        const forest = 1 - v;
        this.forestT = rnd(10, 26) / (0.3 + forest);
        if (forest > 0.4 && mode !== "drive") {
          const a = Math.random() * Math.PI * 2;
          const r = Math.random();
          if (r < 0.4) this.play("raven", this.around(p, a, rnd(60, 180), 30), { gain: 0.8, ref: 30, reverb: 0.5, bus: "amb" });
          else if (r < 0.7) this.play("treeCrack", this.around(p, a, rnd(30, 120), 4), { gain: 0.6, ref: 15, reverb: 0.6, bus: "amb" });
          else this.play("creak", this.around(p, a, rnd(10, 30), 6), { gain: 0.4, ref: 8, bus: "amb" });
        }
      }
      if (night) {
        this.dogT -= dt;
        if (this.dogT <= 0) {
          this.dogT = rnd(50, 130);
          this.play("dogHowl", this.around(p, Math.random() * 6.28, rnd(300, 600), 0), { gain: 0.55, ref: 120, reverb: 0.8, bus: "amb", pitch: rnd(0.85, 1.1) });
        }
      }
    }

    this.lastMode = mode;
    this.lastX = p.x;
    this.lastZ = p.z;
    this.lastY = p.y;
    this.updateMs = performance.now() - t0;
  }

  private around(p: Vec3Like, a: number, r: number, dy: number): Vec3Like {
    const x = p.x + Math.cos(a) * r;
    const z = p.z + Math.sin(a) * r;
    return { x, y: (this.worldRef ? this.worldRef.heightAt(x, z) : p.y) + dy, z };
  }

  private slowScan(px: number, pz: number, npcs: unknown): void {
    let dens = 0;
    let bar = 0;
    for (const v of this.venues) {
      const dx = v.x - px, dz = v.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 90000) {
        dens += 1 - Math.sqrt(d2) / 300;
        if (v.fire && d2 < 3600) bar = Math.max(bar, 1 - Math.sqrt(d2) / 60);
      }
    }
    this.village = clamp01(dens / 5);
    this.nearBar = bar;
    // NPC crowd (read-only probe of the NPC system's per-frame body list)
    const bodies = (npcs as { ctx?: { bodies?: BodyLike[] } } | undefined)?.ctx?.bodies;
    this.bodies.length = 0;
    let n = 0, sx = 0, sz = 0;
    if (Array.isArray(bodies))
      for (const bd of bodies) {
        if (!bd || bd.role === "driver") continue;
        const dx = bd.x - px, dz = bd.z - pz;
        if (dx * dx + dz * dz > 400) continue;
        n++;
        sx += bd.x;
        sz += bd.z;
        if (this.bodies.length < 16) this.bodies.push(bd);
      }
    this.crowdN = n;
    if (n) {
      this.crowdX = sx / n;
      this.crowdZ = sz / n;
    }
  }

  private uiSounds(info: AudioFrameInfo): void {
    const u = this.ui;
    const now = this.clock;
    for (const k of UI_KEYS) {
      const on = !!info[k];
      if (on !== u[k]) {
        u[k] = on;
        this.play(on ? "open" : "close", null, { bus: "ui", gain: 0.8 });
        this.lastUiSound = now;
      }
    }
    // toasts (observed in the HUD's toast feed)
    if (!this.toastObs && typeof document !== "undefined") {
      const feed = document.querySelector(".toasts");
      if (feed) {
        this.toastObs = new MutationObserver((recs) => {
          for (const r of recs)
            for (const n of r.addedNodes) {
              const cl = (n as Element).classList;
              if (!cl) continue;
              this.toastPending.push(cl.contains("good") ? 1 : cl.contains("bad") ? 2 : cl.contains("drunk") ? 3 : 0);
            }
        });
        this.toastObs.observe(feed, { childList: true });
      }
    }
    if (this.toastPending.length) {
      const k = this.toastPending[this.toastPending.length - 1];
      this.toastPending.length = 0;
      if (now - this.lastUiSound > 0.3) this.play("toast", null, { bus: "ui", variant: k, gain: 0.8 });
      this.lastUiSound = now;
    }
  }

  private stateRef: SimState | null = null;
  private statEvents(s: SimState, inside: boolean): void {
    const st = s.stats;
    const pv = this.prev;
    if (this.stateRef !== s) {
      // new game / loaded save: don't treat the jump as events
      this.stateRef = s;
      pv.money = NaN;
      this.lastMode = s.player.mode;
    }
    const p = s.player;
    if (!isNaN(pv.money) && !s.blackout) {
      if (st.money < pv.money - 0.4) {
        this.play("cash", null, { bus: "ui" });
        this.lastUiSound = this.clock;
      }
      if (s.record.drinks > pv.drinks) {
        this.play("glass", null, { delay: 0.35, gain: 0.8 });
        this.play("gulp", null, { delay: 0.8, gain: 0.7 });
      }
      if (st.hasLiftPass && !pv.pass) this.play("beep", null, { bus: "ui", delay: 0.5 });
      if (Math.floor(st.fun / 50) > Math.floor(pv.fun / 50) && st.fun > 1) this.play("jingle", null, { bus: "ui", delay: 0.2 });
      const venue = inside ? this.venueById(p.venueId ?? s.interior?.id)?.v : undefined;
      if (inside && st.warmth < pv.warmth - 30) {
        this.play("splash");
        this.play("groan", null, { delay: 0.25, pitch: 1.9, gain: 0.7 });
      }
      if (inside && venue?.kind === "sauna" && st.warmth >= 99 && s.time - pv.time >= 19) this.play("hiss", null, { gain: 0.8 });
      if (inside && venue?.kind === "hotel" && s.time - pv.time >= 120 && !s.blackout) this.play("snore", null, { gain: 0.6 });
      if (inside && s.venueLine !== pv.venueLine && st.money >= pv.money - 0.4) this.play("click", null, { bus: "ui", gain: 0.6 });
    }
    pv.money = st.money;
    pv.drinks = s.record.drinks;
    pv.pass = st.hasLiftPass;
    pv.fun = st.fun;
    pv.warmth = st.warmth;
    pv.time = s.time;
    pv.venueLine = s.venueLine;
  }

  private playerSounds(dt: number, s: SimState, inside: boolean, lt: LiftType | undefined): void {
    const L = this.L;
    const p = s.player;
    const mode = p.mode;
    const prev = this.lastMode;

    // mode transitions
    if (prev && prev !== mode) {
      if (mode === "crashed") {
        this.play("tumble", null, { gain: 0.9 });
        this.play("clatter", null, { delay: 0.35, gain: 0.8 });
        this.play("groan", null, { delay: 1.1, gain: 0.8, pitch: rnd(0.9, 1.15) });
      }
      if (mode === "inside" || prev === "inside") {
        const kind = mode === "inside" ? this.venueById(p.venueId ?? s.interior?.id)?.v.kind : undefined;
        this.play("door", null, { variant: kind === "shop" || kind === "rental" ? 1 : 0, gain: 0.8 });
      }
      if (mode === "lift") {
        this.play("beep", null, { bus: "ui", gain: 0.7 });
        if (lt === "gondola") this.play("gondolaDoor", null, { delay: 0.6 });
        else this.play("clunk", null, { delay: 0.4, gain: 0.8 });
        this.towerIdx = -1;
      }
      if (prev === "lift") {
        if (this.lastLiftType === "gondola") this.play("gondolaDoor");
        else this.play("clunk", null, { gain: 0.7 });
      }
      if (mode === "drive") {
        this.play("door", null, { gain: 0.7 });
        this.play("engine", null, { delay: 0.5, gain: 0.8 });
      }
      if (prev === "drive") this.play("door", null, { gain: 0.7 });
    }
    if (mode === "lift") this.lastLiftType = lt;

    // ---- skiing
    const skiing = mode === "ski" || (mode === "lift" && !!lt && lt !== "gondola" && lt !== "chair_lift");
    const kicksled = mode === "drive" && this.playerVehicle(s)?.kind === "kicksled";
    let hiss = 0, hissF = 1500, scrape = 0, scrapeF = 2800, chatter = 0, powder = 0;
    if (skiing || kicksled) {
      const spd = kicksled ? Math.abs(this.playerVehicle(s)?.speed ?? 0) : p.speed;
      const sN = clamp01(spd / 22);
      const turn = Math.abs(p.steer);
      const grounded = mode !== "ski" || p.grounded;
      const offPiste = mode === "ski" && !p.pisteId && !p.onRoad;
      if (p.pisteId !== this.pisteKey) {
        this.pisteKey = p.pisteId;
        this.pisteHard = this.worldRef?.features.pistes.some((q) => q.id === p.pisteId && (q.difficulty === "advanced" || q.difficulty === "expert")) ?? false;
      }
      const hard = (this.pisteHard ? 0.75 : 0.35) * clamp01((spd - 5) / 12);
      if (grounded && spd > 0.3) {
        hiss = (0.04 + 0.28 * sN + 0.18 * turn * sN) * (offPiste ? 0.3 : 1);
        hissF = 900 + spd * 70 + turn * 700;
        scrape = hard * sN * (0.08 + turn * 0.5) + (p.plough ? 0.28 * clamp01(spd / 8) : 0);
        scrapeF = p.plough ? 1500 : 2600 + spd * 30;
        chatter = Math.min(0.9, hard * turn * 1.2);
        powder = offPiste ? 0.3 * sN + 0.2 * turn * sN + 0.05 : 0;
      }
      if (mode === "ski") {
        // air & landing
        if (!p.grounded) {
          this.airT += dt;
          if (this.airT > 0.22 && !this.whooshed) {
            this.whooshed = true;
            this.play("whoosh", null, { gain: 0.5 + sN * 0.5 });
          }
        } else {
          if (this.airT > 0.3) {
            this.play("land", null, { gain: clamp01(0.4 + this.airT / 1.2) });
            if (offPiste) this.play("scrape", null, { gain: 0.5, pitch: 0.5 });
          }
          this.airT = 0;
          this.whooshed = false;
        }
        // poling / skating on the flat
        if (p.grounded && spd > 0.4 && spd < 5 && !p.plough) {
          this.poleT -= dt;
          if (this.poleT <= 0) {
            this.poleT = 0.75;
            this.poleSide ^= 1;
            this.play("pole", null, { gain: 0.6, pitch: this.poleSide ? 1 : 0.92 });
          }
        } else this.poleT = 0.2;
      }
    } else {
      this.airT = 0;
      this.whooshed = false;
    }
    L.hiss.set(hiss);
    L.hissF.set(hissF);
    L.scrape.set(scrape);
    L.scrapeF.set(scrapeF);
    L.chatter.set(chatter);
    L.powder.set(powder);

    // ---- walking: footsteps + breathing
    if (mode === "walk" || (inside && mode === "inside")) {
      // walkable interiors keep their own local coordinates in state.interior
      const ix = s.interior ? s.interior.x : p.x, iz = s.interior ? s.interior.z : p.z;
      const moved = Math.hypot(ix - this.stepX, iz - this.stepZ);
      this.stepX = ix;
      this.stepZ = iz;
      const spd = moved < 5 && dt > 0 ? Math.max(s.interior ? 0 : p.speed, moved / dt) : p.speed;
      let step = Math.floor(p.walkPhase / Math.PI);
      if (s.interior) {
        if (moved < 5) this.stepDist += moved;
        step = Math.floor(this.stepDist / 0.7);
      }
      if (step !== this.lastStep && spd > 0.3 && spd < 15) {
        const wade = inside ? 0 : p.wade ?? 0; // (banks) wading a snowbank: deep crunchy steps
        const variant = wade > 0.15 ? 4 : inside ? 2 : p.onRoad ? 0 : p.pisteId ? 3 : 1;
        this.play("step", null, { variant, gain: 0.35 + clamp01(spd / 6) * 0.5 + wade * 0.3, pitch: rnd(0.92, 1.08) });
      }
      this.lastStep = step;
      if (spd > 4.2) this.runT += dt;
      else this.runT = Math.max(0, this.runT - dt * 2);
      if (this.runT > 2.5) {
        this.breathT -= dt;
        if (this.breathT <= 0) {
          this.breathT = 0.5;
          this.breathIn ^= 1;
          this.play("breath", null, { variant: this.breathIn, gain: Math.min(1, (this.runT - 2) / 4) });
        }
      }
    } else this.lastStep = Math.floor(p.walkPhase / Math.PI);
  }
  private lastLiftType: LiftType | undefined;
  private pisteKey: string | null = null;
  private stepX = 0;
  private stepZ = 0;
  private stepDist = 0;
  private pisteHard = false;
  private venueKey: string | null = null;
  private venueHit: VenueEmitter | null = null;
  private venueById(id: string | null | undefined): VenueEmitter | null {
    if (!id) return null;
    if (id !== this.venueKey) {
      this.venueKey = id;
      this.venueHit = this.venues.find((v) => v.v.id === id) ?? null;
    }
    return this.venueHit;
  }

  private playerVehicle(s: SimState): { kind: string; speed: number; x: number; y: number; z: number } | null {
    const dr = s.drive;
    if (!dr || dr.current < 0) return null;
    return dr.vehicles.find((v) => v.id === dr.current) ?? null;
  }

  private venueSounds(dt: number, s: SimState, inside: boolean, hour: number, night: boolean): void {
    const L = this.L;
    const p = s.player;
    const lx = p.x, lz = p.z;
    const ins = inside ? this.venueById(p.venueId ?? s.interior?.id) : null;
    const m = this.camPos();
    if (inside) {
      const kind = ins?.v.kind;
      const st = kind ? INSIDE_STYLE[kind] : undefined;
      // after-hours venues are quieter inside
      const late = kind === "club" && !inHours(hour, [21, 4]) ? 0.35 : 1;
      this.setMusic(this.music[0], st ? st[0] : null, st && ins ? "in:" + ins.v.id : "", ins?.rate ?? 1, ins?.offset ?? 0);
      this.music[0].g.set(st ? st[1] * late * this.venueMusicGain : 0, 0.5);
      this.music[0].lpS.set(kind === "sauna" ? 300 : 15000, 0.2);
      setPos(this.music[0].pan, m[0], m[1], m[2]);
      this.music[1].g.set(0);
      // chatter
      L.crowd.set((CHATTER[kind ?? "hotel"] ?? 0.1) * (night || kind === "bar" ? 1 : 0.7) * 1.4);
      L.crowdLP.set(4000);
      setPos(L.crowdPan, m[0], m[1], m[2]);
      // sauna stove crackle, otherwise no fire
      L.fire.set(kind === "sauna" ? 0.35 : 0);
      setPos(L.firePan, m[0] + 1.5, m[1] - 0.5, m[2]);
      this.insideT -= dt;
      if (this.insideT <= 0) {
        this.insideT = rnd(2, 6);
        const pos = { x: m[0] + rnd(-6, 6), y: m[1] + rnd(-0.5, 0.3), z: m[2] + rnd(-6, 6) };
        const r = Math.random();
        if (kind === "bar" || kind === "club" || kind === "restaurant") {
          if (r < 0.5) this.play("glass", pos, { gain: 0.35, ref: 3 });
          else if (r < 0.75) this.play("laugh", pos, { gain: 0.35, ref: 3, pitch: rnd(0.85, 1.2) });
          else if (r < 0.85 && kind === "bar") this.play("kippis", pos, { gain: 0.3, ref: 3 });
        } else if (kind === "cafe" && r < 0.4) this.play("glass", pos, { gain: 0.2, pitch: 0.6, ref: 3 });
      }
      if (kind === "sauna") {
        this.loylyT -= dt;
        if (this.loylyT <= 0) {
          this.loylyT = rnd(14, 30);
          this.play("hiss", { x: m[0] + 1.5, y: m[1] - 0.3, z: m[2] }, { gain: 0.6, ref: 2 });
        }
      }
      return;
    }

    // outside: the two nearest open, audible venues leak music through their doors
    let a: VenueEmitter | null = null, b: VenueEmitter | null = null, da = 1e9, db = 1e9;
    let fireV: VenueEmitter | null = null, fd = 30 * 30;
    for (const v of this.venues) {
      const dx = v.x - lx, dz = v.z - lz;
      const d2 = dx * dx + dz * dz;
      if (v.fire && d2 < fd) {
        fd = d2;
        fireV = v;
      }
      if (!v.style || d2 > 110 * 110 || !inHours(hour, v.open)) continue;
      if (d2 < da) {
        b = a;
        db = da;
        a = v;
        da = d2;
      } else if (d2 < db) {
        b = v;
        db = d2;
      }
    }
    for (let i = 0; i < 2; i++) {
      const slot = this.music[i];
      const v = i ? b : a;
      if (!v) {
        slot.g.set(0);
        continue;
      }
      this.setMusic(slot, v.style, "out:" + v.v.id, v.rate, v.offset);
      const dist = Math.sqrt(i ? db : da);
      // busier after 15:00 (après) for bars
      const busy = v.v.kind === "bar" ? (inHours(hour, [15, 2]) ? 1 : 0.5) : 1;
      slot.g.set(v.leak * busy * (1 - clamp01((dist - 80) / 30)) * 0.9);
      const near = clamp01(1 - dist / 30);
      slot.lpS.set(220 + 2400 * near * near);
      setPos(slot.pan, v.x, v.y, v.z);
    }
    // fire basket crackle by bar / club doors
    if (fireV) {
      L.fire.set(0.5);
      setPos(L.firePan, fireV.x + 2.4, fireV.y - 0.8, fireV.z);
    } else L.fire.set(0);
  }

  private cam = [0, 0, 0];
  private camPos(): number[] {
    return this.cam;
  }

  private setMusic(slot: MusicSlot, style: MusicStyle | null, key: string, rate: number, offset: number): void {
    if (slot.key === key) return;
    slot.key = key;
    if (slot.src) {
      try {
        slot.src.stop();
      } catch {
        /* already stopped */
      }
      slot.src.disconnect();
      slot.src = null;
    }
    slot.g.now(0);
    const buf = style ? this.buffers[style] : undefined;
    if (!buf) {
      if (style) slot.key = ""; // not rendered yet: retry next frame
      return;
    }
    const src = this.e!.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = rate;
    src.connect(slot.lp);
    src.start(this.e!.ctx.currentTime, (offset + this.clock * rate) % buf.duration);
    slot.src = src;
  }

  private liftSounds(dt: number, s: SimState, lt: LiftType | undefined): void {
    const L = this.L;
    const p = s.player;
    // nearest station
    let best: Station | null = null, bd = 80 * 80;
    for (const st of this.stations) {
      const dx = st.x - p.x, dz = st.z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bd) {
        bd = d2;
        best = st;
      }
    }
    if (best && p.mode !== "inside") {
      const big = best.type === "gondola" || best.type === "chair_lift";
      L.mach.set((big ? 0.55 : 0.25) * (1 - Math.sqrt(bd) / 80));
      setPos(L.machPan, best.x, best.y, best.z);
      this.machT -= dt;
      if (this.machT <= 0) {
        this.machT = big ? rnd(2.2, 4) : rnd(4, 8);
        if (bd < 50 * 50) this.play(big ? "clunk" : "creak", best, { gain: big ? 0.6 : 0.3, ref: 8, bus: "amb" });
      }
    } else L.mach.set(0);

    if (p.mode === "lift") {
      const idx = Math.floor(p.liftS / 60);
      if (this.towerIdx >= 0 && idx !== this.towerIdx && (lt === "chair_lift" || lt === "gondola")) {
        this.play("clack", null, { gain: lt === "gondola" ? 0.35 : 0.6, pitch: rnd(0.95, 1.05) });
        if (lt === "chair_lift") this.play("creak", null, { delay: 0.4, gain: 0.35 });
      }
      this.towerIdx = idx;
      this.creakT -= dt;
      if (this.creakT <= 0) {
        this.creakT = rnd(3, 7);
        if (lt === "chair_lift" || lt === "gondola") this.play("creak", null, { gain: lt === "gondola" ? 0.2 : 0.3, pitch: rnd(0.8, 1.3) });
      }
    }
  }

  private trafficSounds(dt: number, s: SimState, npcs: unknown): void {
    const L = this.L;
    const p = s.player;
    const lx = p.x, lz = p.z;
    const vs = npcs as { vehicles?: { list?: VLike[]; groomers?: VLike[]; police?: VLike | null } } | undefined;
    const list = vs?.vehicles?.list;
    const groomers = vs?.vehicles?.groomers;
    const police = vs?.vehicles?.police ?? null;

    // pick up to 3 nearest NPC vehicles (slot 0 is the player's own vehicle when driving)
    const own = p.mode === "drive" ? this.playerVehicle(s) : null;
    const want = this.want;
    const wd = this.wd;
    want[0] = want[1] = want[2] = null;
    wd[0] = wd[1] = wd[2] = 150 * 150;
    const first = own ? 1 : 0;
    const consider = (v: VLike) => {
      if (!v || v.active === false) return;
      const dx = v.x - lx, dz = v.z - lz;
      const d2 = dx * dx + dz * dz;
      // honks
      if (typeof v.honkT === "number") {
        const last = this.honks.get(v) ?? v.honkT;
        if (v.honkT > last + 1 && d2 < 90 * 90) this.play("horn", { x: v.x, y: v.y + 1, z: v.z }, { gain: 0.7, ref: 8, variant: v.type === 2 || v.type === 4 ? 2 : 0 });
        this.honks.set(v, v.honkT);
      }
      for (let i = first; i < 3; i++)
        if (d2 < wd[i]) {
          for (let j = 2; j > i; j--) {
            want[j] = want[j - 1];
            wd[j] = wd[j - 1];
          }
          want[i] = v;
          wd[i] = d2;
          break;
        }
    };
    if (Array.isArray(list)) for (const v of list) consider(v);
    if (Array.isArray(groomers)) for (const v of groomers) if (!list || !list.includes(v)) consider(v);

    for (let i = 0; i < 3; i++) {
      const slot = this.veh[i];
      if (i === 0 && own) {
        // the player's own vehicle
        const kind = own.kind === "snowmobile" ? 3 : own.kind === "snowcat" ? 5 : own.kind === "kicksled" ? -2 : own.kind === "van" || own.kind === "police" ? 2 : 0;
        this.driveSlot(slot, own, kind, Math.abs(own.speed), dt, true);
        continue;
      }
      const v = want[i];
      if (!v) {
        slot.eng.set(0);
        slot.tyre.set(0);
        slot.ref = null;
        continue;
      }
      const kind = v.type ?? 0;
      this.driveSlot(slot, v, kind === 6 ? 2 : kind, Math.abs(v.v ?? 0), dt, false);
    }

    // police siren
    if (police && police.active !== false) {
      this.sirenT -= dt;
      if (this.sirenT <= 0) {
        this.sirenT = 0.55;
        this.sirenHi = !this.sirenHi;
        L.sirenOsc.frequency.setValueAtTime(this.sirenHi ? 580 : 435, this.e!.ctx.currentTime);
      }
      L.siren.set(0.22);
      setPos(L.sirenPan, police.x, police.y + 2, police.z);
    } else L.siren.set(0);
  }

  private want: (VLike | null)[] = [null, null, null];
  private wd = [0, 0, 0];

  /** kind: 0 car/taxi, 2 bus/van, 3 snowmobile, 4 plough truck, 5 groomer, -2 kicksled (no engine) */
  private driveSlot(slot: VSlot, v: { x: number; y: number; z: number }, kind: number, spd: number, dt: number, own: boolean): void {
    const m = this.camPos();
    if (slot.ref !== v) {
      slot.ref = v;
      slot.lx = v.x;
      slot.lz = v.z;
      slot.ld = Math.hypot(v.x - m[0], v.z - m[2]);
      slot.vr = 0;
      slot.eng.now(0);
      slot.tyre.now(0);
    }
    if (slot.kind !== kind) {
      slot.kind = kind;
      slot.osc.type = kind === 3 ? "sawtooth" : kind === 2 || kind === 4 || kind === 5 ? "square" : "sawtooth";
    }
    // doppler from the change of distance to the listener
    const dist = Math.hypot(v.x - m[0], v.z - m[2]);
    if (dt > 0) slot.vr += ((dist - slot.ld) / dt - slot.vr) * Math.min(1, dt * 6);
    slot.ld = dist;
    const dop = own ? 1 : Math.min(1.3, Math.max(0.75, 343 / (343 + slot.vr)));
    setPos(slot.pan, v.x, v.y + 0.8, v.z);
    let f = 0, lp = 400, eng = 0, tyre = 0, tyreF = 500;
    if (kind === 3) {
      // two-stroke whine
      f = 70 + Math.min(200, spd * 8);
      lp = 1800;
      eng = 0.22;
      tyre = 0.05 + spd * 0.004;
      tyreF = 300;
    } else if (kind === 2) {
      f = 24 + Math.min(40, spd * 1.8);
      lp = 280;
      eng = 0.5;
      tyre = 0.06 + spd * 0.006;
    } else if (kind === 4 || kind === 5) {
      f = 22 + spd * 2;
      lp = 260;
      eng = 0.55;
      tyre = kind === 4 ? 0.18 : 0.08;
      tyreF = kind === 4 ? 1100 : 220;
    } else if (kind === -2) {
      eng = 0;
      tyre = 0.12 * clamp01(spd / 6);
      tyreF = 2500;
    } else {
      // car: fake gearbox so the pitch climbs and drops
      const gear = Math.min(4, Math.floor(spd / 7));
      const frac = (spd - gear * 7) / 7;
      f = 30 + 26 * clamp01(frac) + gear * 6;
      lp = 300 + spd * 22;
      eng = 0.3;
      tyre = 0.04 + spd * 0.006;
      tyreF = 450 + spd * 15;
    }
    slot.freq.set(f * dop);
    slot.lp.set(lp);
    slot.eng.set(own ? eng * 0.6 : eng);
    slot.tyre.set(tyre);
    slot.tyreF.set(tyreF * dop);
  }
}

/** The game's audio singleton. */
export const audio = new GameAudio();

if (typeof location !== "undefined" && (location.search.includes("debug") || import.meta.env?.DEV))
  (window as unknown as Record<string, unknown>).__leviAudio = audio;
