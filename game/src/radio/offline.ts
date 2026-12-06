/**
 * (radio) Dev tool (not imported by the game): render the station programme to WAV with an OfflineAudioContext,
 * through the real feed and the game's master chain (music bus, limiter, soft clipper). From the dev server page:
 *   const m = await import("/src/radio/offline.ts");
 *   const r = await m.renderProgramme(serverSec, 300);   // { wav (base64), log: items on air, stats }
 */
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

/** what is on air at programme time p (log helper) */
export function onAirAt(p: number): string {
  const { cur } = itemAt(p);
  return `${cur.kind} ${cur.song !== undefined ? LIBRARY[cur.song].title : ""} at ${(p - cur.start).toFixed(2)}s`;
}

export function wavBase64(b: AudioBuffer): string {
  const ch = b.numberOfChannels;
  const n = b.length;
  const data = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o: number, str: string) => {
    for (let i = 0; i < str.length; i++) data.setUint8(o + i, str.charCodeAt(i));
  };
  w(0, "RIFF");
  data.setUint32(4, 36 + n * ch * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, ch, true);
  data.setUint32(24, b.sampleRate, true);
  data.setUint32(28, b.sampleRate * ch * 2, true);
  data.setUint16(32, ch * 2, true);
  data.setUint16(34, 16, true);
  w(36, "data");
  data.setUint32(40, n * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, i) => b.getChannelData(i));
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, chans[c][i]));
      data.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  const bytes = new Uint8Array(data.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
