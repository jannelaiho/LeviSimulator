import { F } from "../net/protocol";
import { LIFT_HURRY, liftSpeed } from "../sim/physics";
import type { RiddenChair } from "../types";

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
/** on a hurried lift the same delay on the line is five times as many metres */
const HURRIED_PART_M = 30;
/** from one chair, cabin or towed rider to the next on the line */
const GAPS: Record<LiftKind, number> = { chair: 3.5, cabin: 3.5, tow: 2 };
const LINE_M = 1.2;
/** a place further along the line holds until it is this much too close, or a chair would swing between two of them */
const HOLDS = 0.9;
const JUMP_M = 0.05;
const SHIFT_EASE = 4;
const CATCH_UP_EASE = 1.5;
const SEATED_M = 1;
const PLACES: Record<LiftKind, number> = { chair: 4, cabin: 3, tow: 1 };

/** a friend not heard from is taken to ride on for this far, three seconds at the usual pace */
const UNHEARD_M = 15;

/** beside the rope, away from the towers: clear of the chairs on it, or of the skiers on a drag lift */
const ASIDE_M: Record<LiftKind, number> = { chair: 2.8, cabin: 2.8, tow: 1.6 };
const ASIDE_SPRING = 8;
/** their newest message says that they slow down before they are drawn doing it */
const PASSING_S = 0.6;
const SLIDE_EASE = 3;
const SLID_M = 0.3;
const BACK_ON_ROPE_M = 0.1;
/** a message that comes late is as good as a leap between the last two, so a pace is taken over this long */
const PACE_OVER_MS = 400;
/** messages held back can come in batches, each an old place with a new time: this many earlier ones have to show the hurry, and none may deny it */
const PACE_AGREED = 3;
/** a silence longer than this can end in a message so old that a hurry looks like the usual pace */
const STALL_MS = 250;
/** so the hurry is still believed then, but no longer than a stall and what comes late after it take */
const DOUBT_MS = 3000;
/** on a hurried ride, who has been heard for this long after a silence is where these messages say */
const HEARD_AGAIN_MS = 600;

type RideMessage = { t: number; x: number; y: number; z: number; speed: number; flags: number; mode: string };

/** What the lifts on this screen are like where a friend rides. */
export interface Ropes {
  /** whether the lift itself hurries there, along with me */
  hurries(x: number, z: number): boolean;
  /** whether the lift there has chairs, cabins or tows of its own to pass: a magic carpet has none */
  hasCarriers(kind: LiftKind, x: number, z: number): boolean;
  roomBeside(x: number, z: number): boolean;
  /** how far to move along the line to get clear of the lift's own carriers */
  clearOfCarriers(x: number, y: number, z: number, fx: number, fz: number): number;
}

/**
 * When a friend's ride was last sure to go faster than their lift does by itself, or 0 when it does not. Who only follows another's hurry does not say so.
 * `before`: the last answer on this ride, which stands while too few messages are left to judge by.
 */
export function hurriesOnLift(samples: readonly RideMessage[], kind: LiftKind, before = 0): number {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  if (last.flags & F.hurriesLift) return last.t;
  if (!last.speed) return 0;
  const most = 2 * liftSpeed(kind === "tow" ? "t-bar" : "chair_lift");
  let agree = 0;
  let otherwise = 0;
  for (let i = samples.length - 2; i >= 0 && samples[i].mode === "lift"; i--) {
    const from = samples[i];
    const silent = silentAfter(samples, i);
    if (silent && last.t - before < DOUBT_MS) otherwise = before;
    const ms = last.t - from.t;
    // after a gap the last place stands there twice, the second time just before the next one: only the first is true
    const isCopy = i ? from.x === samples[i - 1].x && from.z === samples[i - 1].z : !silent;
    if (ms < PACE_OVER_MS || isCopy) continue;
    if ((Math.hypot(last.x - from.x, last.z - from.z) / ms) * 1000 <= most) return otherwise;
    agree++;
  }
  return agree >= (before ? 1 : PACE_AGREED) ? last.t : before;
}

/** Whether nothing came for a while after this message. Only a silence puts in a copy of it: who is far away is always heard seldom. */
function silentAfter(samples: readonly RideMessage[], i: number): boolean {
  const m = samples[i];
  const next = samples[i + 1];
  return next.t - m.t > STALL_MS && next.x === m.x && next.z === m.z;
}

