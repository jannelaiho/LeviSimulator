import { AXLE_F, AXLE_R, pathAt, type BusLineRoute } from "./route";
import { smooth } from "../math.ts";

/** Half width, nose and tail, in metres from the origin of a vehicle. */
export type Foot = readonly [number, number, number];

/** Where a coach leaves its lane, sideways by `off` metres (left is negative) between two ramps. No detour: `off` is 0. */
export interface Detour {
  off: number;
  from: number;
  rampIn: number;
  back: number;
  rampOut: number;
}
export interface Zone {
  x: number;
  z: number;
  yaw: number;
  box: [number, number, number];
}
export const noDetour = (): Detour => ({ off: 0, from: 0, rampIn: 1, back: 0, rampOut: 1 });

/** It stands there until somebody moves it. */
export const STANDS = 1;
/** Looked at only during a detour: in its lane the coach looks straight ahead for people itself. */
export const PERSON = 2;
const BESIDE = 4;
const TOUCHED = 8;

const MAX = 512;
const MARGIN = 0.25;
/** Less than when planning, so that a detour once chosen stays open. */
const DRIVE_MARGIN = 0.1;
/** The side of the coach may reach this far past the road, into the soft foot of the snowbank. */
const EDGE = 0.5;
const RAMP_S = 2.6;
export const RAMP_MIN = 8;
const RAMP_EASY = 15;
const RAMP_MAX = 28;
/** The coach is out of its lane this much before its nose gets there, so that its tail follows in time. */
const LEAD_M = 5;
/** Room it leaves to what stands in its lane, to steer round it from a standstill. */
export const STAND_OFF_M = 16;
const NEXT_M = 24;
const LONGEST_M = 45;
const BESIDE_M = 8;
const NORMAL_M = 3;
/** In a bend the way back into the lane may have to start before the tail is past. */
const BACK_EARLY = [0, 4, 8];
/** A detour is tried every so many metres. First only at every `ROUGH`th place: the coach is long, so what blocks it shows at once. */
const TRY_M = 0.5;
const ROUGH = 8;
/** More than the coach moves within half a rough step, also on the outside of a bend. */
const NEAR_M = 4;
const SIDES = [0.4, -0.4, 0.7, -0.8, -1.2, -1.6, -2, -2.4, -2.8, -3.2, -3.6, -4, -4.4, -4.8];

export const rampFor = (v: number) => Math.min(RAMP_MAX, Math.max(RAMP_EASY, v * RAMP_S));
const p4 = [0, 0, 0, 0];
const at = { x: 0, z: 0, fx: 0, fz: 0 };
const plain = noDetour();

export function sideAt(d: Detour, q: number): number {
  if (!d.off || q <= d.from) return 0;
  if (q < d.from + d.rampIn) return d.off * smooth((q - d.from) / d.rampIn);
  if (q <= d.back) return d.off;
  return q < d.back + d.rampOut ? d.off * (1 - smooth((q - d.back) / d.rampOut)) : 0;
}

export class DetourPlanner {
  private n = 0;
  private cars = 0;
  private readonly x = new Float64Array(MAX);
  private readonly z = new Float64Array(MAX);
  private readonly fx = new Float64Array(MAX);
  private readonly fz = new Float64Array(MAX);
  private readonly hw = new Float64Array(MAX);
  private readonly hl = new Float64Array(MAX);
  private readonly pace = new Float64Array(MAX);
  private readonly flags = new Uint8Array(MAX);
  private readonly near = new Uint16Array(MAX);
  private nearN = 0;
  /** Per side, where along the line the last try met something. */
  private readonly shutAt = new Float64Array(SIDES.length);
  /** What `free` met first: one that stands. */
  metStanding = false;
  /** The middle of what `free` met first. */
  metX = 0;
  metZ = 0;

  constructor(
    private route: BusLineRoute,
    private box: Foot,
    private drivable: (x: number, z: number) => boolean,
  ) {}

  clear(): void {
    this.n = this.cars = 0;
  }

  /** Everything without the PERSON flag has to be added first. `pace` is its speed forwards, as a share of the coach's. */
  add(x: number, z: number, yaw: number, foot: Foot, flags: number, passed: boolean, pace = 0): void {
    if (this.n >= MAX) return;
    if (!(flags & PERSON)) this.cars++;
    const i = this.n++,
      fx = -Math.sin(yaw),
      fz = -Math.cos(yaw),
      mid = (foot[1] - foot[2]) / 2;
    this.x[i] = x + fx * mid;
    this.z[i] = z + fz * mid;
    this.fx[i] = fx;
    this.fz[i] = fz;
    this.pace[i] = passed ? pace : 0;
    this.hw[i] = foot[0];
    this.hl[i] = (foot[1] + foot[2]) / 2;
    this.flags[i] = flags | (passed ? BESIDE : 0);
  }

