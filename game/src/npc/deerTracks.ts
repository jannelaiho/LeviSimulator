import { clamp } from "../math.ts";
import { strideHz } from "./deerGait.ts";

interface Track {
  x: number;
  z: number;
  v: number;
  /** Metres it moved in a second, as last seen. */
  went: number;
  /** Stride position, 0..1. */
  phase: number;
  seen: number;
}

const FASTEST = 25;
const JITTER_M = 0.3;
const TOP_GAIT = 13;

/** The strides of reindeer that are only ever told where they are: speed and steps come from how far each one moved. */
export class DeerTracks {
  private readonly tracks: Track[];
  private frame = 1;
  private dt = 0;

  constructor(capacity: number) {
    this.tracks = Array.from({ length: capacity }, () => ({ x: 0, z: 0, v: 0, went: 0, phase: 0, seen: -1 }));
  }

  begin(dt: number): void {
    this.frame++;
    this.dt = dt;
  }

  /** `size` is the reindeer's scale: a big one takes longer strides. */
  at(x: number, z: number, size: number, start: number): Readonly<Track> {
    let near: Track | null = null;
    let spare = this.tracks[0];
    let best = Infinity;
    for (const t of this.tracks) {
      if (t.seen === this.frame) continue;
      if (spare.seen === this.frame || t.seen < spare.seen) spare = t;
      if (t.seen !== this.frame - 1) continue;
      const d = Math.hypot(x - t.x, z - t.z);
      if (d < best && d < Math.max(FASTEST, t.went * 1.5) * this.dt + JITTER_M) (best = d), (near = t);
    }
    const t = near ?? spare;
    if (!near) (t.v = t.went = 0), (t.phase = start % 1);
    else if (this.dt > 0) {
      t.went = best / this.dt;
      const v = Math.min(TOP_GAIT, t.went / size);
      t.v += (v - t.v) * clamp(this.dt * 8, 0, 1);
      if (t.v < 0.05) t.v = 0;
      else t.phase = (t.phase + strideHz(t.v) * this.dt) % 1;
    }
    t.x = x;
    t.z = z;
    t.seen = this.frame;
    return t;
  }
}
