import { runIdle } from "../idle";
import { wx } from "../weather/state";
import { venueHasTag } from "../place/venues";
import type * as THREE from "three";
import type { SimState } from "../sim/types";
import { fellY } from "../world/fell";
import type { LiftType, VenueData, VenueKind, World } from "../types";
import { clamp01, Engine, Fader, loadSettings, rnd, saveSettings, setPos, Smooth, Valve, type AudioSettings } from "./engine";
import { crackleBuffer, renderBabble } from "./music";
import { Bank } from "./bank";
import { genreName, makeSong, musicStats, SongPlayer, type GenreId, type Song } from "./songs";
import { bandSong, paletteFor, Playlist, STYLE_GENRE, type Palette } from "./playlist";
import { venueStyle } from "../sim/venueStyle";
import { bustle } from "../interiors/life";
import { TOUCH } from "../ui/device";
import { bandNow, gigOn } from "../../../places/levi/content/interiors/band";
import type { InteriorKind } from "../interiors/layout";
import "./encounterSfx";
import { hasSfx, playRecipe, SFX_NAMES, type SfxOpts } from "./sfx";
import { CongaMusic, type CongaLine } from "./congaMusic";
import { rideNow } from "../player/rideNow";

const FELL_WIND_FROM = fellY(300);
const FELL_WIND_SPAN = fellY(500) - FELL_WIND_FROM;

export type { AudioSettings } from "./engine";
export type { SfxOpts } from "./sfx";

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface PlayOpts extends SfxOpts {
  /** Out in the open: a player who is indoors hears it through the wall, dull and quieter. */
  outside?: boolean;
  delay?: number;
  bus?: "sfx" | "amb" | "ui" | "music";
  ref?: number;
  reverb?: number;
}

export interface AudioFrameInfo {
  playing: boolean;
  paused?: boolean;
  menu?: boolean;
  map?: boolean;
  help?: boolean;
  npcs?: unknown;
  /** Phase of the walk as it is drawn, so that a step is heard when the foot lands. */
  stepPhase?: number;
}

interface VenueEmitter {
  v: VenueData;
  x: number;
  y: number;
  z: number;
  pal: Palette | null;
  arena: boolean;
  leak: number;
  open: [number, number];
  fire: boolean;
  rate: number;
  offset: number;
}

interface MusicSlot {
  player: SongPlayer;
  key: string;
  songKey: string;
  v: VenueEmitter | null;
  inside: boolean;
  lp: BiquadFilterNode;
  lpS: Smooth;
  g: Smooth;
  valve: Valve;
  pan: PannerNode;
}

interface VSlot {
  osc: OscillatorNode;
  freq: Smooth;
  lp: Smooth;
  eng: Fader;
  tyreF: Smooth;
  tyre: Fader;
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

export type MotorLike = {
  active?: boolean;
  type?: number;
  x: number;
  y: number;
  z: number;
  v?: number;
  honkT?: number;
};
type VLike = MotorLike;
type BodyLike = { x: number; z: number; y?: number; role?: string | null };

/** `MotorLike.type` of an electric multicopter, next to the traffic types of npc/vehicles.ts */
export const ROTOR = 9;
/** a sound further off than this many times its full-volume distance is under a thirtieth of its volume */
const EARSHOT_REFS = 30;
const WALL_HZ = 2000;
const WALL_GAIN = 0.5;
export const wallInto = (e: Engine): BiquadFilterNode => e.filter("lowpass", WALL_HZ, 0.7, e.gain(WALL_GAIN, e.amb));

/** snow under skis and runners: a fast run is about as loud as a bar, not louder than everything */
const SLIDE_LEVEL = 0.4;

const BAND_SONG_S = 150;
const BAND_STYLES = /^(bandrock|boogie|humppa|tango|schlager|metal)$/;
/** brings the talk of a full bar to about 15 dB under its music */
const ROOM_CHATTER = 4;
const CHATTER: Partial<Record<VenueKind, number>> = {
  bar: 0.5,
  club: 0.35,
  restaurant: 0.3,
  cafe: 0.25,
  hotel: 0.12,
  shop: 0.1,
  rental: 0.12,
  sauna: 0.06,
};

const UI_KEYS = ["menu", "map", "help"] as const;
const inHours = (h: number, [a, b]: [number, number]) => (a <= b ? h >= a && h < b : h >= a || h < b);
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
};

export interface RadioHook {
  update(dt: number, s: SimState, world: World, inside: boolean, hour: number): void;
  takesVenue(v: VenueData, hour: number): boolean;
  onKey(code: string, s: SimState): boolean;
}

const PANT_FULL = 6;

export class GameAudio {
  setScenarioTimers(v: { wallBase?: number; loylyT?: number; forestT?: number; dogT?: number }): void {
    if (v.wallBase !== undefined) this.wallBase = v.wallBase;
    if (v.loylyT !== undefined) this.loylyT = v.loylyT;
    if (v.forestT !== undefined) this.forestT = v.forestT;
    if (v.dogT !== undefined) this.dogT = v.dogT;
  }
  e: Engine | null = null;
  private ctx: AudioContext | null = null;
  private settings: AudioSettings = loadSettings();
  private listeners: ((s: AudioSettings) => void)[] = [];
  private ready = false;
  private buffers: Partial<Record<"babble" | "babble2" | "crackle", AudioBuffer>> = {};
  bank: Bank | null = null;
  private playlists = new Map<string, Playlist>();
  private override: {
    style: string;
    genre: GenreId;
    vol: number;
    seed: number;
    song: Song | null;
    t0: number;
  } | null = null;
  private wantKey = ["", ""];
  private wantV: (VenueEmitter | null)[] = [null, null];
  private wallBase = NaN;
  private warmT = 0;
  private gestured = false;

  private L!: {
    windBP: Smooth;
    wind: Fader;
    rumble: Smooth;
    rush: Fader;
    rushF: Smooth;
    hiss: Fader;
    hissF: Smooth;
    scrape: Fader;
    scrapeF: Smooth;
    chatter: Smooth;
    powder: Fader;
    traffic: Fader;
    village: Fader;
    crowd: Fader;
    crowdLP: Smooth;
    crowdPan: PannerNode;
    fire: Fader;
    firePan: PannerNode;
    mach: Fader;
    machPan: PannerNode;
    siren: Fader;
    sirenOsc: OscillatorNode;
    sirenPan: PannerNode;
    tin: Fader;
    drunkLP: Smooth;
    wet: Fader;
    dry: Smooth;
    wobble: Smooth;
    sway: Fader;
    musicSend: Smooth;
    sfxSend: Smooth;
    babbleSrcs: AudioBufferSourceNode[];
    crackleSrc: AudioBufferSourceNode | null;
    fireIn: GainNode;
    crowdIn: GainNode;
    villageIn: GainNode;
  };
  private music: MusicSlot[] = [];
  private veh: VSlot[] = [];

  private worldRef: World | null = null;
  private venues: VenueEmitter[] = [];
  private stations: Station[] = [];
  private liftType = new Map<string, LiftType>();

