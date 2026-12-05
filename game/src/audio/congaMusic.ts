/**
 * (congamusic) The conga line's tune: a looping letkajenkka-style song ("jenkka" genre, songs.ts) per conga line,
 * played from the line's head like a portable speaker / the line singing along, so people nearby hear it fade with
 * distance. Indoors it ducks the venue music.
 *
 *   lines   player/conga.ts hands over the conga lines it knows each frame (yours, other players' and the NPC
 *           lines in the street): id, head position, room, whether you are in it. At most 2 are audible (yours
 *           first, then the nearest within ~75 m and in your room); one SongPlayer per audible line, never two
 *           for the same line.
 *   sync    the tempo is the conga beat (player/emotes.ts CONGA_BPS = 2.2 beats/s = 132 bpm) and bar 0 of the
 *           song's loop sits on the shared conga clock (congaClock: the server clock online): the song is
 *           makeSong("jenkka", hash(line id)), looped, with loop k starting at k * loop length since the epoch.
 *           So everyone hears the same tune at the same beat phase without any extra traffic, and the kicks
 *           (odd beats, congaBeat) land on the snare on 2 & 4. Output latency is compensated, so what you hear
 *           matches the dancers and the Space timing window.
 *   mix     music bus (music volume + mute apply); fade in ~1 s when a line forms, fade out ~1.5 s when it ends
 *           / you leave / it goes out of range.
 */
import type { Bank } from "./bank";
import { type Engine, setPos, Smooth, clamp01 } from "./engine";
import { hashStr, makeSong, SongPlayer, type Song } from "./songs";
import { CONGA_BPS, congaClock } from "../player/emotes";

export interface CongaLine {
  /** stable across clients: "p:<host id>:<run>" for player lines, "n:<seed>" for NPC lines (local only) */
  id: string;
  x: number;
  y: number;
  z: number;
  /** interior id ("" outdoors) */
  room: string;
  /** you are in this line (leading or following) */
  mine: boolean;
  /** people in the line (chants need a few) */
  n: number;
}

interface CSlot {
  player: SongPlayer;
  id: string;
  song: Song | null;
  g: Smooth;
  gain: GainNode;
  lp: Smooth;
  pan: PannerNode;
  /** seconds with the gain target at 0 (released after a while) */
  idle: number;
  target: number;
  /** last absolute bar we chanted on */
  heiBar: number;
  line: CongaLine | null;
}

const RANGE = 75;
const SLOTS = 2;
const songCache = new Map<string, Song>();
const songFor = (id: string): Song => {
  let s = songCache.get(id);
  if (!s) {
    s = makeSong("jenkka", hashStr(id));
    if (songCache.size > 32) songCache.clear();
    songCache.set(id, s);
  }
  return s;
};

export class CongaMusic {
  private slots: CSlot[] = [];
  private lines: CongaLine[] = [];
  private room = "";
  /** venue-music duck (both venue slots go through it) */
  private duckS: Smooth;
  readonly duckNode: GainNode;
  /** sfx hook (GameAudio.play) for the "hei!" chant */
  hey: ((x: number, y: number, z: number, delay: number, gain: number) => void) | null = null;

  constructor(private e: Engine, bank: Bank) {
    const c = e.ctx;
    this.duckNode = e.gain(1, e.music);
    this.duckS = new Smooth(c, this.duckNode.gain, 0.5);
    for (let i = 0; i < SLOTS; i++) {
      const pan = e.panner(0, 0, 0, 8, 1.1, 2000);
      pan.connect(e.music);
      const gain = e.gain(0, pan);
      const lp = e.filter("lowpass", 7000, 0.7, gain);
      const hp = e.filter("highpass", 110, 0.7, lp);
      const player = new SongPlayer(c, bank);
      player.maxSources = 48;
      player.out.connect(hp);
      const slot: CSlot = { player, id: "", song: null, g: new Smooth(c, gain.gain, 0.4), gain, lp: new Smooth(c, lp.frequency, 0.3), pan, idle: 0, target: 0, heiBar: -1, line: null };
      // loop the line's song seamlessly (the last notes ring on)
      player.onEnd = (song, t) => {
        if (slot.id && slot.song === song) player.chain(song, t);
      };
      this.slots.push(slot);
    }
  }

  /** player/conga.ts, every frame: the conga lines around (the array is kept, don't reuse it elsewhere) */
  setLines(lines: CongaLine[], room: string): void {
    this.lines = lines;
    this.room = room;
  }

  /** a conga tune is playing (audible) right now */
  get audible(): boolean {
    return this.slots.some((s) => s.id && s.target > 0.05);
  }

  /** server-clock seconds -> context time, with output latency compensation */
  private latency(): number {
    const c = this.e.ctx as AudioContext;
    return (c.baseLatency || 0) + (c.outputLatency || 0);
  }