/**
 * How far a friend on a lift is at `now` beyond `drawn`, the place where they are shown. A message can come late but never early,
 * so the one that puts them furthest ahead is the truest: a stalled line, or an old place in a new message, does not move them.
 */
export function riddenSince(samples: readonly RideMessage[], drawn: Readonly<LiftPlace>, now: number, hurries = false): number {
  const n = samples.length - 1;
  const last = samples[n];
  if (!last) return 0;
  const fx = -Math.sin(drawn.yaw);
  const fz = -Math.cos(drawn.yaw);
  const faster = hurries ? LIFT_HURRY : 1;
  const pace = last.speed * levelShare(samples) * faster;
  let ahead = -Infinity;
  for (let i = n; i >= 0; i--) {
    const m = samples[i];
    // older ones say nothing once the ride has stopped or changed its pace
    if (i < n && (m.mode !== "lift" || !m.speed)) break;
    if (i < n && hurries) {
      if ((m.flags ^ last.flags) & F.hurriesLift || last.t - samples[i + 1].t > HEARD_AGAIN_MS) break;
      // while they are heard all along, an older place may be from before they sped up
      if (!silentAfter(samples, i)) continue;
    }
    const since = Math.min(UNHEARD_M * faster, (pace * Math.max(0, now - m.t)) / 1000);
    ahead = Math.max(ahead, (m.x - drawn.x) * fx + (m.z - drawn.z) * fz + since);
  }
  return ahead;
}

/** How much of a ride's way is level: the pace is measured along the rope. */
export function levelShare(samples: readonly RideMessage[]): number {
  const a = samples[0];
  const b = samples[samples.length - 1];
  const level = Math.hypot(b.x - a.x, b.z - a.z);
  return a.mode === "lift" && level > 1 ? level / Math.hypot(level, b.y - a.y) : 1;
}

class LiftRider implements LiftPlace, RiddenChair {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  kind: LiftKind = "chair";
  /** whose chair this rider sits in */
  host = -1;
  /** has shared a chair at the usual pace on this ride, so was not only passed */
  rodeAlong = false;
  /** riders in this rider's own chair */
  aboard = 1;
  /** where on the bench, to the right of its middle */
  bench = 0;
  /** ahead of or behind the one at the same place on the line */
  ahead = 0;
  /** the one they were moved clear of first */
  clearOf = -1;
  /** and the one they were moved clear of last */
  nextTo = -1;
  /** how many times they were moved on to clear the others */
  moves = 0;
  /** the rider's own place, wherever they are drawn */
  ownX = 0;
  ownY = 0;
  ownZ = 0;
  /** where their messages show them, before any move: a stalled line leaves this behind */
  shownX = 0;
  shownZ = 0;
  seen = false;
  /** from where the rider is to where they are drawn */
  dx = 0;
  dy = 0;
  dz = 0;
  restX = 0;
  restY = 0;
  restZ = 0;
  chairX = 0;
  chairZ = 0;
  /** whether this lift has carriers of its own to pass, asked once a ride */
  hasCarriers: boolean | null = null;
  /** seconds for which this ride still counts as going at another pace than the lift */
  passingFor = 0;
  /** how far to the right of the rope, and how fast that grows */
  out = 0;
  outBy = 0;
  /** how far along the line to be clear of the lift's own carriers, and how much of that is done */
  slot = 0;
  slid = 0;

  constructor(readonly id: number) {}

  get passing(): boolean {
    return this.passingFor > 0;
  }

  get aside(): boolean {
    return this.passing || this.sliding || Math.abs(this.out) > BACK_ON_ROPE_M;
  }

  get sliding(): boolean {
    return Math.abs(this.slot - this.slid) > SLID_M;
  }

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
 * Those who do not fit get the next chair on the line.
 * Only the drawing: everybody's own ride goes on as it is, and my own place never moves.
 */
export class SharedLift {
  private readonly riders: LiftRider[] = [];
  private placed = 0;
  /** the chairs, cabins and tows drawn this frame; one that is gone stays a frame longer */
  readonly chairs: RiddenChair[] = [];
  private listed = 0;
  /** whether my own ride hurries, or did a moment ago */
  hurried = false;
  ropes: Ropes | null = null;