  private clock = 0;
  private slowT = 0;
  private lastMode = "";
  private lastDriveKind: string | null = null;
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
  venueMusicGain = 1;
  /** Turns down the music of the room the player is in; 1 is the room's own level. */
  roomMusicDown = 1;
  private loylyT = 10;
  private heartT = 0;
  private sirenT = 0;
  private sirenHi = false;
  private prev = {
    money: NaN,
    drinks: 0,
    pass: false,
    fun: 0,
    warmth: 100,
    time: 0,
    crashes: 0,
    venueLine: "",
  };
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
  updateMs = 0;

  constructor() {
    if (typeof window === "undefined") return;
    const kick = () => this.start();
    window.addEventListener("pointerdown", kick, true);
    window.addEventListener("keydown", kick, true);
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) {
        if (TOUCH) void this.ctx.suspend().catch(() => undefined);
      } else if (this.gestured) void this.ctx.resume().catch(() => undefined);
    });
  }

  start(): void {
    this.gestured = true;
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext({ latencyHint: "interactive" });
        void this.attach(this.ctx);
      }
      if (this.ctx.state !== "running" && !document.hidden) void this.ctx.resume().catch(() => undefined);
    } catch (err) {
      console.warn("[audio] unavailable", err);
    }
  }

  get state(): AudioContextState | "none" {
    return this.ctx ? this.ctx.state : "none";
  }

  async attach(ctx: BaseAudioContext): Promise<void> {
    const engine = new Engine(ctx, this.settings);
    this.e = engine;
    runIdle(() => engine.prepareEcho());
    this.bank = new Bank(ctx);
    this.build();
    this.ready = true;
    const [babble, babble2] = await Promise.all([renderBabble(ctx, 7, 8, 7), renderBabble(ctx, 5, 7, 99)]);
    Object.assign(this.buffers, {
      babble,
      babble2,
      crackle: crackleBuffer(ctx),
    });
    this.startBeds();
  }

  /** Told of every named sound, also when the sound itself is off. */
  heard: ((name: string, pos: Vec3Like | null | undefined, ref: number, pitch: number) => void) | null = null;

  play(name: string, pos?: Vec3Like | null, opts: PlayOpts = {}): boolean {
    this.heard?.(name, pos, opts.ref ?? 5, opts.pitch ?? 1);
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
        const walled = opts.outside && bus === e.amb && this.indoors && this.outsideIn;
        // a room's camera is not in the world: place the sound as heard from where the player went in
        const dx = walled ? this.cam[0] - this.door[0] : 0;
        const dy = walled ? this.cam[1] - this.door[1] : 0;
        const dz = walled ? this.cam[2] - this.door[2] : 0;
        const p = e.panner(pos.x + dx, pos.y + dy, pos.z + dz, opts.ref ?? 5, 1, 2000);
        if (walled) p.connect(walled);
        else {
          p.connect(bus);
          if (opts.reverb) p.connect(e.gain(opts.reverb, e.reverbIn));
        }
        out = p;
      }
      return playRecipe(e, name, t, out, opts);
    } catch (err) {
      console.warn("audio.play", name, err);
      return false;
    }
  }

  /** Like `play`, for a sound out in the world: dropped when the player is indoors or out of earshot. */
  playOutdoors(name: string, x: number, y: number, z: number, opts?: PlayOpts): boolean {
    if (this.indoors) return false;
    const m = this.cam;
    if (Math.hypot(x - m[0], y - m[1], z - m[2]) > (opts?.ref ?? 5) * EARSHOT_REFS) return false;
    return this.play(name, { x, y, z }, opts);
  }

  /** Engines that are not traffic. The owner updates its entry in place and clears `active` when it stops. */
  readonly motors: MotorLike[] = [];
  private indoors = false;
  private outsideIn: BiquadFilterNode | null = null;
  private still = false;

  private analyser: AnalyserNode | null = null;
  private abuf: Float32Array<ArrayBuffer> | null = null;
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

  get voices(): number {
    return this.e ? this.e.activeVoices : 0;
  }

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
    const S = (p: AudioParam, tc = 0.12, branch?: Fader) => new Smooth(c, p, tc, branch);
    const F = (g: GainNode, to: AudioNode | AudioParam, tc?: number) => new Fader(e, g, to, tc);
    const g0 = () => e.gain(0);
    this.outsideIn = wallInto(e);

    const white = e.gain(1);
    const brown = e.gain(1);
    this.loopSrc(e.white, white);
    this.loopSrc(e.brown, brown);

    const windG = g0();
    const windBP = e.filter("bandpass", 500, 0.9, windG);
    white.connect(windBP);
    const rumbleG = g0();
    brown.connect(e.filter("lowpass", 160, 0.7, rumbleG));

    const rushG = g0();
    const rushBP = e.filter("bandpass", 1400, 0.5, rushG);
    white.connect(e.filter("highpass", 600, 0.7, rushBP));

    const slide = e.gain(SLIDE_LEVEL, e.sfx);
    const hissG = g0();
    const hissBP = e.filter("bandpass", 1800, 0.6, e.filter("highpass", 350, 0.7, hissG));
    white.connect(hissBP);

    const scrapeG = g0();
    const scrapeAM = e.gain(1, scrapeG);
    const scrapeBP = e.filter("bandpass", 2800, 2.5, scrapeAM);
    white.connect(scrapeBP);
    const chatterDepth = e.gain(0, scrapeAM.gain);
    const lfo = c.createOscillator();
    lfo.type = "square";
    lfo.frequency.value = 32;
    lfo.connect(chatterDepth);
    lfo.start();

    const powderG = g0();
    brown.connect(e.filter("lowpass", 800, 0.7, powderG));

    const trafficG = g0();
    brown.connect(e.filter("lowpass", 110, 0.9, trafficG));

    const villageG = g0();
    const villageIn = e.gain(1, e.filter("lowpass", 900, 0.7, villageG));

    const crowdPan = e.panner(0, 0, 0, 6, 1);
    crowdPan.connect(e.amb);
    const crowdG = g0();
    const crowdLP = e.filter("lowpass", 3000, 0.7, crowdG);
    const crowdIn = e.gain(1, crowdLP);

    const firePan = e.panner(0, 0, 0, 3, 1.2);
    firePan.connect(e.amb);
    const fireG = g0();
    const fireIn = e.gain(1, e.filter("lowpass", 5000, 0.7, fireG));

    const machPan = e.panner(0, 0, 0, 8, 1);
    machPan.connect(e.amb);
    const machG = g0();
    brown.connect(e.filter("lowpass", 90, 4, machG));
    const motor = c.createOscillator();
    motor.type = "sawtooth";
    motor.frequency.value = 47;
    motor.connect(e.filter("lowpass", 220, 1, e.gain(0.25, machG)));
    motor.start();
    const whine = c.createOscillator();
    whine.frequency.value = 612;
    whine.connect(e.gain(0.012, machG));
    whine.start();
    const hum = c.createOscillator();
    hum.frequency.value = 100;
    hum.connect(e.gain(0.05, machG));
    hum.start();

    const sirenPan = e.panner(0, 0, 0, 10, 1);
    sirenPan.connect(e.sfx);
    const sirenG = g0();
    const sirenOsc = c.createOscillator();
    sirenOsc.type = "square";
    sirenOsc.frequency.value = 440;
    sirenOsc.connect(e.filter("lowpass", 2200, 0.7, sirenG));
    sirenOsc.start();

    const tinG = g0();
    const tin = c.createOscillator();
    tin.frequency.value = 6100;
    tin.connect(tinG);
    tin.start();

    const wind = F(windG, e.amb, 0.4);
    const rush = F(rushG, e.sfx, 0.15);
    const hiss = F(hissG, slide, 0.06);
    const scrape = F(scrapeG, slide, 0.06);
    const wet = F(e.wet, e.master, 0.5);

    this.L = {
      windBP: S(windBP.frequency, 0.5, wind),
      wind,
      rumble: F(rumbleG, e.amb, 0.5),
      rush,
      rushF: S(rushBP.frequency, 0.2, rush),
      hiss,
      hissF: S(hissBP.frequency, 0.08, hiss),
      scrape,
      scrapeF: S(scrapeBP.frequency, 0.1, scrape),
      chatter: S(chatterDepth.gain, 0.1, scrape),
      powder: F(powderG, slide, 0.08),
      traffic: F(trafficG, e.amb, 0.6),
      village: F(villageG, e.amb, 0.6),
      crowd: F(crowdG, crowdPan, 0.5),
      crowdLP: S(crowdLP.frequency, 0.3),
      crowdPan,
      fire: F(fireG, firePan, 0.4),
      firePan,
      mach: F(machG, machPan, 0.5),
      machPan,
      siren: F(sirenG, sirenPan, 0.3),
      sirenOsc,
      sirenPan,
      tin: F(tinG, e.post, 0.3),
      drunkLP: S(e.drunkLP.frequency, 0.4),
      wet,
      dry: S(e.dry.gain, 0.5),
      wobble: S(e.wobbleDepth.gain, 0.5, wet),
      sway: F(e.swayDepth, e.sway.pan, 0.5),
      musicSend: S(e.musicSend.gain, 0.5),
      sfxSend: S(e.sfxSend.gain, 0.5),
      babbleSrcs: [],
      crackleSrc: null,
      fireIn,
      crowdIn,
      villageIn,
    };

    this.buildMusicSlots();
    this.buildVehicleWaves();
    this.buildVehicleVoices(white);
  }

  private buildMusicSlots(): void {
    const e = this.e!;
    const c = e.ctx;
    const S = (p: AudioParam, tc = 0.12) => new Smooth(c, p, tc);

    this.congaM = new CongaMusic(e, this.bank!);
    this.congaM.hey = (x, y, z, delay, gain) => void this.play("congaHey", { x, y, z }, { gain, delay, pitch: 0.95 + Math.random() * 0.1 });
    for (let i = 0; i < 2; i++) {
      const pan = e.panner(0, 0, 0, 7, 1.1, 2000);
      pan.connect(this.congaM.duckNode);
      const g = e.gain(0);
      const lp = e.filter("lowpass", 600, 1.2, g);
      const player = new SongPlayer(c, this.bank!);
      player.out.connect(lp);
      const slot: MusicSlot = {
        player,
        key: "",
        songKey: "",
        v: null,
        inside: false,
        lp,
        lpS: S(lp.frequency, 0.25),
        g: S(g.gain, 0.3),
        valve: new Valve(g, pan, 3),
        pan,
      };
      player.onEnd = (song, t) => this.songEnded(slot, song, t);
      this.music.push(slot);
    }
  }

  private buildVehicleWaves(): void {
    const c = this.e!.ctx;
    const wave = (amps: number[]) => {
      const re = new Float32Array(amps.length + 1),
        im = new Float32Array(amps.length + 1);
      amps.forEach((a, i) => (im[i + 1] = a));
      return c.createPeriodicWave(re, im);
    };
    this.waves = {
      car: wave([0.6, 1, 0.35, 0.7, 0.2, 0.4, 0.12, 0.25, 0.08, 0.14, 0.05, 0.08]),
      diesel: wave([0.8, 0.9, 0.7, 0.75, 0.5, 0.55, 0.4, 0.4, 0.3, 0.3, 0.22, 0.22, 0.15, 0.15]),
      twostroke: wave([1, 0.25, 0.75, 0.2, 0.55, 0.18, 0.4, 0.15, 0.3, 0.12, 0.22, 0.1, 0.16]),
    };
  }

  private buildVehicleVoices(white: GainNode): void {
    const e = this.e!;
    const c = e.ctx;
    for (let i = 0; i < 3; i++) {
      const pan = e.panner(0, 0, 0, 6, 1, 2000);
      pan.connect(e.sfx);
      const sum = e.gain(1, pan);
      const engG = e.gain(0);
      const lp = e.filter("lowpass", 400, 2, engG);
      const osc = c.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 40;
      osc.connect(lp);
      osc.start();
      const tyreG = e.gain(0);
      const tyreBP = e.filter("bandpass", 500, 1, tyreG);
      white.connect(tyreBP);
      const eng = new Fader(e, engG, sum, 0.15);
      const tyre = new Fader(e, tyreG, sum, 0.15);
      this.veh.push({
        osc,
        freq: new Smooth(c, osc.frequency, 0.08, eng),
        lp: new Smooth(c, lp.frequency, 0.1, eng),
        eng,
        tyreF: new Smooth(c, tyreBP.frequency, 0.2, tyre),
        tyre,
        pan,
        ref: null,
        kind: -1,
        lx: 0,
        lz: 0,
        ld: 0,
        vr: 0,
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

  private cacheWorld(world: World): void {
    this.worldRef = world;
    const f = world.features;
    this.venues = f.venues.map((v) => {
      const pal = paletteFor(venueStyle(v.kind, v.name), v.name, v.id);
      const h = hash(v.id);
      return {
        v,
        x: v.door[0],
        z: v.door[1],
        y: world.heightAt(v.door[0], v.door[1]) + 1.6,
        pal,
        arena: venueHasTag(v.id, "arena"),
        leak: pal?.leak ?? 0,
        open: pal?.open ?? [0, 0],
        fire: v.kind === "bar" || v.kind === "club",
        rate: 0.96 + h * 0.08,
        offset: h * 30,
      };
    });
    this.playlists.clear();
    this.stations = [];
    for (const l of f.lifts) {
      this.liftType.set(l.id, l.type);
      if (l.type === "magic_carpet" || l.points.length < 2) continue;
      for (const pt of [l.points[0], l.points[l.points.length - 1]])
        this.stations.push({
          x: pt[0],
          z: pt[1],
          y: world.heightAt(pt[0], pt[1]) + 3,
          type: l.type,
        });
    }
  }

  update(dt: number, state: SimState, camera: THREE.Camera, world: World, info: AudioFrameInfo = { playing: true }): void {
    const e = this.e;
    if (!e || !this.ready) return;
    if (this.ctx && this.ctx.state !== "running") return;
    const t0 = performance.now();
    if (this.worldRef !== world) this.cacheWorld(world);
    dt = Math.min(dt, 0.1);
    this.clock += dt;
    const p = state.player;
    const hour = (state.time % 1440) / 60;
    const night = hour >= 19 || hour < 7;
    const inside = p.mode === "inside" || !!state.interior;
    const mode = p.mode;
    this.indoors = inside;
    this.door[0] = p.x;
    this.door[1] = p.y;
    this.door[2] = p.z;
    this.still = !!info.paused;
    this.stepPhase = info.stepPhase;

    const blackFade = this.listenAndDuck(camera, info, state);

    this.drunkFx(dt, state, blackFade);

    this.uiSounds(info);
    this.statEvents(state, inside);

    if (!info.playing) {
      this.updateMs = performance.now() - t0;
      return;
    }

    this.warmT -= dt;
    if (this.warmT <= 0 && this.bank) this.warmT = this.bank.warm() ? 0.12 : 1e9;

    this.slowT -= dt;
    if (this.slowT <= 0) {
      this.slowT = 0.1;
      this.slowScan(p.x, p.z, info.npcs);
    }

    const lt = p.liftId ? this.liftType.get(p.liftId) : undefined;
    this.windBeds(p, inside, hour, lt);

    this.playerSounds(dt, state, inside, lt);

    this.venueSounds(dt, state, inside, hour, night);
    this.congaM?.update(dt, this.cam);
    if (this.radio) {
      try {
        this.radio.update(dt, state, world, inside, hour);
      } catch (err) {
        console.warn("[radio]", err);
      }
    }

    this.liftSounds(dt, state, lt);

    this.trafficSounds(dt, state, info.paused ? undefined : info.npcs);
    this.ambientOneShots(dt, p, mode, inside, hour, night);

    this.lastMode = mode;
    this.updateMs = performance.now() - t0;
  }

  private listenAndDuck(camera: THREE.Camera, info: AudioFrameInfo, state: SimState): number {
    const e = this.e!;
    const m = camera.matrixWorld.elements;
    this.cam[0] = m[12];
    this.cam[1] = m[13];
    this.cam[2] = m[14];
    e.setListener(m[12], m[13], m[14], -m[8], -m[9], -m[10], m[4], m[5], m[6]);

    let duck = info.playing ? (info.paused ? 0.55 : 1) : 0;
    const b = state.blackout;
    let blackFade = 0;
    if (b) blackFade = b.t < 1.5 ? b.t / 1.5 : b.t < 3 ? 1 : Math.max(0, 1 - (b.t - 3) / 1.5);
    duck *= 1 - 0.75 * blackFade;
    e.setDuck(duck, info.playing ? 0.4 : 0.05);
    return blackFade;
  }

  private drunkFx(dt: number, state: SimState, blackFade: number): void {
    const L = this.L;
    const st = state.stats;
    const b = state.blackout;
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
    L.tin.set(b ? (b.t < 1.5 ? 0.04 * (b.t / 1.5) : b.t < 3 ? 0.045 : 0.045 * Math.max(0, 1 - (b.t - 3) / 1.5)) : hang > 0.6 ? 0.004 : 0, 0.3);
    if (intox > 68 || (b && b.t < 3)) {
      this.heartT -= dt;
      if (this.heartT <= 0) {
        const bpm = b ? 60 : 72 + (intox - 68) * 2;
        this.heartT = 60 / bpm;
        this.play("heartbeat", null, {
          bus: "ui",
          gain: 0.3 + clamp01((intox - 68) / 30) * 0.5,
        });
      }
    }
  }

  private windBeds(p: SimState["player"], inside: boolean, hour: number, lt: LiftType | undefined): void {
    const L = this.L;
    const mode = p.mode;
    const fell = clamp01((p.y - FELL_WIND_FROM) / FELL_WIND_SPAN);
    const gust = 0.5 + 0.5 * Math.sin(this.clock * 0.31) * Math.sin(this.clock * 0.173 + 1) + 0.2 * Math.sin(this.clock * 1.3);
    const spd = mode === "drive" ? 0 : p.speed;
    const onLift = mode === "lift";
    const inCabin = onLift && lt === "gondola";
    const out = inside ? 0.08 : inCabin ? 0.35 : mode === "drive" ? 0.3 : 1;
    const wg = wx.windGain;
    L.wind.set(out * (0.04 + 0.06 * fell + 0.07 * fell * gust + (onLift ? 0.04 : 0) + 0.02 * gust) * wg + (inside && wg > 1.5 ? 0.02 * (wg - 1) : 0));
    L.windBP.set(inside ? 250 : 380 + 500 * gust * (0.4 + fell) + (wg > 1.2 ? 300 * (wg - 1) * gust : 0));
    L.rumble.set(out * (0.04 + 0.08 * fell * gust));
    const skiRush = mode === "ski" && !p.butt;
    const rushAmt = skiRush
      ? Math.pow(clamp01((spd - 4) / 21), 1.3) * 1.15 * SLIDE_LEVEL
      : Math.pow(clamp01((spd - 3) / 28), 1.5) + (onLift ? 0.06 + 0.1 * fell : 0);
    L.rush.set(this.still ? 0 : out * 0.32 * rushAmt);
    L.rushF.set(skiRush ? 650 + spd * 85 : 900 + spd * 50);
    L.musicSend.set(inside ? 0.14 : 0.04);
    L.sfxSend.set(inside ? 0.12 : 0.05 + 0.06 * this.village);

    const v = this.village;
    L.traffic.set((inside ? 0.15 : mode === "drive" ? 0.3 : 1) * 0.06 * v);
    L.village.set(inside ? 0 : 0.09 * v * (hour >= 9 || hour < 2 ? 1 : 0.4));
  }

  private ambientOneShots(dt: number, p: SimState["player"], mode: SimState["player"]["mode"], inside: boolean, hour: number, night: boolean): void {
    const L = this.L;
    const v = this.village;
    if (!inside) {
      const n = this.crowdN;
      L.crowd.set(0.32 * Math.min(1, n / 7) * (night ? 1.2 : 1));
      L.crowdLP.set(2600);
      if (L.crowd.plugged) setPos(L.crowdPan, this.crowdX, p.y + 1.5, this.crowdZ);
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

    if (!inside) {
      this.forestT -= dt;
      if (this.forestT <= 0) {
        const forest = 1 - v;
        this.forestT = rnd(10, 26) / (0.3 + forest);
        if (forest > 0.4 && mode !== "drive") {
          const a = Math.random() * Math.PI * 2;
          const r = Math.random();
          if (r < 0.4)
            this.play("raven", this.around(p, a, rnd(60, 180), 30), {
              gain: 0.8,
              ref: 30,
              reverb: 0.5,
              bus: "amb",
            });
          else if (r < 0.7)
            this.play("treeCrack", this.around(p, a, rnd(30, 120), 4), {
              gain: 0.6,
              ref: 15,
              reverb: 0.6,
              bus: "amb",
            });
          else
            this.play("creak", this.around(p, a, rnd(10, 30), 6), {
              gain: 0.4,
              ref: 8,
              bus: "amb",
            });
        }
      }
      this.sledT -= dt;
      if (this.sledT <= 0) {
        this.sledT = rnd(45, 130);
        if (v < 0.7 && hour >= 9 && hour < 22 && mode !== "drive")
          this.play("sledDistant", this.around(p, Math.random() * 6.28, rnd(250, 550), 2), {
            gain: 0.9,
            ref: 70,
            reverb: 0.6,
            bus: "amb",
            pitch: rnd(0.9, 1.1),
          });
      }
      if (night) {
        this.dogT -= dt;
        if (this.dogT <= 0) {
          this.dogT = rnd(50, 130);
          this.play("dogHowl", this.around(p, Math.random() * 6.28, rnd(300, 600), 0), {
            gain: 0.55,
            ref: 120,
            reverb: 0.8,
            bus: "amb",
            pitch: rnd(0.85, 1.1),
          });
        }
      }
    }
  }

  private around(p: Vec3Like, a: number, r: number, dy: number): Vec3Like {
    const x = p.x + Math.cos(a) * r;
    const z = p.z + Math.sin(a) * r;
    return {
      x,
      y: (this.worldRef ? this.worldRef.heightAt(x, z) : p.y) + dy,
      z,
    };
  }

  private slowScan(px: number, pz: number, npcs: unknown): void {
    let dens = 0;
    let bar = 0;
    for (const v of this.venues) {
      const dx = v.x - px,
        dz = v.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 90000) {
        dens += 1 - Math.sqrt(d2) / 300;
        if (v.fire && d2 < 3600) bar = Math.max(bar, 1 - Math.sqrt(d2) / 60);
      }
    }
    this.village = clamp01(dens / 5);
    this.nearBar = bar;
    const bodies = (npcs as { ctx?: { bodies?: BodyLike[] } } | undefined)?.ctx?.bodies;
    this.bodies.length = 0;
    let n = 0,
      sx = 0,
      sz = 0;
    if (Array.isArray(bodies))
      for (const bd of bodies) {
        if (!bd || bd.role === "driver") continue;
        const dx = bd.x - px,
          dz = bd.z - pz;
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
    if (!Number.isNaN(pv.money) && !s.blackout) {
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
    const p = s.player;
    const mode = p.mode;
    const prev = this.lastMode;
    const vehicleKind = mode === "drive" ? (this.playerVehicle(s)?.kind ?? null) : null;
    const kicksled = vehicleKind === "kicksled";
    const leavingKicksled = prev === "drive" && this.lastDriveKind === "kicksled";

    if (prev && prev !== mode) this.modeChangeSounds(s, lt, prev, kicksled, leavingKicksled);
    if (mode === "drive") this.lastDriveKind = vehicleKind;
    else if (prev === "drive") this.lastDriveKind = null;
    if (mode === "lift") this.lastLiftType = lt;

    this.slideSounds(dt, s, lt, kicksled);

    this.footstepSounds(dt, s, inside);
  }

  private modeChangeSounds(s: SimState, lt: LiftType | undefined, prev: string, kicksled: boolean, leavingKicksled: boolean): void {
    const p = s.player;
    const mode = p.mode;
    if (mode === "crashed") {
      this.play("tumble", null, { gain: 0.9 });
      this.play("clatter", null, { delay: 0.35, gain: 0.8 });
      this.play("groan", null, {
        delay: 1.1,
        gain: 0.8,
        pitch: rnd(0.9, 1.15),
      });
    }
    if (mode === "inside" || prev === "inside") {
      const kind = mode === "inside" ? this.venueById(p.venueId ?? s.interior?.id)?.v.kind : undefined;
      this.play("door", null, {
        variant: kind === "shop" || kind === "rental" ? 1 : 0,
        gain: 0.8,
      });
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
    if (mode === "drive" && !kicksled) {
      this.play("door", null, { gain: 0.7 });
      this.play("engine", null, { delay: 0.5, gain: 0.8 });
    }
    if (prev === "drive" && !leavingKicksled) this.play("door", null, { gain: 0.7 });
  }

  private slideSounds(dt: number, s: SimState, lt: LiftType | undefined, kicksled: boolean): void {
    const L = this.L;
    const p = s.player;
    const mode = p.mode;
    const skiing = mode === "ski" || (mode === "lift" && !!lt && lt !== "gondola" && lt !== "chair_lift");
    let hiss = 0,
      hissF = 1500,
      scrape = 0,
      scrapeF = 2800,
      chatter = 0,
      powder = 0;
    if (this.still) {
      this.poleT = 0.2;
    } else if (skiing || kicksled) {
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
        if (mode === "ski" && !p.butt && spd > 1) {
          const sl = clamp01((Math.abs(Math.sin(p.yaw) * p.vz - Math.cos(p.yaw) * p.vx) / spd - 0.12) / 0.3);
          const carve = turn * sN * (1 - sl);
          hiss += 0.14 * carve * (offPiste ? 0.3 : 1);
          hissF += 600 * carve;
          scrape += 0.5 * sl * clamp01(spd / 6) * (offPiste ? 0.4 : 1);
          if (sl > 0.3) scrapeF = 1700 + spd * 40;
          chatter = Math.min(0.9, chatter + sl * 0.6);
          powder += offPiste ? 0.25 * sl * sN : 0;
        }
        powder = offPiste ? 0.3 * sN + 0.2 * turn * sN + 0.05 : 0;
      }
      if (mode === "ski") {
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
        if (p.grounded && spd > 0.4 && spd < 5 && !p.plough) {
          this.poleT -= dt;
          if (this.poleT <= 0) {
            this.poleT = 0.75;
            this.poleSide ^= 1;
            this.play("pole", null, {
              gain: 0.6,
              pitch: this.poleSide ? 1 : 0.92,
            });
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
  }

  private stepPhase: number | undefined;
  private walkedTo = 0;
  private footstepSounds(dt: number, s: SimState, inside: boolean): void {
    if (this.still) return;
    const p = s.player;
    const mode = p.mode;
    const phase = this.stepPhase ?? p.walkPhase;
    if (mode === "walk" || (inside && mode === "inside")) {
      const ix = s.interior ? s.interior.x : p.x,
        iz = s.interior ? s.interior.z : p.z;
      const moved = Math.hypot(ix - this.stepX, iz - this.stepZ);
      this.stepX = ix;
      this.stepZ = iz;
      const spd = moved < 5 && dt > 0 ? Math.max(s.interior ? 0 : p.speed, moved / dt) : p.speed;
      let step = Math.floor(phase / Math.PI);
      if (s.interior) {
        if (moved < 5) this.stepDist += moved;
        step = Math.floor(this.stepDist / 0.7);
      }
      const carried = !s.interior && Math.abs(p.walkPhase - this.walkedTo) < 0.3;
      if (step !== this.lastStep && !carried && spd > 0.3 && spd < 15) {
        const wade = inside ? 0 : (p.wade ?? 0);
        const variant = wade > 0.15 ? 4 : inside ? 2 : p.onRoad || wx.squeak ? 0 : p.pisteId ? 3 : 1;
        this.play("step", null, {
          variant,
          gain: 0.35 + clamp01(spd / 6) * 0.5 + wade * 0.3,
          pitch: rnd(0.92, 1.08),
          speed: spd,
        });
      }
      if (step !== this.lastStep) this.walkedTo = p.walkPhase;
      this.lastStep = step;
      const running = spd > 4.2 && !rideNow.me;
      this.runT = running ? Math.min(PANT_FULL, this.runT + dt) : Math.max(0, this.runT - dt * 2);
      if (running && this.runT > 2.5) {
        this.breathT -= dt;
        if (this.breathT <= 0) {
          this.breathT = 0.5;
          this.breathIn ^= 1;
          this.play("breath", null, {
            variant: this.breathIn,
            gain: Math.min(1, (this.runT - 2) / 4),
          });
        }
      }
    } else this.lastStep = Math.floor(phase / Math.PI);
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

  private playerVehicle(s: SimState): {
    kind: string;
    speed: number;
    x: number;
    y: number;
    z: number;
    wspin?: number;
    drift?: number;
  } | null {
    const dr = s.drive;
    if (!dr || dr.current < 0) return null;
    return dr.vehicles.find((v) => v.id === dr.current) ?? null;
  }

  private venueSounds(dt: number, s: SimState, inside: boolean, hour: number, night: boolean): void {
    const L = this.L;
    const e = this.e!;
    const p = s.player;
    const lx = p.x,
      lz = p.z;
    const ins = inside ? this.venueById(p.venueId ?? s.interior?.id) : null;
    const m = this.camPos();
    const now = e.ctx.currentTime;
    const wall = this.wall();
    const gig = gigOn(hour);

    const bandOv = !!this.override && !!ins?.arena && gig && BAND_STYLES.test(this.override.style);
    const fireV = this.pickVenueWants(inside, hour, lx, lz, ins, gig, bandOv);

    this.tickMusicSlots(inside, hour, night, gig, bandOv, lx, lz, m, wall, now);

    if (inside) {
      this.insideRoomSounds(dt, ins, hour, gig, m);
      return;
    }
    e.setSpace("out");
    if (fireV) {
      L.fire.set(0.5);
      if (L.fire.plugged) setPos(L.firePan, fireV.x + 2.4, fireV.y - 0.8, fireV.z);
    } else L.fire.set(0);
  }

  private pickVenueWants(inside: boolean, hour: number, lx: number, lz: number, ins: VenueEmitter | null, gig: boolean, bandOv: boolean): VenueEmitter | null {
    const want = this.wantKey,
      wantV = this.wantV;
    want[0] = want[1] = "";
    wantV[0] = wantV[1] = null;
    let da = 1e9,
      db = 1e9;
    if (inside) {
      if (this.override && !bandOv) want[0] = "jb";
      else if (ins?.pal && !this.radio?.takesVenue(ins.v, hour)) want[0] = ins.v.id;
      wantV[0] = ins;
    }
    let fireV: VenueEmitter | null = null,
      fd = 30 * 30;
    for (const v of this.venues) {
      const dx = v.x - lx,
        dz = v.z - lz;
      const d2 = dx * dx + dz * dz;
      if (!inside && v.fire && d2 < fd) {
        fd = d2;
        fireV = v;
      }
      if (inside || !v.pal || v.leak <= 0 || d2 > 110 * 110 || !(inHours(hour, v.open) || (v.arena && gig))) continue;
      if (this.radio?.takesVenue(v.v, hour)) continue;
      if (d2 < da) {
        want[1] = want[0];
        wantV[1] = wantV[0];
        db = da;
        want[0] = v.v.id;
        wantV[0] = v;
        da = d2;
      } else if (d2 < db) {
        want[1] = v.v.id;
        wantV[1] = v;
        db = d2;
      }
    }
    return fireV;
  }

  private tickMusicSlots(
    inside: boolean,
    hour: number,
    night: boolean,
    gig: boolean,
    bandOv: boolean,
    lx: number,
    lz: number,
    m: number[],
    wall: number,
    now: number,
  ): void {
    const want = this.wantKey,
      wantV = this.wantV;
    for (const slot of this.music) if (slot.key && slot.key !== want[0] && slot.key !== want[1]) this.releaseSlot(slot);
    for (let k = 0; k < 2; k++) {
      if (!want[k] || this.music.some((q) => q.key === want[k])) continue;
      const free = this.music.find((q) => !q.key);
      if (!free) continue;
      free.key = want[k];
      free.songKey = "";
    }

    for (const slot of this.music) {
      slot.valve.flow(!!slot.key);
      if (!slot.key) {
        slot.g.set(0);
        continue;
      }
      const k = slot.key === want[0] ? 0 : 1;
      const v = wantV[k];
      slot.v = v;
      slot.inside = inside;
      this.feedSlot(slot, v, wall, now, hour);
      slot.player.tick(now);
      if (inside) {
        const pal = v?.pal;
        const late = pal && !inHours(hour, pal.open) && !(v?.arena && gig) ? 0.35 : 1;
        const ov = this.override?.vol ?? 1;
        const lvl = slot.key === "jb" ? (pal?.level ?? 0.75) * ov * 0.85 : bandOv ? 0.68 * ov : (pal?.level ?? 0) * late * this.venueMusicGain;
        slot.g.set(lvl * this.roomMusicDown, 0.4);
        slot.lpS.set(v?.v.kind === "sauna" ? 300 : 16000, 0.35);
        setPos(slot.pan, m[0], m[1], m[2]);
        continue;
      }
      if (!v) {
        slot.g.set(0);
        continue;
      }
      const dist = Math.hypot(v.x - lx, v.z - lz);
      const occ = v.arena && gig ? 1 : bustle(v.v.kind as InteriorKind, hour);
      const busy = 0.35 + 0.65 * occ;
      const boost = night && (v.v.kind === "bar" || v.v.kind === "club") ? 1.25 : 1;
      // (never louder at the door than inside: the leak tops out a few dB under the inside level)
      const leak = v.arena && gig ? 1.3 : v.leak;
      slot.g.set(Math.min(leak * busy * boost, v.arena && gig ? 0.9 : (v.pal?.level ?? 0.5) * 0.75 + 0.15) * (1 - clamp01((dist - 80) / 30)) * 0.62);
      const near = clamp01(1 - dist / 35);
      const door = clamp01(1 - dist / 6);
      slot.lpS.set(170 + 2300 * Math.pow(near, 2.2) + 2500 * door * door);
      setPos(slot.pan, v.x, v.y, v.z);
    }
  }

  private insideRoomSounds(dt: number, ins: VenueEmitter | null, hour: number, gig: boolean, m: number[]): void {
    const L = this.L;
    const e = this.e!;
    const kind = ins?.v.kind;
    e.setSpace(ins?.pal?.room ?? (kind === "sauna" ? "small" : "room"));
    const occ = kind ? (ins?.arena && gig ? 1 : bustle(kind as InteriorKind, hour)) : 0.5;
    L.crowd.set((CHATTER[kind ?? "hotel"] ?? 0.1) * (0.25 + occ) * ROOM_CHATTER);
    L.crowdLP.set(3600);
    if (L.crowd.plugged) setPos(L.crowdPan, m[0], m[1], m[2]);
    // sauna stove crackle, otherwise no fire
    L.fire.set(kind === "sauna" ? 0.35 : 0);
    if (L.fire.plugged) setPos(L.firePan, m[0] + 1.5, m[1] - 0.5, m[2]);
    this.insideT -= dt;
    if (this.insideT <= 0) {
      this.insideT = rnd(1.5, 5) / (0.4 + occ);
      const pos = {
        x: m[0] + rnd(-7, 7),
        y: m[1] + rnd(-0.6, 0.2),
        z: m[2] + rnd(-7, 7),
      };
      const r = Math.random();
      if (kind === "bar" || kind === "club" || kind === "restaurant") {
        if (r < 0.45)
          this.play("glass", pos, {
            gain: 0.7,
            ref: 3,
            variant: kind === "restaurant" ? 1 : 0,
          });
        else if (r < 0.7)
          this.play("laugh", pos, {
            gain: 0.75,
            ref: 3,
            pitch: rnd(0.8, 1.25),
          });
        else if (r < 0.8 && kind === "bar" && occ > 0.5) this.play("kippis", pos, { gain: 0.6, ref: 3 });
        else if (r < 0.9 && kind === "restaurant") this.play("cutlery", pos, { gain: 0.6, ref: 3 });
      } else if ((kind === "cafe" || kind === "hotel") && r < 0.5)
        this.play(r < 0.25 ? "cutlery" : "glass", pos, {
          gain: 0.4,
          pitch: 0.7,
          ref: 3,
          variant: 1,
        });
    }
    if (kind === "sauna") {
      this.loylyT -= dt;
      if (this.loylyT <= 0) {
        this.loylyT = rnd(14, 30);
        this.play("hiss", { x: m[0] + 1.5, y: m[1] - 0.3, z: m[2] }, { gain: 0.6, ref: 2 });
      }
    }
  }

  private feedSlot(slot: MusicSlot, v: VenueEmitter | null, wall: number, now: number, hour: number): void {
    let song: Song | null = null;
    let start = 0;
    const o = this.override;
    const band = !!v?.arena && gigOn(hour) && (!o || BAND_STYLES.test(o.style));
    if (slot.key === "jb" && o && !band) {
      if (!o.song || now > o.t0 + o.song.dur + 2) {
        o.song = makeSong(o.genre, o.seed++);
        o.t0 = now + 0.15;
      }
      song = o.song;
      start = wall + (o.t0 - now);
    } else if (v && band) {
      const bn = bandNow((wall + 0.5) * 1000);
      if (bn.playing) {
        song = bandSong(bn.song.style, bn.song.name, BAND_SONG_S);
        start = wall + 0.5 - bn.t;
      }
    } else if (v?.pal) {
      let pl = this.playlists.get(v.v.id);
      if (!pl) {
        pl = new Playlist(v.v.id, v.pal);
        this.playlists.set(v.v.id, pl);
      }
      const at = pl.at(wall + 0.5);
      song = at.song;
      start = at.start;
    }
    if (!song) return;
    const key = song.id + "@" + Math.round(start * 10);
    if (key === slot.songKey) return;
    slot.songKey = key;
    slot.player.start(song, now + (start - wall));
  }

  private releaseSlot(slot: MusicSlot): void {
    slot.key = "";
    slot.songKey = "";
    slot.v = null;
    slot.player.stop(0.4);
    slot.g.set(0);
  }

  private songEnded(slot: MusicSlot, song: Song, t: number): void {
    const v = slot.v;
    const e = this.e!;
    const delay = Math.max(0, t - e.ctx.currentTime) + 0.25;
    if (slot.key === "jb" && !song.live) return;
    const amt = song.live ? 1 : (v?.pal?.applause ?? 0);
    if (amt <= 0) return;
    if (slot.inside) {
      if (song.live) return;
      this.play("applause", null, { delay, gain: 0.35 * amt, bus: "amb" });
      if (Math.random() < amt)
        this.play("cheer", null, {
          delay: delay + 0.2,
          gain: 0.3 * amt,
          bus: "amb",
        });
      return;
    }
    if (!v) return;
    const d = Math.hypot(v.x - this.cam[0], v.z - this.cam[2]);
    if (d > 45) return;
    const pos = { x: v.x, y: v.y, z: v.z };
    this.play("applause", pos, { delay, gain: 0.6 * amt, ref: 6, bus: "amb" });
    this.play("cheer", pos, {
      delay: delay + 0.15,
      gain: 0.7 * amt,
      ref: 6,
      bus: "amb",
    });
  }

  private wall(): number {
    const c = this.e!.ctx;
    const offline = typeof OfflineAudioContext !== "undefined" && c instanceof OfflineAudioContext;
    const real = Date.now() / 1000 - c.currentTime;
    if (Number.isNaN(this.wallBase) || (!offline && Math.abs(real - this.wallBase) > 1)) this.wallBase = real;
    return this.wallBase + c.currentTime + this.wallSkip;
  }
  wallSkip = 0;

  setInteriorMusic(style: string | null, vol = 1): void {
    if (!style) {
      this.override = null;
      return;
    }
    if (this.override && this.override.style === style) {
      this.override.vol = vol;
      return;
    }
    this.override = {
      style,
      genre: STYLE_GENRE[style] ?? "schlager",
      vol,
      seed: Math.floor(Math.random() * 1e6),
      song: null,
      t0: 0,
    };
    for (const sl of this.music) if (sl.key === "jb") sl.songKey = "";
  }

  radio: RadioHook | null = null;
  get musicDuck(): GainNode | null {
    return this.congaM?.duckNode ?? null;
  }
  get listenerPos(): number[] {
    return this.cam;
  }
  get interiorMusicOn(): boolean {
    return !!this.override;
  }

  private congaM: CongaMusic | null = null;
  congaLines(lines: CongaLine[], room: string): void {
    this.congaM?.setLines(lines, room);
  }
  get congaAudible(): boolean {
    return !!this.congaM?.audible && !this.settings.muted && this.settings.music > 0.02;
  }
  get congaInfo(): CongaMusic["info"] | null {
    return this.congaM?.info ?? null;
  }

  private mainPlayer(): SongPlayer | null {
    let heard: SongPlayer | null = null;
    for (const q of this.music) {
      if (!q.key) continue;
      if (q.inside) return q.player;
      heard ??= q.player;
    }
    return heard;
  }
  musicBeat(): number {
    const p = this.mainPlayer();
    return p ? p.beat() : 0;
  }
  musicBar(): number {
    const p = this.mainPlayer();
    return p ? p.barPos() : 0;
  }
  /** Beats a minute, four to a bar; 0 when nothing plays. */
  musicBpm(): number {
    const s = this.mainPlayer()?.song;
    return s ? 240 / s.barLen : 0;
  }
  get nowPlaying(): {
    key: string;
    inside: boolean;
    song: string;
    genre: string;
    title: string;
    bpm: number;
    key0: number;
    minor: boolean;
    pos: number;
    gain: number;
  }[] {
    return this.music.map((q) => {
      const s = q.player.song;
      return {
        key: q.key,
        inside: q.inside,
        song: s?.id ?? "",
        genre: s ? genreName(s.genre) : "",
        title: s?.title ?? "",
        bpm: s?.bpm ?? 0,
        key0: s?.key ?? 0,
        minor: !!s?.minor,
        pos: Math.round(q.player.pos()),
        gain: +q.g.param.value.toFixed(3),
      };
    });
  }
  get musicSources(): { now: number; peak: number } {
    return { now: musicStats.sources, peak: musicStats.peak };
  }
  private cam = [0, 0, 0];
  private door = [0, 0, 0];
  private camPos(): number[] {
    return this.cam;
  }

  private liftSounds(dt: number, s: SimState, lt: LiftType | undefined): void {
    const L = this.L;
    if (this.still) {
      L.mach.set(0);
      return;
    }
    const p = s.player;
    let best: Station | null = null,
      bd = 80 * 80;
    for (const st of this.stations) {
      const dx = st.x - p.x,
        dz = st.z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bd) {
        bd = d2;
        best = st;
      }
    }
    if (best && p.mode !== "inside") {
      const big = best.type === "gondola" || best.type === "chair_lift";
      L.mach.set((big ? 0.55 : 0.25) * (1 - Math.sqrt(bd) / 80));
      if (L.mach.plugged) setPos(L.machPan, best.x, best.y, best.z);
      this.machT -= dt;
      if (this.machT <= 0) {
        this.machT = big ? rnd(2.2, 4) : rnd(4, 8);
        if (bd < 50 * 50)
          this.play(big ? "clunk" : "creak", best, {
            gain: big ? 0.6 : 0.3,
            ref: 8,
            bus: "amb",
          });
      }
    } else L.mach.set(0);

    if (p.mode === "lift") {
      const idx = Math.floor(p.liftS / 60);
      if (this.towerIdx >= 0 && idx !== this.towerIdx && (lt === "chair_lift" || lt === "gondola")) {
        this.play("clack", null, {
          gain: lt === "gondola" ? 0.35 : 0.6,
          pitch: rnd(0.95, 1.05),
        });
        if (lt === "chair_lift") this.play("creak", null, { delay: 0.4, gain: 0.35 });
      }
      this.towerIdx = idx;
      this.creakT -= dt;
      if (this.creakT <= 0) {
        this.creakT = rnd(3, 7);
        if (lt === "chair_lift" || lt === "gondola")
          this.play("creak", null, {
            gain: lt === "gondola" ? 0.2 : 0.3,
            pitch: rnd(0.8, 1.3),
          });
      }
    }
  }

  private trafficSounds(dt: number, s: SimState, npcs: unknown): void {
    const L = this.L;
    const p = s.player;
    const lx = p.x,
      lz = p.z;
    const vs = npcs as
      | {
          vehicles?: {
            list?: VLike[];
            groomers?: VLike[];
            police?: VLike | null;
            props?: VLike[];
          };
        }
      | undefined;
    const list = vs?.vehicles?.list;
    const groomers = vs?.vehicles?.groomers;
    const police = vs?.vehicles?.police ?? null;

    const own = p.mode === "drive" && !this.still ? this.playerVehicle(s) : null;
    const want = this.want;
    const wd = this.wd;
    want[0] = want[1] = want[2] = null;
    wd[0] = wd[1] = wd[2] = 150 * 150;
    const first = own ? 1 : 0;
    const consider = (v: VLike) => {
      if (!v || v.active === false) return;
      const dx = v.x - lx,
        dz = v.z - lz;
      const d2 = dx * dx + dz * dz;
      if (typeof v.honkT === "number") {
        const last = this.honks.get(v) ?? v.honkT;
        if (v.honkT > last + 1 && d2 < 90 * 90)
          this.play(
            "horn",
            { x: v.x, y: v.y + 1, z: v.z },
            {
              gain: 0.7,
              ref: 8,
              variant: v.type === 2 || v.type === 4 ? 2 : 0,
            },
          );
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
    if (Array.isArray(vs?.vehicles?.props)) for (const v of vs.vehicles.props) consider(v);
    if (!this.indoors && !this.still) for (const v of this.motors) consider(v);

    for (let i = 0; i < 3; i++) {
      const slot = this.veh[i];
      if (i === 0 && own) {
        const kind =
          own.kind === "snowmobile" ? 3 : own.kind === "snowcat" ? 5 : own.kind === "kicksled" ? -2 : own.kind === "van" || own.kind === "police" ? 2 : 0;
        this.driveSlot(slot, own, kind, Math.abs(own.speed) + (own.wspin ?? 0) * 1.3, dt, true, own.drift ?? 0, own.wspin ?? 0);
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

    if (police && police.active !== false) {
      L.siren.set(0.22);
      this.sirenT -= dt;
      if (this.sirenT <= 0 && L.siren.plugged) {
        this.sirenT = 0.55;
        this.sirenHi = !this.sirenHi;
        L.sirenOsc.frequency.setValueAtTime(this.sirenHi ? 580 : 435, this.e!.ctx.currentTime);
      }
      if (L.siren.plugged) setPos(L.sirenPan, police.x, police.y + 2, police.z);
    } else L.siren.set(0);
  }

  private want: (VLike | null)[] = [null, null, null];
  private waves: {
    car: PeriodicWave;
    diesel: PeriodicWave;
    twostroke: PeriodicWave;
  } | null = null;
  private sledT = 30;
  private wd = [0, 0, 0];

  private driveSlot(slot: VSlot, v: { x: number; y: number; z: number }, kind: number, spd: number, dt: number, own: boolean, slide = 0, wspin = 0): void {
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
      const w = this.waves;
      if (w) slot.osc.setPeriodicWave(kind === 3 || kind === ROTOR ? w.twostroke : kind === 2 || kind === 4 || kind === 5 ? w.diesel : w.car);
      else slot.osc.type = kind === 3 || kind === ROTOR ? "sawtooth" : kind === 2 || kind === 4 || kind === 5 ? "square" : "sawtooth";
    }
    const dist = Math.hypot(v.x - m[0], v.z - m[2]);
    if (dt > 0) slot.vr += ((dist - slot.ld) / dt - slot.vr) * Math.min(1, dt * 6);
    slot.ld = dist;
    const dop = own ? 1 : Math.min(1.3, Math.max(0.75, 343 / (343 + slot.vr)));
    let f = 0,
      lp = 400,
      eng = 0,
      tyre = 0,
      tyreF = 500;
    if (kind === 3) {
      f = 70 + Math.min(200, spd * 8);
      lp = 1800;
      eng = 0.22;
      tyre = 0.05 + spd * 0.004;
      tyreF = 300;
    } else if (kind === ROTOR) {
      f = 185 + spd * 7;
      lp = 2600;
      eng = 0.15;
      tyre = 0.05;
      tyreF = 3200;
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
      const gear = Math.min(4, Math.floor(spd / 7));
      const frac = (spd - gear * 7) / 7;
      f = 30 + 26 * clamp01(frac) + gear * 6;
      lp = 300 + spd * 22;
      eng = 0.3;
      tyre = 0.04 + spd * 0.006;
      tyreF = 450 + spd * 15;
    }
    // a little combustion unevenness so idling engines don't sound like a synth
    slot.eng.set(own ? eng * 0.6 : eng);
    slot.freq.set(f * dop * (1 + 0.012 * Math.sin(this.clock * 7.3 + slot.lx) * Math.sin(this.clock * 2.1)));
    slot.lp.set(lp);
    if (slide > 1 || wspin > 0.5) {
      const sc = Math.min(1, Math.max(0, (slide - 1) / 6)),
        sp = Math.min(1, wspin / 8);
      tyre += 0.16 * sc + 0.12 * sp;
      tyreF = tyreF * (1 - 0.35 * sc) + 900 * sp;
    }
    slot.tyre.set(tyre);
    slot.tyreF.set(tyreF * dop);
    if (slot.eng.plugged || slot.tyre.plugged) setPos(slot.pan, v.x, v.y + 0.8, v.z);
  }
}

export const audio = new GameAudio();

if (typeof location !== "undefined" && (location.search.includes("debug") || import.meta.env?.DEV)) Object.assign(window, { __leviAudio: audio });
