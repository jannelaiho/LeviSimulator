/**
 * (radio) Radio Poronkusema in the game: where it is heard, how it sounds there, reception, subtitles, the toggle.
 *
 *   sources   your vehicle with a cab (car, van, taxi, pickup, poliisi van, snowcat; not snowmobiles / kick sleds)
 *             while the engine runs (= at the wheel), as a passenger, in a taxi; on by default at a low volume.
 *             K at the wheel cycles low -> loud -> off (one-time hint; touch: toggleRadio() in src/radio/api.ts).
 *             Venues where a radio fits (rental shops, kiosks, cafés in the morning, fast food by day, pubs and
 *             après bars before their own music starts, restaurants at lunch): the radio replaces the venue's
 *             house playlist (src/audio/index.ts asks takesVenue()) and gives way to the jukebox / DJ / band /
 *             karaoke (interior overrides) and ducks under conga lines. Lift bottom stations: a little radio in
 *             the operator's hut, 9-17. Other players' cars with a cab: audible, muffled, when close.
 *   sound     one programme feed (src/radio/feed.ts) tapped by every speaker: car (small-speaker EQ, crash cut,
 *             reception static, a faint second station bleeding in), venue (through the walls -> the door ->
 *             the room's reverb), hut (tinny, positional), remote car (windows shut: low-passed, positional).
 *             All on the music bus (music volume, mute, iOS unlock as the rest of the game).
 *   sync      programme time = the shared clock (congaClock: the server clock online) -> heard context time with
 *             the output latency compensated (as the conga music), so two players in one car hear the same bar.
 *   cost      nothing is synthesised while no speaker is audible (the feed stops after 2 s of silence).
 *   speech    presenter mumble (voice.ts) + the existing subtitle strip, radio-styled, only while you can hear it.
 */
import { audio } from "../audio";
import { clamp01, setPos, Smooth, type Engine } from "../audio/engine";
import type { Bank } from "../audio/bank";
import { paletteFor } from "../audio/playlist";
import { congaClock } from "../player/emotes";
import type { SimState } from "../sim/types";
import type { LiftType, VenueData, World } from "../types";
import { venueStyle, type VenueStyle } from "../sim/venueStyle";
import { VEHICLE_SPECS } from "../sim/vehicle";
import type { VehicleKind } from "../sim/driveTypes";
import { subtitles, type Sub } from "../ui/subtitles";
import { RADIO_GRAPH_DELAY, RadioFeed } from "./feed";
import { itemAt, LIBRARY, PRESENTERS, seasonAt, songOf, STATION, type Item } from "./station";
import { EMPTY_WORLD, lyricFor, scriptFor, type Line, type RadioWorld } from "./scripts";
import { Talker } from "./voice";
import { gatherWorld, watch, type RadioWiring } from "./world";
import { setRadioCtl } from "./api";

export type { RadioWiring } from "./world";

const PREF_KEY = "levi.radio.v1";
interface Pref {
  /** 0 off, 1 low, 2 loud */
  vol: number;
  hinted: boolean;
  subs: boolean;
}
function loadPref(): Pref {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? "{}") as Partial<Pref>;
    return { vol: typeof p.vol === "number" ? Math.max(0, Math.min(2, p.vol | 0)) : 1, hinted: !!p.hinted, subs: p.subs !== false };
  } catch {
    return { vol: 1, hinted: false, subs: true };
  }
}

const CAR_LEVEL = [0, 0.3, 0.62];
/** venue styles that have a radio on, and when (game hours [from, to)) */
const VENUE_RADIO: Partial<Record<VenueStyle, [number, number]>> = {
  rental: [8, 19],
  kiosk: [6, 24],
  cafe: [7, 13],
  fastfood: [10, 17],
  pub: [10, 14],
  apres: [10, 12],
  lappish: [11, 14],
  shop: [9, 12],
};
const inHours = (h: number, [a, b]: [number, number]) => (a <= b ? h >= a && h < b : h >= a || h < b);
const VKINDS = ["car", "van", "taxi", "pickup", "police", "snowmobile", "kicksled", "snowcat"] as const;
/** the transmitter: a mast above the village (Sirkka); the fell shadows the far side */
const MAST = { x: -1450, z: -1800, h: 70 };

