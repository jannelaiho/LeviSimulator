/**
 * (radio) The station feed: plays the programme (src/radio/station.ts) into one output node, scheduled a little
 * ahead on the audio clock. Everything that hears the radio (your car, a bar, a lift hut, someone else's car)
 * taps this one feed, so there is only ever one programme being synthesised: one SongPlayer (max 48 notes), one
 * singer, one presenter voice and a broadcast compressor.
 *
 * Clock: programme time p (s, the shared clock) is heard at context time p + offset. The caller keeps `offset`
 * right (src/radio/index.ts: server clock -> heard context time, output latency compensated); a change of more
 * than 25 ms re-aligns the song (like the conga music). Works on an OfflineAudioContext too (WAV renders).
 */
import type { Bank } from "../audio/bank";
import { SongPlayer, type Song } from "../audio/songs";
import { bedFor, itemAt, LIBRARY, PRESENTERS, songOf, type Item } from "./station";
import { Singer, sting, Talker } from "./voice";

/** look-ahead of the glue compressor (6 ms), the broadcast compressor (6 ms) and the master limiter (6 ms) */
export const RADIO_GRAPH_DELAY = 0.018;
const BED_LEVEL = 0.2;

export class RadioFeed {
  readonly out: GainNode;
  private musicG: GainNode;
  private player: SongPlayer;
  private singer: Singer;
  private talker: Talker;
  private comp: DynamicsCompressorNode;
  /** context time = programme time + offset */
  offset = NaN;
  /** what the player has been told to play: "<item block>:<idx>" + song id */
  /** what has been scheduled for which item ("g|m|s|t:<block>:<idx>"), so the look-ahead never redoes it */
  private done = new Set<string>();
  private sungSong: Song | null = null;
  private curItem: Item | null = null;
  running = false;

  constructor(
    readonly ctx: BaseAudioContext,
    readonly bank: Bank,
  ) {
    const c = ctx;
    this.out = c.createGain();
    this.out.gain.value = 1;
    // broadcast processing: a firm compressor + make-up, the "radio" loudness
    const comp = (this.comp = c.createDynamicsCompressor());
    comp.threshold.value = -20;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.006;
    comp.release.value = 0.2;
    const make = c.createGain();
    make.gain.value = 1.35;
    comp.connect(make).connect(this.out);
    this.musicG = c.createGain();
    this.musicG.gain.value = 0;
    this.musicG.connect(comp);
    this.player = new SongPlayer(c, bank);
    this.player.maxSources = 48;
    this.player.out.connect(this.musicG);
    this.singer = new Singer(c, this.musicG);
    this.talker = new Talker(c, comp, 0.68);
    this.player.melHook = (t, midi, dur, vel, kind) =>
      this.player.song === this.sungSong && this.singer.active ? this.singer.note(t, midi, dur, vel, kind) : false;
  }

  /** what is on air at programme time p */
  onAir(p: number): { item: Item; pos: number; song: Song | null } {
    const { cur } = itemAt(p);
    return { item: cur, pos: p - cur.start, song: cur.kind === "song" ? songOf(cur.song!) : bedFor(cur) };
  }

  /** Re-align after the clock mapping moved (or on the first call). */
  setOffset(off: number): void {
    if (!Number.isNaN(this.offset) && Math.abs(off - this.offset) < 0.025) return;
    const first = Number.isNaN(this.offset);
    this.offset = off;
    if (!first) {
      // restart the current item's music / voice on the new grid
      this.done.clear();
      this.talker.hush();
    }
  }

  /** Schedule ahead. now = ctx.currentTime. */
  tick(now: number): void {
    if (Number.isNaN(this.offset)) return;
    this.running = true;
    const p = now - this.offset;
    const { cur, next } = itemAt(p);
    this.curItem = cur;
    this.ensure(cur, now, true);
    // the next item starts within the look-ahead: queue its music on the grid
    if (next.start + this.offset < now + 0.45) this.ensure(next, now, false);
    this.player.tick(now, 0.4);
    this.talker.tick(now);
  }

