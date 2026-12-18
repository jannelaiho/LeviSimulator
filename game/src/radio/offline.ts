import { wavBase64 } from "../audio/wav";
import { Engine } from "../audio/engine";
import { Bank } from "../audio/bank";
import { musicStats } from "../audio/songs";
import { RadioFeed } from "./feed";
import { singStats } from "./voice";
import { itemAt, LIBRARY, songOf } from "./station";

export async function renderProgramme(
  p0: number,
  seconds: number,
  opts: { sampleRate?: number; level?: number; space?: "hall" | "out" | "room" | "small" } = {},
): Promise<{ wav: string; log: string[]; stats: Record<string, number> }> {
  const sr = opts.sampleRate ?? 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(sr * seconds), sr);
  const e = new Engine(ctx);
  e.setDuck(1, 0.01);
  if (opts.space) e.setSpace(opts.space);
  const bank = new Bank(ctx);
  const feed = new RadioFeed(ctx, bank);
  const lvl = ctx.createGain();
  lvl.gain.value = opts.level ?? 0.55;
  feed.out.connect(lvl).connect(e.music);
  feed.setOffset(-p0);
  const log: string[] = [];
  let last = "";
  const tick = (t: number) => {
    feed.tick(t);
    const it = feed.item;
    if (it) {
      const k = it.block + ":" + it.idx;
      if (k !== last) {
        last = k;
        const s = it.kind === "song" ? LIBRARY[it.song!] : null;
        const so = it.kind === "song" ? songOf(it.song!) : null;
        log.push(
          `${(it.start - p0).toFixed(1).padStart(7)}s ${it.kind}${it.ad ? ":" + it.ad : ""}${it.special ? ":" + it.special : ""} ${it.dur.toFixed(1)}s ${s ? `"${s.title}" — ${s.artist} [${so!.genre} ${so!.bpm} bpm ${"C C# D Eb E F F# G Ab A Bb B".split(" ")[so!.key]}${so!.minor ? "m" : ""}${it.fade !== undefined ? ", faded" : ""}]` : it.presenter}`,
        );
      }
    }
  };
  tick(0);
  for (let t = 0.1; t < seconds - 0.05; t += 0.1) {
    const tt = Math.round(t * 10) / 10;
    void ctx.suspend(tt).then(() => {
      tick(tt);
      void ctx.resume();
    });
  }
  const buf = await ctx.startRendering();
  return { wav: wavBase64(buf), log, stats: { peakSources: musicStats.peak, sungNotes: singStats.notes } };
}

export function onAirAt(p: number): string {
  const { cur } = itemAt(p);
  return `${cur.kind} ${cur.song !== undefined ? LIBRARY[cur.song].title : ""} at ${(p - cur.start).toFixed(2)}s`;
}