interface ShownSub {
  sub: Sub;
  ttl: number;
}

export class RadioSystem {
  private e: Engine | null = null;
  private feed: RadioFeed | null = null;
  pref: Pref = loadPref();
  private w: RadioWiring = {};
  private world: World | null = null;
  // speakers
  private car!: {
    g: Smooth;
    cut: GainNode;
    stat: Smooth;
    statSrc: AudioBufferSourceNode | null;
    statIn: GainNode;
    bleed: Talker;
    bleedG: Smooth;
    bleedOn: boolean;
  };
  private ven!: { g: Smooth; lp: Smooth; pan: PannerNode };
  private hut!: { g: Smooth; pan: PannerNode };
  private rem!: { g: Smooth; pan: PannerNode };
  private built = false;
  private idle = 0;
  // state
  private heardOff: number | null = null;
  private q = 1;
  private qT = 0;
  private crashes = -1;
  private cutT = 0;
  private hearing = 0;
  private lastItem = "";
  private lines: Line[] = [];
  private lineI = 0;
  private subs: ShownSub[] = [];
  private lyricKey = "";
  private stations: { x: number; z: number; y: number }[] = [];
  private venues: { v: VenueData; style: VenueStyle; x: number; z: number; y: number; level: number }[] = [];
  private toastFn: ((t: string) => void) | null = null;
  /** debug */
  readonly info = {
    car: 0,
    venue: 0,
    hut: 0,
    remote: 0,
    q: 1,
    active: false,
    item: "",
    song: "",
    songPos: 0,
    prog: 0,
    offset: 0,
    lagMs: 0,
    hearing: 0,
    updateMs: 0,
  };
  /** a world snapshot for the current speech item (tests can read it) */
  lastWorld: RadioWorld = EMPTY_WORLD;
  /** debug: force the hearing (subtitles) on */
  forceHear = false;
  /** debug: seconds added to the programme clock (seek) */
  debugShift = 0;
  private progNow(): number {
    return congaClock.now() / 1000 + this.debugShift;
  }
  /** debug: jump the programme to `lead` s before the next item of a kind ("news", "link", "ad", "special", "ident", "song") */
  seek(kind: string, lead = 1): string {
    let p = this.progNow();
    for (let n = 0; n < 200; n++) {
      const { next } = itemAt(p);
      if (next.kind === kind) {
        this.debugShift += next.start - lead - this.progNow();
        return `${next.kind}@${next.block}:${next.idx}`;
      }
      p = next.start + 0.01;
    }
    return "";
  }

  wire(w: RadioWiring): void {
    Object.assign(this.w, w);
    if (w.toast) this.toastFn = w.toast;
  }

  // ------------------------------------------------------------------ hooks called by src/audio/index.ts

  /** Does the radio play in this venue now (instead of its house playlist)? */
  takesVenue(v: VenueData, hour: number): boolean {
    const st = venueStyle(v.kind, v.name);
    const hrs = VENUE_RADIO[st];
    return !!hrs && inHours(hour, hrs);
  }

  /** K at the wheel / in a cab: low -> loud -> off. Returns true if it took the key. */
  onKey(code: string, s: SimState): boolean {
    if (code !== "KeyK" || !this.inCab(s)) return false;
    this.toggle();
    return true;
  }

  /** cycle the car radio (touch button, K) */
  toggle(): number {
    this.pref.vol = (this.pref.vol + 1) % 3;
    this.save();
    const name = `${STATION.name} ${STATION.freq}`;
    this.toastFn?.(this.pref.vol === 0 ? "Radio off. Just the engine and your thoughts." : this.pref.vol === 1 ? `${name}, quietly.` : `${name}, loud.`);
    return this.pref.vol;
  }