  /** `seatAt`: how high a chair or cabin hangs at a place on the line, or null off every line */
  constructor(public seatAt: ((x: number, z: number) => number | null) | null = null) {}

  /** Whether two riders sit in one chair or cabin. */
  together(a: number, b: number): boolean {
    let host = -1;
    let other = -1;
    for (const r of this.riders) {
      if (r.id === a) host = r.host;
      else if (r.id === b) other = r.host;
    }
    return host >= 0 && host === other;
  }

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
      if (r.host === r.id) r.aboard = size;
    }
    for (const r of riders) r.seen = false;
    this.placed = 0;
    this.chairs.length = this.listed;
    this.listed = 0;
  }

  /**
   * Each rider once a frame, me first. The answer holds where to draw them. `lateM`: how far they have ridden on since they
   * were at that place, so that two games agree on who sits with whom. `hurries`: their ride goes at the hurried pace.
   */
  place(id: number, kind: LiftKind, at: Readonly<LiftPlace>, dt: number, heightAt: (x: number, z: number) => number, lateM = 0, hurries = false): LiftRider {
    const r = this.take(id);
    const { host, ahead, moves, nextTo } = r;
    if (r.kind !== kind) {
      r.host = -1;
      r.hasCarriers = null;
    }
    r.kind = kind;
    r.x = at.x;
    r.y = at.y;
    r.z = at.z;
    r.yaw = at.yaw;
    r.shownX = at.x;
    r.shownZ = at.z;
    r.ownX = at.x - Math.sin(at.yaw) * lateM;
    r.ownZ = at.z - Math.cos(at.yaw) * lateM;
    r.ownY = (lateM && kind !== "tow" && this.seatAt?.(r.ownX, r.ownZ)) || at.y;
    if (kind === "tow") r.host = r.id;
    this.keepPace(r, hurries, dt);
    if (kind === "tow" || !this.sitDown(r)) {
      this.slide(r, dt, heightAt);
      this.lineUp(r, heightAt);
      this.swingOut(r, dt, heightAt);
    } else r.out = r.outBy = r.slot = r.slid = 0;
    const dx = r.x - at.x;
    const dy = r.y - at.y;
    const dz = r.z - at.z;
    // a rider's own place jumps when a game stutters: whoever keeps their seat does not follow it
    const reseated = r.host !== host || r.ahead !== ahead || r.moves !== moves || r.nextTo !== nextTo;
    if (reseated && Math.hypot(dx - r.dx, dy - r.dy, dz - r.dz) > JUMP_M) {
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
    if (r.hasChair) this.listChair(r);
    return r;
  }

  private keepPace(r: LiftRider, hurries: boolean, dt: number): void {
    if (this.ropes && hurries !== this.ropes.hurries(r.x, r.z) && (r.hasCarriers ??= this.ropes.hasCarriers(r.kind, r.x, r.z))) {
      r.passingFor = PASSING_S;
      r.slot = 0;
      return;
    }
    if (!r.passing) return;
    r.passingFor -= dt;
    if (!r.passing && this.ropes) r.slot = this.ropes.clearOfCarriers(r.x, r.y, r.z, -Math.sin(r.yaw), -Math.cos(r.yaw));
  }

  private slide(r: LiftRider, dt: number, heightAt: (x: number, z: number) => number): void {
    if (!r.slot && !r.slid) return;
    r.slid += (r.slot - r.slid) * (1 - Math.exp(-SLIDE_EASE * dt));
    r.x -= Math.sin(r.yaw) * r.slid;
    r.z -= Math.cos(r.yaw) * r.slid;
    this.hang(r, heightAt);
  }

  /** Whoever overtakes the lift's own chairs, or is overtaken by them, goes past beside the rope. */
  private swingOut(r: LiftRider, dt: number, heightAt: (x: number, z: number) => number): void {
    const to = (r.passing || r.sliding) && this.ropes?.roomBeside(r.x, r.z) ? ASIDE_M[r.kind] : 0;
    const off = r.out - to;
    const push = r.outBy + ASIDE_SPRING * off;
    const fade = Math.exp(-ASIDE_SPRING * dt);
    r.out = to + (off + push * dt) * fade;
    r.outBy = (r.outBy - ASIDE_SPRING * push * dt) * fade;
    if (Math.abs(r.out) < 1e-3) return;
    r.x += Math.cos(r.yaw) * r.out;
    r.z -= Math.sin(r.yaw) * r.out;
    if (r.kind === "tow") r.y = heightAt(r.x, r.z);
  }

  private hang(r: LiftRider, heightAt: (x: number, z: number) => number): void {
    r.y = r.kind === "tow" ? heightAt(r.x, r.z) : (this.seatAt?.(r.x, r.z) ?? r.y);
  }

  private listChair(r: LiftRider): void {
    r.chairX = r.x + Math.cos(r.yaw) * r.chairSide;
    r.chairZ = r.z - Math.sin(r.yaw) * r.chairSide;
    this.chairs[this.listed++] = r;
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

  /** Whether there is a friend's chair to sit in. Those who share a chair already move to another only if all of them fit. */
  private sitDown(r: LiftRider): boolean {
    const party = r.host === r.id ? r.aboard : 1;
    let host: LiftRider | null = null;
    let best = JOIN_M;
    for (let i = 0; i < this.placed - 1; i++) {
      const o = this.riders[i];
      if (o.host !== o.id || o.kind !== r.kind || Math.cos(o.yaw - r.yaw) < 0.5) continue;
      const d = Math.hypot(o.ownX - r.ownX, o.ownY - r.ownY, o.ownZ - r.ownZ);
      // nobody is held back in the chair of somebody whose line has stalled: both distances, because every message is a little late
      const behindOwn = (o.shownX - r.ownX) * Math.sin(r.yaw) + (o.shownZ - r.ownZ) * Math.cos(r.yaw);
      const behindShown = (o.shownX - r.shownX) * Math.sin(r.yaw) + (o.shownZ - r.shownZ) * Math.cos(r.yaw);
      const heldBack = Math.min(behindOwn, behindShown);
      if (heldBack > (this.hurried || r.passing ? HURRIED_PART_M : PART_M)) continue;
      if (o.id === r.host && d < (this.hurried && r.rodeAlong ? HURRIED_PART_M : PART_M)) {
        host = o;
        break;
      }
      if (o.passing !== r.passing) continue;
      if (d < best && o.aboard + party <= PLACES[r.kind]) {
        best = d;
        host = o;
      }
    }
    if (!host) {
      if (r.host !== r.id) r.aboard = 1;
      r.host = r.id;
      return false;
    }
    if (r.host !== host.id) host.aboard++;
    if (!this.hurried) r.rodeAlong = true;
    r.host = host.id;
    r.ahead = r.moves = 0;
    const side = r.bench - host.bench;
    r.yaw = host.yaw;
    r.x = host.x + Math.cos(host.yaw) * side;
    r.y = host.y;
    r.z = host.z - Math.sin(host.yaw) * side;
    return true;
  }

  private lineUp(r: LiftRider, heightAt: (x: number, z: number) => number): void {
    const gap = GAPS[r.kind];
    const fx = -Math.sin(r.yaw);
    const fz = -Math.cos(r.yaw);
    let moves = 0;
    for (let round = 0; round < this.placed; round++) {
      let clear = true;
      for (let i = 0; i < this.placed - 1; i++) {
        const o = this.riders[i];
        if (o.kind !== r.kind || o.host !== o.id || o.passing !== r.passing || Math.cos(o.yaw - r.yaw) < 0.5) continue;
        const dx = r.x - (o.x - Math.cos(o.yaw) * o.out);
        const dz = r.z - (o.z + Math.sin(o.yaw) * o.out);
        const along = dx * fx + dz * fz;
        // somebody whose game stutters falls back for a moment: the others stay on their side of them meanwhile
        const crossed = o.id === r.clearOf && r.ahead * along < 0;
        if (Math.abs(along) > (crossed ? JOIN_M : moves && moves === r.moves ? gap * HOLDS : gap - 0.01) || Math.abs(dx * fz - dz * fx) > LINE_M) continue;
        if (!r.ahead) r.clearOf = o.id;
        r.ahead ||= along < (r.kind === "tow" ? 0 : 0.01) ? -1 : 1;
        const by = r.ahead * gap - along;
        r.x += fx * by;
        r.z += fz * by;
        r.nextTo = o.id;
        moves++;
        clear = false;
      }
      if (clear) break;
    }
    r.moves = moves;
    if (!moves) r.ahead = 0;
    else this.hang(r, heightAt);
  }
}
