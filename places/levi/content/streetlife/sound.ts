import { audio } from "../../../../game/src/audio";
import type { InstId } from "../../../../game/src/audio/bank";
import { defSfx } from "../../../../game/src/audio/sfx";
import { begins, EIGHTH_S, eighthsAt, PARTS, ROUND } from "./tune";
import type { SceneId } from "./scenes";

const INSTRUMENTS: readonly InstId[] = ["tuba", "accordion", "clarinet"];
const LOUD = [0.9, 0.4, 0.7];
const REF_M = 3.5;
/** A longer gap than this is a pause or a jump of the clock: the notes in between stay unplayed. */
const GAP = 4;

/** One note of the street band: `variant` is the instrument, `pitch` the rate over its own note, `speed` the seconds it lasts. */
defSfx("bandNote", 1, 1.2, (e, t, out, g, p, v, o) => {
  const smp = audio.bank?.get(INSTRUMENTS[v]);
  if (!smp) return;
  const src = e.ctx.createBufferSource();
  src.buffer = smp.buf;
  src.playbackRate.value = p;
  if (smp.loop) {
    src.loop = true;
    [src.loopStart, src.loopEnd] = smp.loop;
  }
  const loud = g * 0.4;
  const level = e.gain(loud, out);
  const end = t + (o.speed ?? 0.3);
  level.gain.setValueAtTime(loud, end);
  level.gain.linearRampToValueAtTime(0.0001, end + smp.rel * 3);
  src.connect(level);
  src.onended = () => level.disconnect();
  src.start(t);
  src.stop(end + smp.rel * 3);
});

const BASE = [36, 60, 60];
const note = { gain: 0, pitch: 1, variant: 0, speed: 0.3, ref: REF_M, reverb: 0.15 };

/** One of the three, who plays on whether or not anybody listens. */
export class Player {
  /** eighths since the start of the day */
  beat = Number.NaN;
  private readonly part;

  constructor(id: SceneId) {
    this.part = PARTS[id]!;
  }

  step(seconds: number, together: boolean, x: number, y: number, z: number, aloud: boolean): void {
    const part = this.part;
    const now = eighthsAt(seconds, part, together);
    const from = this.beat;
    this.beat = now;
    if (!aloud || !(now > from && now - from < GAP)) return;
    const long = together ? EIGHTH_S : EIGHTH_S / part.tempo;
    for (let i = 0; i < part.notes.length; i++) {
      const n = part.notes[i];
      if (!begins(n[0], from, now)) continue;
      const next = i + 1 < part.notes.length ? part.notes[i + 1][0] : ROUND;
      note.variant = part.sound;
      note.gain = LOUD[part.sound];
      note.pitch = 2 ** ((n[1] - BASE[part.sound]) / 12);
      note.speed = long * Math.min(3.4, Math.max(0.8, part.sound === 2 ? (next - n[0]) * 0.86 : 0.8));
      audio.playOutdoors("bandNote", x, y, z, note);
    }
  }
}
