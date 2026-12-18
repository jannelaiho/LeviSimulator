/**
 * Deterministic replay of the simulation. A recording holds the state at its first tick, every step's input and
 * commands, and a hash of the state every few ticks. Replaying feeds the same inputs through `step()` from the
 * same state and compares the hashes, so a bug seen once can be played back headless, and a change that makes
 * the simulation non-deterministic shows up as the first tick where the hashes part.
 *
 * Whatever changes the state between two steps (tours, rides, NPC shoves in boot/frame.ts, loads) is recorded as a
 * patch applied before the next step, and the live weather `wx`, which `step()` reads, as changed fields. A
 * module that keeps state outside SimState would part a replay; keep it in SimState.
 * Recording serialises the state twice a step, so it is a debugging and test tool, not something to leave on.
 */
import { wx } from "../weather/state";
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
  sync?: StatePatch;
  wx?: Record<string, unknown>;
}

/** what changed outside step(): values at a path of one or two keys into the state, and paths that were removed */
export interface StatePatch {
  set: [string[], unknown][];
  del: string[][];
}

export interface TickBefore {
  /** the serialised state just before the step */
  state: string;
  wx: Record<string, unknown>;
}

export interface Recording {
  v: number;
  /** seconds per step the recording was made with */
  dt: number;
  /** the state before the first recorded step, as JSON */
  start: string;
  wx?: Record<string, unknown>;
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
  private post: string;
  private readonly wxJson: Record<string, string> = {};

  constructor(s: SimState, dt = TICK, hashEvery = HASH_EVERY, live?: Record<string, unknown>) {
    const start = serialize(s);
    this.post = start;
    this.rec = { v: REPLAY_VERSION, dt, start, ticks: 0, hashEvery, frames: [], hashes: [] };
    if (live) {
      this.rec.wx = JSON.parse(JSON.stringify(live)) as Record<string, unknown>;
      for (const k in live) this.wxJson[k] = JSON.stringify(live[k]);
    }
  }

  /**
   * `s` is the state after the step this input and these commands drove. `before` is the state and weather as the
   * step saw them, when something may have changed them since the previous step.
   */
  tick(input: SimInput, commands: readonly Command[], s: SimState, before?: TickBefore): void {
    const t = this.rec.ticks++;
    const json = JSON.stringify(input);
    const changed = json !== this.last;
    const f: ReplayFrame = { t };
    if (before && before.state !== this.post) f.sync = diffState(this.post, before.state);
    if (before) {
      for (const k in before.wx) {
        const j = JSON.stringify(before.wx[k]);
        if (j === this.wxJson[k]) continue;
        this.wxJson[k] = j;
        (f.wx ??= {})[k] = JSON.parse(j);
      }
    }
    if (changed) f.input = JSON.parse(json) as SimInput;
    if (commands.length) f.commands = JSON.parse(JSON.stringify(commands)) as Command[];
    if (changed || commands.length || f.sync || f.wx) {
      this.rec.frames.push(f);
      this.last = json;
    }
    this.post = serialize(s);
    if (this.rec.ticks % this.rec.hashEvery === 0) this.rec.hashes.push([this.rec.ticks, fnv1a(this.post)]);
  }

  /** The recording so far, with a final hash of the state after the last step when the last step was not a checkpoint. */
  finish(): Recording {
    const h = this.rec.hashes;
    if (this.rec.ticks > 0 && h[h.length - 1]?.[0] !== this.rec.ticks) h.push([this.rec.ticks, fnv1a(this.post)]);
    return JSON.parse(JSON.stringify(this.rec)) as Recording;
  }
}

/** Plays a recording back through `step()` and stops at the first checkpoint whose hash differs. */
export function replay(rec: Recording, w: SimWorld): ReplayResult {
  if (rec.v !== REPLAY_VERSION) throw new Error(`replay: recording version ${rec.v}, expected ${REPLAY_VERSION}`);
  const s = JSON.parse(rec.start) as SimState;
  s.events = [];
  const saved = { ...wx };
  if (rec.wx) Object.assign(wx, rec.wx);
  try {
    return play(rec, w, s);
  } finally {
    Object.assign(wx, saved);
  }
}

function play(rec: Recording, w: SimWorld, s: SimState): ReplayResult {
  let input: SimInput | null = null;
  let fi = 0;
  let hi = 0;
  for (let t = 0; t < rec.ticks; t++) {
    const f = rec.frames[fi]?.t === t ? rec.frames[fi++] : null;
    if (f?.sync) applyPatch(s, f.sync);
    if (f?.wx) Object.assign(wx, f.wx);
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

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function diffState(a: string, b: string): StatePatch {
  const A = JSON.parse(a) as Record<string, unknown>;
  const B = JSON.parse(b) as Record<string, unknown>;
  const patch: StatePatch = { set: [], del: [] };
  const diff = (path: string[], x: unknown, y: unknown): void => {
    if (JSON.stringify(x) === JSON.stringify(y)) return;
    if (path.length === 0 && isPlain(x) && isPlain(y)) {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) diff([k], x[k], y[k]);
    } else if (path.length === 1 && isPlain(x) && isPlain(y)) {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) diff([path[0], k], x[k], y[k]);
    } else if (y === undefined) patch.del.push(path);
    else patch.set.push([path, y]);
  };
  diff([], A, B);
  return patch;
}

function applyPatch(s: SimState, patch: StatePatch): void {
  const root = s as SimState & Record<string, Record<string, unknown>>;
  for (const [path, v] of patch.set) {
    if (path.length === 1) root[path[0]] = v as Record<string, unknown>;
    else root[path[0]][path[1]] = v;
  }
  for (const path of patch.del) {
    if (path.length === 1) delete root[path[0]];
    else delete root[path[0]][path[1]];
  }
}

function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