  private ensure(it: Item, now: number, current: boolean): void {
    const key = it.block + ":" + it.idx;
    const t0 = it.start + this.offset;
    const end = t0 + it.dur;
    // ---- music level for this item (scheduled once, at its start)
    if (!this.done.has("g" + key) && (current || t0 > now)) {
      this.once("g" + key);
      const g = this.musicG.gain;
      const at = Math.max(now, t0);
      g.cancelScheduledValues(at);
      const lvl = it.kind === "song" ? 1 : it.bed ? BED_LEVEL : 0;
      g.setTargetAtTime(lvl, at, it.kind === "song" ? 0.01 : 0.15);
      if (it.kind === "song" && it.fade !== undefined) {
        // radio fade at the block cut
        const fs = Math.max(at, end - Math.min(8, it.dur * 0.2));
        g.setTargetAtTime(0, fs, 1.6);
      } else if (it.kind !== "song") g.setTargetAtTime(0, Math.max(at, end - 0.6), 0.15);
    }
    // ---- music
    const song = it.kind === "song" ? songOf(it.song!) : bedFor(it);
    if (!this.done.has("m" + key) && (current || t0 > now)) {
      this.once("m" + key);
      if (song) {
        const st = it.kind === "song" ? t0 + 0.4 : t0 + 0.1;
        if (t0 > now) this.player.chain(song, st);
        else this.player.start(song, st, 0.1);
        if (it.kind === "song") {
          const lib = LIBRARY[it.song!];
          this.singer.begin(lib.voice, lib.seed);
          this.sungSong = song;
        } else {
          this.sungSong = null;
          this.singer.end(Math.max(now, t0));
        }
      } else if (current) {
        this.player.stop(0.08);
        this.sungSong = null;
        this.singer.end(now);
      }
    }
    // ---- speech / ident
    if (it.kind === "song") return;
    if (it.kind === "ident") {
      if (!this.done.has("s" + key) && end > now + 0.5) {
        this.once("s" + key);
        const ts = Math.max(t0 + 0.15, now + 0.02);
        if (ts < t0 + 0.5) {
          const k = sting(this.ctx, this.bank, this.comp, ts, it.seed);
          // the jingle singers: "Ra-di-o Po-ron-ku-se-ma"
          this.singer.begin(it.seed & 1 ? "f" : "m", it.seed);
          const b = 0.14;
          const o = it.seed & 1 ? k + 12 : k;
          this.singer.phrase(ts + 1.05, [
            [o, b],
            [o + 2, b],
            [o + 4, b * 1.5],
            [o + 7, b],
            [o + 4, b],
            [o + 2, b],
            [o + 4, b],
            [o, b],
            [o + 7, b * 4],
          ]);
        }
        const pr = PRESENTERS[it.presenter];
        this.talker.say(key, t0 + 3.4, it.seed, it.dur - 3.4, pr);
      }
      return;
    }
    if (!this.done.has("t" + key) && end > now + 0.8 && (current || t0 > now)) {
      this.once("t" + key);
      const pr = PRESENTERS[it.presenter];
      this.talker.say(key, t0 + 0.25, it.seed, it.dur - 0.5, pr);
    }
  }

  private once(k: string): void {
    if (this.done.size > 24) this.done.delete(this.done.values().next().value as string); // forget the oldest
    this.done.add(k);
  }

  /** stop everything (nothing audible any more) */
  stop(): void {
    this.player.stop(0.15);
    this.singer.end();
    this.talker.hush();
    this.done.clear();
    this.sungSong = null;
    this.running = false;
    this.offset = NaN;
  }

  get item(): Item | null {
    return this.curItem;
  }
  get playerSong(): Song | null {
    return this.player.song;
  }
  /** song position (s) of the player at context time now */
  songPos(now: number): number {
    return this.player.pos(now);
  }
}
