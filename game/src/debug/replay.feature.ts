/**
 * Records the simulation while you play (window.__levi.replay, dev builds and ?debug only): start(), play, stop()
 * returns the recording, which replays headless with `node tools/replay.mjs recording.json`.
 */
import { defineFeature } from "../features/context";
import type { Command, SimInput } from "../sim";
import { Recorder, type Recording, type ReplayResult, replay, type TickBefore } from "../sim/replay";
import { serialize, TICK } from "../sim/state";
import { wx } from "../weather/state";

export interface ReplayHandle {
  readonly recording: boolean;
  /** steps recorded so far */
  readonly ticks: number;
  start(): void;
  /** the recording, or null when none was running */
  stop(): Recording | null;
  /** replays a recording from its own start state against the real world, leaving the live game alone */
  play(rec: Recording): Omit<ReplayResult, "state">;
}

export default defineFeature("replay", {
  mount(ctx) {
    if (!ctx.debugOn) return;
    let want = false;
    let rec: Recorder | null = null;
    let ticks = 0;
    let input: SimInput | null = null;
    let commands: Command[] = [];
    let before: TickBefore | null = null;
    ctx.onTick("preStep", (t) => {
      if (want) {
        want = false;
        rec = new Recorder(t.state, TICK, undefined, { ...wx });
      }
      if (!rec) return;
      input = structuredClone(t.input);
      commands = JSON.parse(JSON.stringify(ctx.commands)) as Command[];
      before = { state: serialize(t.state), wx: { ...wx } };
    });
    ctx.onTick("stepped", (t) => {
      if (!rec || !input || !before) return;
      rec.tick(input, commands, t.state, before);
      ticks++;
    });
    const handle: ReplayHandle = {
      get recording() {
        return want || rec !== null;
      },
      get ticks() {
        return ticks;
      },
      start() {
        want = true;
        rec = null;
        ticks = 0;
      },
      stop() {
        const out = rec ? rec.finish() : null;
        rec = null;
        want = false;
        return out;
      },
      play(r) {
        const { state: _state, ...result } = replay(r, ctx.simWorld);
        return result;
      },
    };
    ctx.debug("replay", handle);
  },
});
