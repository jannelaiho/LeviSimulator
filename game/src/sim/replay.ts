/**
 * Deterministic replay of the simulation. A recording holds the state at its first tick, every step's input and
 * commands, and a hash of the state every few ticks. Replaying feeds the same inputs through `step()` from the
 * same state and compares the hashes, so a bug seen once can be played back headless, and a change that makes
 * the simulation non-deterministic shows up as the first tick where the hashes part.
 *
 * Only what `step()` does is covered: systems that change the state outside it (tours, rides, NPC shoves in
 * boot/frame.ts) are not in the recording yet, so a recording taken in the running game can part from them. A few
 * sim modules also keep state outside SimState (the gondola door count in liftExit.ts, the cold-start crank in
 * vehicle.ts, the snow-car smoothing in snowCar.ts), and `step()` reads the live weather (`wx` in weather/state.ts),
 * which is not recorded; a recording started mid-way through those, or under other weather, can part too.
 * Recording copies every input and command, so it is a debugging and test tool, not something to leave on.
 */
import { step } from "./index";
import { serialize, TICK } from "./state";
import type { Command, SimInput, SimState, SimWorld } from "./types";

export const REPLAY_VERSION = 1;
/** ticks between state hashes in a recording (one a second at 60 ticks a second) */
export const HASH_EVERY = 60;

/** one step's input, stored only when it differs from the step before; commands only on steps that have any */
export interface ReplayFrame {
  t: number;
  input?: SimInput;
  commands?: Command[];
}

export interface Recording {
  v: number;
  /** seconds per step the recording was made with */
  dt: number;
  /** the state before the first recorded step, as JSON */
  start: string;
  ticks: number;
  hashEvery: number;
  frames: ReplayFrame[];
  /** [tick, hash] of the state after that many steps */
  hashes: [number, string][];
}

export interface ReplayResult {
  ok: boolean;
  /** steps replayed */
  ticks: number;
  /** the first checkpoint tick whose hash differs, or null */
  divergedAt: number | null;
  expected: string | null;
  got: string | null;
  state: SimState;
}

/**
 * Hash of everything a later step can read. Toasts (`events`) are dropped: the client drains them each frame, so
 * they are output, not state. FNV-1a over the JSON is enough to spot a difference; it is not meant to be secure.
 */
export function hashState(s: SimState): string {
  return fnv1a(serialize(s));
}

/** Records steps; call `tick()` once per step, right after `step()`, with exactly the input and commands passed to it. */
export class Recorder {
  private readonly rec: Recording;
  private last = "";

  constructor(s: SimState, dt = TICK, hashEvery = HASH_EVERY) {
    this.rec = { v: REPLAY_VERSION, dt, start: serialize(s), ticks: 0, hashEvery, frames: [], hashes: [] };
  }

  /** `s` is the state after the step this input and these commands drove. */
  tick(input: SimInput, commands: readonly Command[], s: SimState): void {
    const t = this.rec.ticks++;
    const json = JSON.stringify(input);
    const changed = json !== this.last;
    if (changed || commands.length) {
      const f: ReplayFrame = { t };
      if (changed) f.input = JSON.parse(json) as SimInput;
      if (commands.length) f.commands = JSON.parse(JSON.stringify(commands)) as Command[];
      this.rec.frames.push(f);
      this.last = json;
    }
    if (this.rec.ticks % this.rec.hashEvery === 0) this.rec.hashes.push([this.rec.ticks, hashState(s)]);
  }

  /** The recording so far, with a final hash of `s` when the last step was not a checkpoint. */
  finish(s: SimState): Recording {
    const h = this.rec.hashes;
    if (this.rec.ticks > 0 && h[h.length - 1]?.[0] !== this.rec.ticks) h.push([this.rec.ticks, hashState(s)]);
    return JSON.parse(JSON.stringify(this.rec)) as Recording;
  }
}

/** Plays a recording back through `step()` and stops at the first checkpoint whose hash differs. */
export function replay(rec: Recording, w: SimWorld): ReplayResult {
  if (rec.v !== REPLAY_VERSION) throw new Error(`replay: recording version ${rec.v}, expected ${REPLAY_VERSION}`);
  const s = JSON.parse(rec.start) as SimState;
  s.events = [];
  let input: SimInput | null = null;
  let fi = 0;
  let hi = 0;
  for (let t = 0; t < rec.ticks; t++) {
    const f = rec.frames[fi]?.t === t ? rec.frames[fi++] : null;
    if (f?.input) input = f.input;
    if (!input) throw new Error("replay: recording has no input for its first step");
    // step() may change the commands it is given; the recording keeps its own copy
    const commands = f?.commands ? (JSON.parse(JSON.stringify(f.commands)) as Command[]) : [];
    step(s, input, commands, w, rec.dt);
    s.events.length = 0;
    const cp = rec.hashes[hi];
    if (cp && cp[0] === t + 1) {
      hi++;
      const got = hashState(s);
      if (got !== cp[1]) return { ok: false, ticks: t + 1, divergedAt: t + 1, expected: cp[1], got, state: s };
    }
  }
  return { ok: true, ticks: rec.ticks, divergedAt: null, expected: null, got: null, state: s };
}

function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
