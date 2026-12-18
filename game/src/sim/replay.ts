import { wx } from "../weather/state";
import { step } from "./index";
import { serialize, TICK } from "./state";
import type { Command, SimInput, SimState, SimWorld } from "./types";

export const REPLAY_VERSION = 1;
export const HASH_EVERY = 60;

export interface ReplayFrame {
  t: number;
  input?: SimInput;
  commands?: Command[];
  sync?: StatePatch;
  wx?: Record<string, unknown>;
}

export interface StatePatch {
  set: [string[], unknown][];
  del: string[][];
}

export interface TickBefore {
  state: string;
  wx: Record<string, unknown>;
}

export interface Recording {
  v: number;
  dt: number;
  start: string;
  wx?: Record<string, unknown>;
  ticks: number;
  hashEvery: number;
  frames: ReplayFrame[];
  hashes: [number, string][];
}

export interface ReplayResult {
  ok: boolean;
  ticks: number;
  divergedAt: number | null;
  expected: string | null;
  got: string | null;
  state: SimState;
}

export function hashState(s: SimState): string {
  return fnv1a(serialize(s));
}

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

  finish(): Recording {
    const h = this.rec.hashes;
    if (this.rec.ticks > 0 && h[h.length - 1]?.[0] !== this.rec.ticks) h.push([this.rec.ticks, fnv1a(this.post)]);
    return JSON.parse(JSON.stringify(this.rec)) as Recording;
  }
}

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