  update(dt: number, listener: number[]): void {
    const now = this.e.ctx.currentTime;
    // which lines? yours first, then the nearest (same room, in range)
    let a: CongaLine | null = null, b: CongaLine | null = null, da = 1e9, db = 1e9;
    for (const l of this.lines) {
      if (l.room !== this.room) continue;
      const d = l.mine ? -1 : Math.hypot(l.x - listener[0], l.z - listener[2]);
      if (d > RANGE) continue;
      if (d < da) (b = a), (db = da), (a = l), (da = d);
      else if (d < db) (b = l), (db = d);
    }
    // keep a line on the slot that already plays it
    for (const s of this.slots) s.line = null;
    for (const l of [a, b]) {
      if (!l) continue;
      const s = this.slots.find((q) => q.id === l.id);
      if (s) s.line = l;
    }
    for (const l of [a, b]) {
      if (!l || this.slots.some((q) => q.line === l)) continue;
      // a free slot, else one that is only fading out
      const s = this.slots.find((q) => !q.id) ?? this.slots.find((q) => !q.line);
      if (!s) continue;
      if (s.id) s.player.stop(0.3);
      s.id = l.id;
      s.line = l;
      s.song = songFor(l.id);
      s.heiBar = -1;
      s.g.now(0);
      this.sync(s, now, true);
    }
    let duck = 1;

    const lat = this.latency();
    for (const s of this.slots) {
      if (!s.id) continue;
      const l = s.line;
      if (l) {
        const d = Math.hypot(l.x - listener[0], l.z - listener[2]);
        s.target = (l.mine ? 0.8 : 0.7) * (1 - clamp01((d - 50) / (RANGE - 50)));
        s.pan.refDistance = l.mine ? 11 : 6;
        setPos(s.pan, l.x, l.y + 1.4, l.z);
        s.lp.set(this.room ? 14000 : 6500); // outdoors: a little speaker / people singing; inside the room's full sound
        s.idle = 0;
        if (this.room) duck = Math.min(duck, 1 - 0.75 * clamp01(s.target / 0.6));
        else if (l.mine) duck = Math.min(duck, 0.6);
        this.sync(s, now, false);
        // "hei!" from the line on the last kick of each 4-bar phrase (the hop bar), timed on the beat
        if (l.n >= 3 && this.hey && s.song) {
          const barLen = s.song.barLen;
          const t = now + lat; // what is being heard now, in context time
          const bar = Math.floor((t - s.player.start0) / barLen + 0.15);
          if (bar !== s.heiBar && ((bar % 4) + 4) % 4 === 3) {
            s.heiBar = bar;
            const at = s.player.start0 + bar * barLen + barLen * 0.75; // beat 4 (step 12)
            const delay = at - now - lat;
            if (delay > 0 && delay < 1.5) this.hey(l.x, l.y + 1.7, l.z, delay, Math.min(0.45, 0.2 + l.n * 0.02));
          }
        }
      } else {
        s.target = 0;
        s.idle += dt;
        if (s.idle > 2.5) {
          s.player.stop(0.2);
          s.id = "";
          s.song = null;
          continue;
        }
      }
      s.g.set(s.target, s.target > 0 ? 0.35 : 0.5);
      s.player.tick(now);
    }
    this.duckS.set(duck, duck < 1 ? 0.35 : 0.6);
  }

  /** keep the slot's song on the shared beat grid (start, or re-align after a clock correction) */
  private sync(s: CSlot, now: number, fresh: boolean): void {
    const song = s.song!;
    const cyc = song.bars * song.barLen;
    const sec = congaClock.now() / 1000;
    const k = Math.floor(sec / cyc);
    const want = now + (k * cyc - sec) - this.latency(); // context time of bar 0 of the current loop
    if (!fresh && s.player.playing) {
      let d = (s.player.start0 - want) % cyc;
      if (d > cyc / 2) d -= cyc;
      if (d < -cyc / 2) d += cyc;
      if (Math.abs(d) < 0.06) return;
    }
    s.player.start(song, want, fresh ? 0 : 0.12);
  }

  /** debug / tests */
  get info(): { duck: number; slots: { id: string; song: string; title: string; bpm: number; bars: number; gain: number; target: number; beat: number; wall: number; server: number }[] } {
    const now = this.e.ctx.currentTime;
    const lat = this.latency();
    return {
      duck: +this.duckNode.gain.value.toFixed(3),
      slots: this.slots.filter((s) => s.id).map((s) => ({
        id: s.id, song: s.song?.id ?? "", title: s.song?.title ?? "", bpm: s.song?.bpm ?? 0, bars: s.song?.bars ?? 0,
        gain: +s.gain.gain.value.toFixed(3), target: +s.target.toFixed(3),
        // song position (beats) being heard right now, and the clocks at this moment (to compare clients)
        beat: (now + lat - s.player.start0) * CONGA_BPS, wall: Date.now(), server: congaClock.now(),
      })),
    };
  }
}
