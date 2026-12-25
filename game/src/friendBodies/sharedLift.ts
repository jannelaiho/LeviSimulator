export type LiftKind = "chair" | "cabin" | "tow";

export interface LiftPlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const SEAT_APART_M = 1.9 / 3;
/** how far a second's difference in boarding puts two friends apart, as either of them sees it */
const JOIN_M = 6;
/** the clocks of two riders drift a little, so a shared chair holds on for longer than it takes to share one */
const PART_M = 8;
const TOW_GAP_M = 2;
const TOW_LINE_M = 1.2;
const JUMP_M = 0.5;
const SHIFT_EASE = 4;
const CATCH_UP_EASE = 1.5;
const SEATED_M = 1;
const PLACES: Record<LiftKind, number> = { chair: 4, cabin: 3, tow: 1 };

class LiftRider implements LiftPlace {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  kind: LiftKind = "chair";
  /** whose chair this rider sits in */
  host = -1;
  /** riders in this rider's own chair */
  aboard = 0;
  /** where on the bench, to the right of its middle */
  bench = 0;
  /** ahead of or behind the one towed at the same place */
  ahead = 0;
  seen = false;
  /** from where the rider is to where they are drawn */
  dx = 0;
  dy = 0;
  dz = 0;
  restX = 0;
  restY = 0;
  restZ = 0;

  constructor(readonly id: number) {}

  /** To the right, how far the chair is drawn from its own rider. */
  get chairSide(): number {
    return -this.bench;
  }

  /** A guest keeps a chair of their own until they have come up to the shared one. */
  get hasChair(): boolean {
    return this.host === this.id || Math.hypot(this.restX, this.restY, this.restZ) > SEATED_M;
  }
}

/**
 * Friends who get on a lift together ride in one chair, side by side, and one behind the other on a drag lift.
 * Only the drawing: everybody's own ride goes on as it is, and my own place never moves.
 */
export class SharedLift {
  private readonly riders: LiftRider[] = [];
  private placed = 0;

  /** Starts a frame: the seats on each bench go by id, so that everybody sees the same order. */
  begin(dt: number): void {
    const { riders } = this;
    for (let i = riders.length - 1; i >= 0; i--) if (!riders[i].seen) riders.splice(i, 1);
    const k = 1 - Math.exp(-SHIFT_EASE * dt);
    for (const r of riders) {
      let size = 0;
      let slot = 0;
      for (const o of riders) {
        if (o.host !== r.host) continue;
        size++;
        if (o.id < r.id) slot++;
      }
      r.bench += ((slot - (size - 1) / 2) * SEAT_APART_M - r.bench) * k;
    }
    for (const r of riders) {
      r.seen = false;
      r.aboard = 0;
    }
    this.placed = 0;
  }

  /** Each rider once a frame, me first. The answer holds where to draw them. */
  place(id: number, kind: LiftKind, at: Readonly<LiftPlace>, dt: number, heightAt: (x: number, z: number) => number): LiftRider {
    const r = this.take(id);
    if (r.kind !== kind) r.host = -1;
    r.kind = kind;
    r.x = at.x;
    r.y = at.y;
    r.z = at.z;
    r.yaw = at.yaw;
    if (kind === "tow") this.lineUp(r, heightAt);
    else this.sitDown(r);
    const dx = r.x - at.x;
    const dy = r.y - at.y;
    const dz = r.z - at.z;
    if (Math.hypot(dx - r.dx, dy - r.dy, dz - r.dz) > JUMP_M) {
      r.restX += r.dx - dx;
      r.restY += r.dy - dy;
      r.restZ += r.dz - dz;
    }
    r.dx = dx;
    r.dy = dy;
    r.dz = dz;
    const k = Math.exp(-CATCH_UP_EASE * dt);
    r.x += r.restX *= k;
    r.y += r.restY *= k;
    r.z += r.restZ *= k;
    return r;
  }

  /** Riders placed this frame come first in the list, in the order they came. */
  private take(id: number): LiftRider {
    const { riders } = this;
    let i = 0;
    while (i < riders.length && riders[i].id !== id) i++;
    if (i === riders.length) riders.push(new LiftRider(id));
    const r = riders[i];
    riders[i] = riders[this.placed];
    riders[this.placed++] = r;
    r.seen = true;
    return r;
  }

  private sitDown(r: LiftRider): void {
    let host: LiftRider | null = null;
    let best = JOIN_M;
    for (let i = 0; i < this.placed - 1; i++) {
      const o = this.riders[i];
      if (o.host !== o.id || o.kind !== r.kind || o.aboard >= PLACES[r.kind] || Math.cos(o.yaw - r.yaw) < 0.5) continue;
      const d = Math.hypot(o.x - r.x, o.y - r.y, o.z - r.z);
      if (o.id === r.host && d < PART_M) {
        host = o;
        break;
      }
      if (d < best) {
        best = d;
        host = o;
      }
    }
    if (!host) {
      r.host = r.id;
      r.aboard = 1;
      return;
    }
    host.aboard++;
    r.host = host.id;
    const side = r.bench - host.bench;
    r.yaw = host.yaw;
    r.x = host.x + Math.cos(host.yaw) * side;
    r.y = host.y;
    r.z = host.z - Math.sin(host.yaw) * side;
  }

  private lineUp(r: LiftRider, heightAt: (x: number, z: number) => number): void {
    r.host = r.id;
    const fx = -Math.sin(r.yaw);
    const fz = -Math.cos(r.yaw);
    let moved = false;
    for (let round = 0; round < this.placed; round++) {
      let clear = true;
      for (let i = 0; i < this.placed - 1; i++) {
        const o = this.riders[i];
        if (o.kind !== "tow") continue;
        const dx = r.x - o.x;
        const dz = r.z - o.z;
        const along = dx * fx + dz * fz;
        if (Math.abs(along) > TOW_GAP_M - 0.01 || Math.abs(dx * fz - dz * fx) > TOW_LINE_M) continue;
        r.ahead ||= along < 0 ? -1 : 1;
        const by = r.ahead * TOW_GAP_M - along;
        r.x += fx * by;
        r.z += fz * by;
        moved = true;
        clear = false;
      }
      if (clear) break;
    }
    if (moved) r.y = heightAt(r.x, r.z);
    else r.ahead = 0;
  }
}