  private axle(q: number, d: Detour): void {
    const { pts, cum, total } = this.route;
    const w = ((q % total) + total) % total;
    pathAt(pts, cum, w, p4);
    const side = sideAt(d, q);
    if (!side) return;
    const x = p4[0],
      z = p4[1];
    pathAt(pts, cum, (w + NORMAL_M) % total, p4);
    const bx = p4[0],
      bz = p4[1];
    pathAt(pts, cum, (w - NORMAL_M + total) % total, p4);
    const dx = bx - p4[0],
      dz = bz - p4[1],
      l = Math.hypot(dx, dz) || 1;
    p4[0] = x - (dz / l) * side;
    p4[1] = z + (dx / l) * side;
  }

  /** The pose of a coach that is `s` metres along the line. The result is reused by the next call. */
  pose(s: number, d: Detour): Readonly<typeof at> {
    this.axle(s + AXLE_F, d);
    const x = p4[0],
      z = p4[1];
    this.axle(s - AXLE_R, d);
    const dx = x - p4[0],
      dz = z - p4[1],
      l = Math.hypot(dx, dz) || 1,
      k = AXLE_R / (AXLE_F + AXLE_R);
    at.x = p4[0] + dx * k;
    at.z = p4[1] + dz * k;
    at.fx = dx / l;
    at.fz = dz / l;
    return at;
  }

