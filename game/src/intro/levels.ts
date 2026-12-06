// (intro2) Debug only (loaded by window.__introLevels with ?debug, never by the game): renders the intro's
// sound offline through the same IntroAudio code and the game's own master chain (src/audio/engine.ts limiter
// + soft clipper), and measures it. Also renders the game's own one-shots and a venue song at the game's
// levels for comparison. Returns plain numbers (dBFS).
import { Engine, DEFAULT_SETTINGS } from "../audio/engine";
import { Bank } from "../audio/bank";
import { playRecipe } from "../audio/sfx";
import { makeSong, SongPlayer } from "../audio/songs";
import { IntroAudio, type Cue, type MusicSeg, type Sfx } from "./audio";
import type { Note, Sweep } from "./score";

type Score = { notes: Note[]; sweeps: Sweep[] } | null;

const SR = 44100;
const db = (v: number) => (v > 1e-9 ? Math.round(20 * Math.log10(v) * 10) / 10 : -180);

interface Stat {
  peak: number;
  rms: number;
  /** loudest 100 ms RMS */
  rms100: number;
}

function stat(buf: AudioBuffer, t0: number, t1: number): Stat {
  const a = Math.max(0, Math.floor(t0 * SR)),
    b = Math.min(buf.length, Math.ceil(t1 * SR));
  let pk = 0,
    ss = 0,
    best = 0;
  const W = Math.floor(SR * 0.1);
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  let win = 0;
  const sq: number[] = [];
  for (let i = a; i < b; i++) {
    let m = 0;
    for (const ch of chans) {
      const v = ch[i];
      if (Math.abs(v) > pk) pk = Math.abs(v);
      m += v * v;
    }
    m /= chans.length;
    ss += m;
    sq.push(m);
    win += m;
    if (sq.length > W) win -= sq[sq.length - W - 1];
    if (sq.length >= W) best = Math.max(best, win / W);
  }
  const n = Math.max(1, b - a);
  return { peak: db(pk), rms: db(Math.sqrt(ss / n)), rms100: db(Math.sqrt(best)) };
}

const SETTINGS = { ...DEFAULT_SETTINGS };

/** Render the whole intro offline. mode: which stems sound, and whether through the game's limiter. */
async function renderIntro(cues: Cue[], segs: MusicSeg[], total: number, mode: "music" | "sfx" | "mix" | "out", score: Score): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * (total + 1.5)), SR);
  const e = new Engine(ctx);
  const settings = { ...SETTINGS, music: mode === "sfx" ? 0 : SETTINGS.music, sfx: mode === "music" ? 0 : SETTINGS.sfx };
  const ia = new IntroAudio(
    cues.map((c) => ({ ...c })),
    segs,
    { ctx, bank: new Bank(ctx), dest: mode === "out" ? e.limiter : ctx.destination, settings, noise: e.white, engine: e },
    score ?? undefined,
  );
  ia.warm();
  ia.update(0);
  const dt = 1 / 30;
  for (let t = dt; t < total; t += dt) {
    const tt = t;
    void ctx.suspend(tt).then(() => {
      ia.update(tt);
      void ctx.resume();
    });
  }
  return ctx.startRendering();
}

/** One intro one-shot alone, at the bus levels the intro uses. */
async function renderCue(c: Cue): Promise<AudioBuffer> {
  const len = (c.dur ?? 1) + 3;
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * len), SR);
  const e = new Engine(ctx);
  const ia = new IntroAudio([{ ...c, t: 0.1 }], [], { ctx, bank: new Bank(ctx), dest: ctx.destination, settings: SETTINGS, noise: e.white, engine: e });
  ia.update(0);
  return ctx.startRendering();
}

/** One of the game's own one-shots, through the game's sfx bus + master levels. */
async function renderGameSfx(name: string): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * 3), SR);
  const e = new Engine(ctx);
  const bus = ctx.createGain();
  bus.gain.value = SETTINGS.sfx * 0.9 * SETTINGS.master * 0.8;
  bus.connect(ctx.destination);
  playRecipe(e, name, 0.1, bus);
  return ctx.startRendering();
}