  private save(): void {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(this.pref));
    } catch {
      /* private mode */
    }
  }

  /** in a vehicle with a cab (driving it, riding along, in a taxi) */
  inCab(s: SimState): boolean {
    const p = s.player;
    if (p.mode !== "drive") return false;
    const d = s.drive;
    if (!d) return false;
    if (d.current >= 0) {
      const v = d.vehicles.find((q) => q.id === d.current);
      return !!v && !!VEHICLE_SPECS[v.kind]?.enclosed;
    }
    if (d.ride) return !!VEHICLE_SPECS[d.ride.kind]?.enclosed;
    return d.taxi?.phase === "riding";
  }

  private build(e: Engine): void {
    const c = e.ctx;
    this.e = e;
    // car: small-speaker EQ -> cut (crash) -> level -> music bus; static and the bleed join after the EQ
    const carG = e.gain(0, e.music);
    const cut = e.gain(1, carG);
    const lp = e.filter("lowpass", 9000, 0.7, cut);
    const pk = c.createBiquadFilter();
    pk.type = "peaking";
    pk.frequency.value = 2600;
    pk.gain.value = 3;
    pk.Q.value = 0.8;
    pk.connect(lp);
    const hp = e.filter("highpass", 85, 0.7, pk);
    const statIn = e.gain(0, cut);
    const statBp = e.filter("bandpass", 2100, 0.6, statIn);
    const bleedG = e.gain(0, cut);
    const bleedBp = e.filter("bandpass", 1100, 1.2, bleedG);
    const bleed = new Talker(c, bleedBp, 0.35);
    this.car = {
      g: new Smooth(c, carG.gain, 0.25),
      cut,
      stat: new Smooth(c, statIn.gain, 0.05),
      statSrc: null,
      statIn: statBp as unknown as GainNode,
      bleed,
      bleedG: new Smooth(c, bleedG.gain, 0.4),
      bleedOn: false,
    };
    this.carIn = hp;
    // venue: through the walls (low-pass) / the room; ducked by conga lines like the venue music
    const duck = audio.musicDuck ?? e.music;
    const vpan = e.panner(0, 0, 0, 6, 1.1, 2000);
    vpan.connect(duck);
    const vg = e.gain(0, vpan);
    const vlp = e.filter("lowpass", 6000, 0.8, vg);
    const vhp = e.filter("highpass", 130, 0.7, vlp);
    this.ven = { g: new Smooth(c, vg.gain, 0.3), lp: new Smooth(c, vlp.frequency, 0.25), pan: vpan };
    this.venIn = vhp;
    // hut: tinny transistor radio
    const hpan = e.panner(0, 0, 0, 3, 1.3, 2000);
    hpan.connect(e.music);
    const hg = e.gain(0, hpan);
    const hbp = e.filter("bandpass", 1300, 0.5, hg);
    this.hut = { g: new Smooth(c, hg.gain, 0.4), pan: hpan };
    this.hutIn = hbp;
    // a remote car with the windows shut
    const rpan = e.panner(0, 0, 0, 4, 1.4, 2000);
    rpan.connect(e.music);
    const rg = e.gain(0, rpan);
    const rlp = e.filter("lowpass", 650, 0.9, rg);
    this.rem = { g: new Smooth(c, rg.gain, 0.3), pan: rpan };
    this.remIn = rlp;
    this.built = true;
  }
  private carIn!: AudioNode;
  private venIn!: AudioNode;
  private hutIn!: AudioNode;
  private remIn!: AudioNode;

  private startFeed(): RadioFeed {
    const e = this.e!;
    const f = new RadioFeed(e.ctx, audio.bank as Bank);
    f.out.connect(this.carIn);
    f.out.connect(this.venIn);
    f.out.connect(this.hutIn);
    f.out.connect(this.remIn);
    this.feed = f;
    return f;
  }

  private stopFeed(): void {
    const f = this.feed;
    if (!f) return;
    f.stop();
    const out = f.out;
    setTimeout(() => out.disconnect(), 600);
    this.feed = null;
    this.stopStatic();
    this.car.bleed.hush();
    this.car.bleedOn = false;
    this.dropSubs();
  }

  /** (congasync-style) context time being heard now */
  private heardNow(): number {
    const c = this.e!.ctx as AudioContext;
    const pNow = performance.now() / 1000;
    let off: number | null = null;
    const ts = typeof c.getOutputTimestamp === "function" ? c.getOutputTimestamp() : null;
    if (ts && (ts.contextTime ?? 0) > 0 && (ts.performanceTime ?? 0) > 0) {
      const o = ts.contextTime! - ts.performanceTime! / 1000;
      const lag = c.currentTime - (o + pNow);
      if (lag > -0.02 && lag < 1) off = o;
    }
    if (off === null) {
      const rep = (c.baseLatency || 0) + (c.outputLatency || 0);
      const lat = c.outputLatency > 0 ? rep : (c.baseLatency || 256 / c.sampleRate) + 0.02;
      off = c.currentTime - lat - pNow;
    }
    off -= RADIO_GRAPH_DELAY;
    if (this.heardOff === null || Math.abs(off - this.heardOff) > 0.04) this.heardOff = off;
    else this.heardOff += (off - this.heardOff) * 0.05;
    return this.heardOff + pNow;
  }

  private cacheWorld(world: World): void {
    this.world = world;
    this.stations = [];
    for (const l of world.features.lifts) {
      const t = l.type as LiftType;
      if (t === "magic_carpet" || l.points.length < 2) continue;
      const pt = l.points[0];
      this.stations.push({ x: pt[0], z: pt[1], y: world.heightAt(pt[0], pt[1]) + 1.5 });
    }
    this.venues = [];
    for (const v of world.features.venues) {
      const style = venueStyle(v.kind, v.name);
      if (!VENUE_RADIO[style]) continue;
      const pal = paletteFor(style, v.name);
      this.venues.push({ v, style, x: v.door[0], z: v.door[1], y: world.heightAt(v.door[0], v.door[1]) + 1.6, level: pal?.level ?? 0.35 });
    }
  }

  // ------------------------------------------------------------------ per frame (from GameAudio.update)

  update(dt: number, s: SimState, world: World, inside: boolean, hour: number): void {
    const e = audio.e;
    if (!e || !audio.bank) return;
    const t0 = performance.now();
    if (!this.built) this.build(e);
    if (this.world !== world) this.cacheWorld(world);
    watch(this.w, s);
    const c = e.ctx;
    const now = c.currentTime;
    const cam = audio.listenerPos;
    const p = s.player;

    // ---- who's on: targets for each speaker
    const cab = this.inCab(s);
    const vol = this.pref.vol;
    let carT = cab && !s.blackout ? CAR_LEVEL[vol] : 0;
    let venT = 0,
      hutT = 0,
      remT = 0;
    let hear = 0;
    // a crash cuts the car radio for a moment
    const cr = s.record?.crashes ?? 0;
    if (this.crashes >= 0 && cr > this.crashes && cab) {
      this.cutT = 1.3;
      this.car.cut.gain.cancelScheduledValues(now);
      this.car.cut.gain.setTargetAtTime(0, now, 0.008);
      this.w.onCrash?.();
    }
    this.crashes = cr;
    if (this.cutT > 0) {
      this.cutT -= dt;
      if (this.cutT <= 0) this.car.cut.gain.setTargetAtTime(1, now, 0.35);
    }
    // inside a radio venue (unless a jukebox / DJ / band / karaoke override plays)
    if (inside) {
      const id = p.venueId ?? s.interior?.id;
      const v = id ? this.venues.find((q) => q.v.id === id) : undefined;
      if (v && this.takesVenue(v.v, hour) && !audio.interiorMusicOn) {
        venT = 0.75 * v.level + 0.08;
        this.ven.lp.set(7000);
        setPos(this.ven.pan, cam[0], cam[1], cam[2]);
        hear = 1;
      }
    } else if (!cab) {
      // nearest radio venue door within 40 m: through the walls, opening up at the door
      let best: (typeof this.venues)[number] | null = null,
        bd = 40;
      for (const v of this.venues) {
        const d = Math.hypot(v.x - p.x, v.z - p.z);
        if (d < bd && this.takesVenue(v.v, hour)) (bd = d), (best = v);
      }
      if (best) {
        const near = clamp01(1 - bd / 30),
          door = clamp01(1 - bd / 6);
        venT = (0.18 + 0.2 * best.level) * (1 - clamp01((bd - 25) / 15));
        this.ven.lp.set(160 + 1500 * near * near + 2500 * door * door);
        setPos(this.ven.pan, best.x, best.y, best.z);
        if (bd < 5) hear = 0.6;
      }
      // a lift operator's hut, by day
      if (hour >= 9 && hour < 17 && p.mode !== "lift") {
        let hb: { x: number; z: number; y: number } | null = null,
          hd = 22;
        for (const st of this.stations) {
          const d = Math.hypot(st.x - p.x, st.z - p.z);
          if (d < hd) (hd = d), (hb = st);
        }
        if (hb) {
          hutT = 0.22 * (1 - clamp01((hd - 14) / 8));
          setPos(this.hut.pan, hb.x + 3, hb.y, hb.z + 2);
          if (hd < 7) hear = Math.max(hear, 0.5);
        }
      }
      // other players' cars (windows shut), outdoors
      const rm = this.w.net?.remotes?.map;
      if (rm) {
        let rb: { x: number; y: number; z: number } | null = null,
          rd = 28;
        for (const rp of rm.values()) {
          const cur = rp.cur;
          if (!cur || cur.mode !== "drive" || !(cur.veh > 0) || cur.interior) continue;
          const kind = VKINDS[cur.veh - 1] as VehicleKind | undefined;
          if (!kind || !VEHICLE_SPECS[kind]?.enclosed) continue;
          const d = Math.hypot(cur.x - p.x, cur.z - p.z);
          if (d < rd) (rd = d), (rb = cur);
        }
        if (rb) {
          remT = 0.35 * (1 - clamp01((rd - 8) / 20));
          setPos(this.rem.pan, rb.x, rb.y + 1, rb.z);
        }
      }
    }
    if (carT > 0) hear = 1;
    // nothing to hear: let the feed go after a moment (nothing is synthesised)
    const any = carT + venT + hutT + remT > 0.001;
    if (any) this.idle = 0;
    else this.idle += dt;
    if (!any && this.idle > 2) {
      if (this.feed) this.stopFeed();
      this.car.g.set(0);
      this.ven.g.set(0);
      this.hut.g.set(0);
      this.rem.g.set(0);
      this.info.active = false;
      this.info.updateMs = performance.now() - t0;
      return;
    }

    // ---- reception (car): distance from the mast and the fell's shadow
    this.qT -= dt;
    if (this.qT <= 0) {
      this.qT = 0.5;
      this.q = cab ? this.reception(world, p.x, p.z, p.y) : 1;
    }
    const q = this.q;
    if (carT > 0) {
      // first time: a hint
      if (!this.pref.hinted && vol > 0) {
        this.pref.hinted = true;
        this.save();
        this.toastFn?.(`${STATION.name} ${STATION.freq} is on. K: louder / off.`);
      }
      carT *= 0.25 + 0.75 * q;
      const st = (1 - q) * (1 - q) * 0.5 + (this.cutT > 0.6 ? 0.25 : 0);
      if (st > 0.01) {
        this.startStatic();
        this.car.stat.set(st * (0.7 + 0.6 * Math.random()), 0.04);
      } else if (this.car.statSrc) this.stopStatic();
      // a neighbouring station bleeds in when reception is poor
      if (q < 0.6) {
        if (!this.car.bleed.busy) this.car.bleed.say("bleed", now + 0.1, (Math.random() * 1e9) | 0, 40, PRESENTERS.jari);
        this.car.bleedG.set((0.6 - q) * 0.5);
        this.car.bleed.tick(now);
      } else if (this.car.bleed.busy) {
        this.car.bleedG.set(0);
        this.car.bleed.hush(now + 0.5);
      }
    } else {
      if (this.car.statSrc) this.stopStatic();
      if (this.car.bleed.busy) this.car.bleed.hush(now);
    }
    this.car.g.set(carT, 0.25);
    this.ven.g.set(venT, 0.35);
    this.hut.g.set(hutT, 0.4);
    this.rem.g.set(remT, 0.3);

    // ---- the programme
    const f = this.feed ?? this.startFeed();
    const prog = this.progNow();
    const heard = this.heardNow();
    f.setOffset(heard - prog);
    f.tick(now);
    this.hearing = this.forceHear ? 1 : hear * (carT > 0 ? q : 1);
    this.subtitlesFor(dt, s, prog, hour);
    const it = f.item;
    Object.assign(this.info, {
      car: +carT.toFixed(3),
      venue: +venT.toFixed(3),
      hut: +hutT.toFixed(3),
      remote: +remT.toFixed(3),
      q: +q.toFixed(2),
      active: true,
      item: it ? `${it.kind}${it.ad ? ":" + it.ad : ""}${it.special ? ":" + it.special : ""}@${it.block}:${it.idx}` : "",
      song: it?.kind === "song" ? LIBRARY[it.song!].title : "",
      songPos: f.playerSong ? +f.songPos(heard).toFixed(3) : -1,
      prog: +prog.toFixed(3),
      offset: +f.offset.toFixed(4),
      lagMs: Math.round((now - heard) * 1000),
      hearing: +this.hearing.toFixed(2),
    });
    this.info.updateMs = performance.now() - t0;
  }

  /** 0..1: distance from the mast, terrain between (sampled every ~150 m) */
  reception(world: World, x: number, z: number, y: number): number {
    const dx = x - MAST.x,
      dz = z - MAST.z;
    const d = Math.hypot(dx, dz);
    const mh = world.heightAt(MAST.x, MAST.z) + MAST.h;
    const ry = y + 1.5;
    let block = 0;
    const n = Math.min(40, Math.max(4, Math.floor(d / 150)));
    for (let i = 1; i < n; i++) {
      const f = i / n;
      const lx = MAST.x + dx * f,
        lz = MAST.z + dz * f;
      const ly = mh + (ry - mh) * f;
      const over = world.heightAt(lx, lz) - ly;
      if (over > block) block = over;
    }
    const dist = 1 - clamp01((d - 5000) / 6000);
    const shadow = clamp01(block / 90);
    return clamp01(dist * (1 - 0.88 * shadow));
  }

  private startStatic(): void {
    if (this.car.statSrc || !this.e) return;
    const src = this.e.ctx.createBufferSource();
    src.buffer = this.e.white;
    src.loop = true;
    src.connect(this.car.statIn);
    src.start();
    this.car.statSrc = src;
  }
  private stopStatic(): void {
    const s = this.car.statSrc;
    if (!s) return;
    this.car.stat.set(0, 0.05);
    try {
      s.stop(this.e!.ctx.currentTime + 0.3);
    } catch {
      /* stopped */
    }
    s.onended = () => s.disconnect();
    this.car.statSrc = null;
  }

  // ------------------------------------------------------------------ subtitles

  private subtitlesFor(dt: number, s: SimState, prog: number, hour: number): void {
    // age our lines
    for (let i = this.subs.length - 1; i >= 0; i--) {
      const x = this.subs[i];
      x.ttl -= dt;
      if (x.ttl <= 0) {
        subtitles.drop(x.sub);
        this.subs.splice(i, 1);
        continue;
      }
      const a = Math.min(1, x.ttl * 2.5, (x.sub.life - x.ttl) * 8);
      x.sub.el.style.opacity = String(a * (x.sub.el.classList.contains("old") ? 0.8 : 1));
    }
    const { cur } = itemAt(prog);
    const key = cur.block + ":" + cur.idx;
    if (key !== this.lastItem) {
      this.lastItem = key;
      this.lines = [];
      this.lineI = 0;
      if (cur.kind !== "song") {
        try {
          this.lastWorld = gatherWorld(this.w, s, this.world, hour, prog, seasonAt(prog));
        } catch (err) {
          console.warn("[radio] world snapshot", err);
          this.lastWorld = EMPTY_WORLD;
        }
        this.lines = scriptFor(cur, this.lastWorld);
      }
    }
    const pos = prog - cur.start;
    const can = this.hearing > 0.3 && this.pref.subs;
    if (!can) {
      if (this.hearing <= 0.05) this.dropSubs();
      // keep the line cursor moving so we never dump old lines when hearing resumes
      while (this.lineI < this.lines.length && this.lines[this.lineI].at <= pos) this.lineI++;
      return;
    }
    while (this.lineI < this.lines.length && this.lines[this.lineI].at <= pos) {
      const ln = this.lines[this.lineI++];
      const nextAt = this.lineI < this.lines.length ? this.lines[this.lineI].at : cur.dur;
      if (pos - ln.at > Math.max(1.5, (nextAt - ln.at) * 0.6)) continue; // that one has mostly gone by
      this.show(ln.who, ln.text, Math.max(2.5, nextAt - pos));
    }
    // lyrics: sparse, at the start of the first two choruses
    if (cur.kind === "song") this.lyrics(cur, pos);
  }

  private lyrics(it: Item, pos: number): void {
    const song = songOf(it.song!);
    let n = 0;
    for (const sec of song.sections) {
      if (sec.kind !== "chorus") continue;
      n++;
      const at = 0.4 + sec.at * song.barLen;
      if (pos >= at && pos < at + 1.2) {
        const k = it.block + ":" + it.idx + ":" + n;
        if (this.lyricKey === k) return;
        this.lyricKey = k;
        const l = lyricFor(it.song!, n, it.seed);
        if (l) this.show(l.who, l.text, song.barLen * 4);
        return;
      }
    }
  }

  private show(who: string, text: string, seconds: number): void {
    const sub = subtitles.offer(text, who, 1, Math.min(8, seconds));
    if (!sub) return;
    sub.el.classList.add("sub-radio");
    sub.el.style.fontStyle = "italic";
    this.subs.push({ sub, ttl: sub.ttl });
  }

  private dropSubs(): void {
    for (const x of this.subs) subtitles.drop(x.sub);
    this.subs.length = 0;
  }

  // ------------------------------------------------------------------ debug

  /** what is on air now (tests) */
  get nowOnAir(): { prog: number; item: string; title: string; pos: number; bar: number; lines: Line[] } {
    const prog = this.progNow();
    const { cur } = itemAt(prog);
    const pos = prog - cur.start;
    const song = cur.kind === "song" ? songOf(cur.song!) : null;
    return {
      prog,
      item: `${cur.kind}@${cur.block}:${cur.idx}`,
      title: song ? LIBRARY[cur.song!].title : "",
      pos,
      bar: song ? Math.floor((pos - 0.4) / song.barLen) : -1,
      lines: this.lines,
    };
  }
}

export const radio = new RadioSystem();

/** main.ts: install (lazily imported). Hooks the radio into the game audio. */
export function installRadio(w: RadioWiring): RadioSystem {
  radio.wire(w);
  audio.radio = radio;
  setRadioCtl({ toggle: () => radio.toggle(), inCab: (s) => radio.inCab(s as SimState) });
  if (typeof window !== "undefined" && (import.meta.env.DEV || location.search.includes("debug")))
    (window as unknown as Record<string, unknown>).__leviRadio = radio;
  return radio;
}