  /** Whether the coach, at the pose last asked for, touches thing `i`. */
  private touches(i: number, margin = MARGIN, driven = 0): boolean {
    const mid = (this.box[1] - this.box[2]) / 2,
      hl = (this.box[1] + this.box[2]) / 2,
      hw = this.box[0] + margin;
    const run = driven * this.pace[i];
    const dx = this.x[i] + this.fx[i] * run - at.x - at.fx * mid,
      dz = this.z[i] + this.fz[i] * run - at.z - at.fz * mid;
    const L = this.hl[i],
      W = this.hw[i],
      reach = hl + hw + L + W;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) return false;
    const cos = Math.abs(at.fx * this.fx[i] + at.fz * this.fz[i]),
      sin = Math.abs(at.fx * this.fz[i] - at.fz * this.fx[i]);
    return (
      Math.abs(dx * at.fx + dz * at.fz) < hl + L * cos + W * sin &&
      Math.abs(dz * at.fx - dx * at.fz) < hw + L * sin + W * cos &&
      Math.abs(dx * this.fx[i] + dz * this.fz[i]) < L + hl * cos + hw * sin &&
      Math.abs(dz * this.fx[i] - dx * this.fz[i]) < W + hl * sin + hw * cos
    );
  }

  /** Out of its lane the coach also minds what is beside it, unless it touches that already. */
  private noteTouched(s: number, d: Detour): void {
    this.pose(s, d);
    for (let i = 0; i < this.n; i++) {
      if (!(this.flags[i] & BESIDE)) continue;
      if (this.touches(i, DRIVE_MARGIN)) this.flags[i] |= TOUCHED;
      else this.flags[i] &= ~TOUCHED;
    }
  }

  /** The first thing in the way at the pose last asked for, or -1. Without `wide` only vehicles ahead count. */
  private hit(wide: boolean, margin = MARGIN, driven = 0): number {
    const n = wide ? this.n : this.cars,
      skip = wide ? TOUCHED : BESIDE;
    for (let i = 0; i < n; i++) if (!(this.flags[i] & skip) && this.touches(i, margin, driven)) return i;
    return -1;
  }

  /** Metres the coach can drive on before it touches something, `reach` at most. */
  free(s: number, d: Detour, reach: number): number {
    this.metStanding = false;
    if (!this.cars && !d.off) return reach;
    if (d.off) this.noteTouched(s, d);
    for (let q = Math.ceil(s); q < s + reach; q++) {
      this.pose(q, d);
      const i = this.hit(d.off !== 0, d.off ? DRIVE_MARGIN : MARGIN, q - s);
      if (i < 0) continue;
      this.metStanding = !!(this.flags[i] & STANDS);
      this.metX = this.x[i];
      this.metZ = this.z[i];
      return Math.max(0, q - 1 - s);
    }
    return reach;
  }

  /** Whether a vehicle comes the other way beside the lane, up to `reach` metres ahead. */
  meets(s: number, x: number, z: number, yaw: number, reach: number): boolean {
    const { pts, cum, total } = this.route;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    for (let q = 0; q < reach; q += 4) {
      pathAt(pts, cum, (((s + q) % total) + total) % total, p4);
      if (Math.abs(p4[0] - x) < BESIDE_M && Math.abs(p4[1] - z) < BESIDE_M && p4[2] * fx + p4[3] * fz < -0.6) return true;
    }
    return false;
  }

  freeBehind(s: number, d: Detour): boolean {
    for (let i = 0; i < this.n; i++) {
      this.pose(s, d);
      if (this.touches(i)) continue;
      this.pose(s - 1, d);
      if (this.touches(i)) return false;
      this.pose(s - 2.5, d);
      if (this.touches(i)) return false;
    }
    return true;
  }

  /** Looks for a way round what stands `gap` metres ahead and writes it to `out`. False when there is none from here. */
  plan(s: number, gap: number, v: number, out: Detour): boolean {
    const rampIn = Math.min(gap, rampFor(v));
    if (rampIn < RAMP_MIN) return false;
    const first = s + gap;
    let last = first;
    for (let q = Math.ceil(first); q <= last + NEXT_M; q++) {
      this.pose(q, plain);
      const i = this.hit(false);
      if (i < 0) continue;
      if (!(this.flags[i] & STANDS)) break;
      last = q + 1;
      if (last - first > LONGEST_M) return false;
    }
    out.from = Math.max(s, first - rampIn - LEAD_M) + AXLE_F;
    out.rampIn = rampIn;
    out.rampOut = Math.max(RAMP_EASY, rampIn);
    this.noteTouched(s, plain);
    this.shutAt.fill(Infinity);
    for (const early of BACK_EARLY) {
      out.back = Math.max(first, last - early) + AXLE_F;
      for (let i = 0; i < SIDES.length; i++) {
        const sameWayThere = this.shutAt[i] + AXLE_F <= out.back;
        if (sameWayThere) continue;
        out.off = SIDES[i];
        this.shutAt[i] = this.shutPlace(s, out);
        if (this.shutAt[i] === Infinity) return true;
      }
    }
    out.off = 0;
    return false;
  }

  /** The stretch of the other lane that a detour takes, as a vehicle that stands there. */
  zone(d: Detour, out: Zone): void {
    this.axle(d.from + d.rampIn / 2, d);
    const x = p4[0],
      z = p4[1];
    this.axle(d.back + d.rampOut / 2, d);
    out.x = (x + p4[0]) / 2;
    out.z = (z + p4[1]) / 2;
    out.yaw = Math.atan2(x - p4[0], z - p4[1]);
    out.box[0] = this.box[0];
    out.box[1] = out.box[2] = Math.hypot(p4[0] - x, p4[1] - z) / 2 + 2;
  }

  /** A place along the detour where the coach meets something or leaves the road, Infinity when it is open. */
  private shutPlace(s: number, d: Detour): number {
    const n = Math.ceil((d.back + d.rampOut + AXLE_R - s) / TRY_M);
    for (let k = 0; k < n; k += ROUGH) {
      const q = s + k * TRY_M;
      this.pose(q, d);
      if (this.leavesRoad(q, d) || this.hit(true, MARGIN, q - s) >= 0) return q;
    }
    for (let k = 0; k < n; k += ROUGH) {
      const middle = s + (k + ROUGH / 2) * TRY_M;
      this.pose(middle, d);
      this.noteNear(middle - s);
      for (let j = k + 1; j < k + ROUGH && j < n; j++) {
        const q = s + j * TRY_M;
        this.pose(q, d);
        if (this.leavesRoad(q, d) || this.hitsNear(q - s)) return q;
      }
    }
    return Infinity;
  }

  /** Whether the coach, at the pose last asked for, is off the road with its outer side. */
  private leavesRoad(q: number, d: Detour): boolean {
    const side = sideAt(d, q + AXLE_F);
    if (Math.abs(side) < 0.3) return false;
    const out = Math.sign(side) * (this.box[0] - EDGE),
      x = at.x - at.fz * out,
      z = at.z + at.fx * out;
    return !this.drivable(x + at.fx * this.box[1], z + at.fz * this.box[1]) || !this.drivable(x, z);
  }

  /** Keeps what the coach could touch within half a rough step of the pose last asked for. */
  private noteNear(driven: number): void {
    const coach = this.box[0] + Math.max(this.box[1], this.box[2]) + MARGIN + NEAR_M;
    this.nearN = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.flags[i] & TOUCHED) continue;
      const pace = this.pace[i],
        run = driven * pace,
        reach = coach + this.hl[i] + this.hw[i] + Math.abs(pace) * NEAR_M;
      if (Math.abs(this.x[i] + this.fx[i] * run - at.x) < reach && Math.abs(this.z[i] + this.fz[i] * run - at.z) < reach) this.near[this.nearN++] = i;
    }
  }

  private hitsNear(driven: number): boolean {
    for (let k = 0; k < this.nearN; k++) if (this.touches(this.near[k], MARGIN, driven)) return true;
    return false;
  }
}