/** A game venue song (the level src/audio/offline.ts renderSong calls typical inside a venue), music bus + master. */
async function renderGameSong(): Promise<AudioBuffer> {
  const secs = 12;
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * secs), SR);
  const pl = new SongPlayer(ctx, new Bank(ctx));
  const g = ctx.createGain();
  g.gain.value = 0.8 * SETTINGS.music * 0.9 * SETTINGS.master * 0.8;
  pl.out.connect(g).connect(ctx.destination);
  pl.start(makeSong("schlager", 7), -20);
  pl.tick(0);
  for (let t = 0.1; t < secs - 0.1; t += 0.1) {
    const tt = t;
    void ctx.suspend(tt).then(() => {
      pl.tick(ctx.currentTime);
      void ctx.resume();
    });
  }
  return ctx.startRendering();
}

export async function measure(
  cues: Cue[],
  segs: MusicSeg[],
  shots: { name: string; start: number; dur: number }[],
  total: number,
  score: Score = null,
): Promise<Record<string, unknown>> {
  const [music, sfx, mix, out] = [
    await renderIntro(cues, segs, total, "music", score),
    await renderIntro(cues, segs, total, "sfx", score),
    await renderIntro(cues, segs, total, "mix", score),
    await renderIntro(cues, segs, total, "out", score),
  ];
  const perShot = shots.map((s) => ({
    shot: s.name,
    t: `${s.start.toFixed(1)}-${(s.start + s.dur).toFixed(1)}`,
    music: stat(music, s.start, s.start + s.dur),
    sfx: stat(sfx, s.start, s.start + s.dur),
    mix: stat(mix, s.start, s.start + s.dur),
    out: stat(out, s.start, s.start + s.dur),
  }));
  const whole = { music: stat(music, 0, total), sfx: stat(sfx, 0, total), mix: stat(mix, 0, total), out: stat(out, 0, total) };
  // ducking: music RMS in the 0.25 s before each key hit vs. the 0.3 s after it
  const duck: Record<string, unknown>[] = [];
  for (const c of cues)
    if (["thud", "splash", "shutter", "boom", "brake", "crunch", "snore", "siren", "chime", "rip", "chirp"].includes(c.sfx) || c.duck) {
      // (intro3) music under the hit vs. the same stretch one bar later (the groove is steady bar to bar)
      const bar = (4 * 60) / 145;
      const pre = stat(music, c.t + 0.04, c.t + 0.2).rms,
        post = stat(music, c.t + bar + 0.04, c.t + bar + 0.2).rms;
      duck.push({
        sfx: c.sfx === "game" ? c.name : c.sfx,
        t: Math.round(c.t * 100) / 100,
        musicUnder: pre,
        musicBarLater: post,
        dip: Math.round((pre - post) * 10) / 10,
      });
    }
  // each one-shot alone (first cue of each kind, with its intro duration and volume)
  const seen = new Set<string>();
  const oneShots: Record<string, Stat & { dur: number }> = {};
  for (const c of cues) {
    const key: string = c.sfx === "game" ? "game:" + c.name : (c.sfx as Sfx);
    if (seen.has(key)) continue;
    seen.add(key);
    const b = await renderCue(c);
    oneShots[key] = { ...stat(b, 0, b.duration), dur: c.dur ?? 1 };
  }
  const game: Record<string, Stat> = {};
  for (const n of ["splash", "brake", "engine", "snore", "whoosh", "cheer", "punch", "land", "horn", "glass", "door", "gunshot", "shatter", "kippis"])
    game[n] = stat(await renderGameSfx(n), 0, 3);
  const gs = await renderGameSong();
  game["music: schlager in a venue"] = stat(gs, 0.5, gs.duration);
  return { settings: SETTINGS, whole, perShot, duck, oneShots, game };
}
