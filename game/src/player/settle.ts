import { type Pose, THIGH } from "../npc/rig";
import { clamp, smooth } from "../math.ts";
import { NUM_KEYS } from "./poseKeys";

const WALK_SPEED = 1.9;
const WALK_LEAST = 0.18;
const WALK_MOST = 0.7;
const SIT_S = 0.6;
const STAND_S = 0.5;
const STEP_AWAY_SPEED = 2;
/** Farther than a step and a turn: the player was put there, and did not sit down. */
const JUMP_M = 2.6;
const ROUND = 0.62;
const STEP_M = 0.55;
const LEAN = 0.62;
const SAT_HIP = 1.45;

export interface Place {
  x: number;
  z: number;
  yaw: number;
}

const unsmooth = (v: number): number => 0.5 - Math.sin(Math.asin(1 - 2 * v) / 3);

/** How far the hips are in front of the seat, as a share of the reach, with the feet planted. */
const hipsOut = (k: number): number => 1 - Math.sin(SAT_HIP * k) / Math.sin(SAT_HIP);

const WALK_OFF_M = 0.06;
const WALK_OFF_MOST = 1.2;
const NEAR_M = 0.04;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Draws the way from standing to sitting and back: the simulation does both in one tick. */
export class Settle {
  /** 0 standing, 1 seated. */
  k = 0;
  readonly at: Place = { x: 0, z: 0, yaw: 0 };
  active = false;
  walk = 0;
  phase = 0;
  private readonly from: Place = { x: 0, z: 0, yaw: 0 };
  private readonly last: Place = { x: Number.NaN, z: 0, yaw: 0 };
  private readonly seat: Place = { x: 0, z: 0, yaw: 0 };
  private readonly up = { x: 0, z: 0 };
  private readonly round = { x: 0, z: 0 };
  private seated = false;
  private t = 0;
  private walkS = 0;
  private k0 = 0;
  private leaving = 0;

  reset(): void {
    this.last.x = Number.NaN;
    this.active = false;
    this.walk = 0;
  }

  /** `reach` is how far in front of the seat there is room to stand. Returns whether `at` stands in for the given place. */
  step(dt: number, seated: boolean, x: number, z: number, yaw: number, reach = THIGH): boolean {
    const { last, at } = this;
    const jumped = !(Math.hypot(x - last.x, z - last.z) < JUMP_M);
    if (jumped) {
      this.active = false;
      this.k = seated ? 1 : 0;
    } else if (seated !== this.seated) this.start(seated, x, z, yaw, reach);
    else if (this.active && !seated && (this.leaving > 0 || Math.hypot(x - this.up.x, z - this.up.z) > WALK_OFF_M)) this.leaving += dt;
    this.seated = seated;
    last.x = x;
    last.z = z;
    last.yaw = yaw;
    if (!this.active) {
      this.walk = 0;
      this.k = seated ? 1 : 0;
      return false;
    }
    this.t += dt;
    const px = at.x,
      pz = at.z;
    if (seated) this.sitting(reach);
    else if (this.leaving > 0) this.walkOff(x, z, yaw, dt);
    else this.standing(x, z, yaw, reach);
    const moved = Math.hypot(at.x - px, at.z - pz);
    this.phase += (moved / STEP_M) * Math.PI;
    const pace = dt > 0 ? Math.min(1, moved / dt / WALK_SPEED) * (1 - this.k) : this.walk;
    this.walk += (pace - this.walk) * (1 - Math.exp(-18 * dt));
    return this.active;
  }

  private start(seated: boolean, x: number, z: number, yaw: number, reach: number): void {
    const { from, last, seat, at, round } = this;
    const here = this.active ? at : last;
    from.x = here.x;
    from.z = here.z;
    from.yaw = here.yaw;
    at.x = from.x;
    at.z = from.z;
    at.yaw = from.yaw;
    this.t = seated ? 0 : unsmooth(1 - this.k) * STAND_S;
    this.k0 = this.k;
    this.leaving = 0;
    this.phase = 0;
    this.active = true;
    if (!seated) {
      this.up.x = x;
      this.up.z = z;
      return;
    }
    seat.x = x;
    seat.z = z;
    seat.yaw = yaw;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const ahead = (from.x - x) * fx + (from.z - z) * fz;
    const aside = (from.x - x) * -fz + (from.z - z) * fx;
    const behind = clamp((reach - ahead) / reach, 0, 1);
    const side = (aside < 0 ? -1 : 1) * ROUND * behind;
    round.x = x + fx * reach * 0.6 - fz * side;
    round.z = z + fz * reach * 0.6 + fx * side;
    const way = Math.hypot(round.x - from.x, round.z - from.z) + Math.hypot(x + fx * reach - round.x, z + fz * reach - round.z);
    this.walkS = clamp(way / WALK_SPEED, WALK_LEAST, WALK_MOST);
  }

  private sitting(reach: number): void {
    const { from, at, seat, round } = this;
    const u = smooth(clamp(this.t / this.walkS, 0, 1));
    this.k = this.k0 + (1 - this.k0) * smooth(clamp((this.t - this.walkS * 0.85) / SIT_S, 0, 1));
    // the feet stay where they stopped while the hips go back over the seat
    const out = reach * hipsOut(this.k);
    const ex = seat.x - Math.sin(seat.yaw) * out,
      ez = seat.z - Math.cos(seat.yaw) * out;
    const a = (1 - u) * (1 - u),
      b = 2 * u * (1 - u),
      c = u * u;
    at.x = a * from.x + b * round.x + c * ex;
    at.z = a * from.z + b * round.z + c * ez;
    at.yaw = from.yaw + wrap(seat.yaw - from.yaw) * smooth(clamp(this.t / (this.walkS + SIT_S * 0.2), 0, 1));
    if (this.t >= this.walkS * 0.85 + SIT_S) this.active = false;
  }

  private standing(x: number, z: number, yaw: number, reach: number): void {
    const { from, at } = this;
    this.k = 1 - smooth(clamp(this.t / STAND_S, 0, 1));
    const out = reach * (hipsOut(this.k) - hipsOut(this.k0));
    const sx = from.x - Math.sin(from.yaw) * out,
      sz = from.z - Math.cos(from.yaw) * out;
    const u = smooth(clamp((this.t - STAND_S * 0.6) / Math.max(STAND_S, Math.hypot(x - sx, z - sz) / STEP_AWAY_SPEED), 0, 1));
    at.x = sx + (x - sx) * u;
    at.z = sz + (z - sz) * u;
    at.yaw = from.yaw + wrap(yaw - from.yaw) * u;
    if (u >= 1) this.active = false;
  }

  /** The player walks away while still getting up: closes in on them harder and harder, without a dash. */
  private walkOff(x: number, z: number, yaw: number, dt: number): void {
    const { at, leaving } = this;
    const c = 1 - Math.exp(-(4 + 30 * leaving * leaving) * dt);
    this.k *= Math.exp(-9 * dt);
    at.x += (x - at.x) * c;
    at.z += (z - at.z) * c;
    at.yaw += wrap(yaw - at.yaw) * (1 - Math.exp(-10 * dt));
    if (leaving > WALK_OFF_MOST || (this.k < 0.02 && Math.hypot(x - at.x, z - at.z) < NEAR_M)) this.active = false;
  }

  /** `p` stands, `sat` sits; leaves in `p` what is between the two. */
  pose(p: Pose, sat: Pose): void {
    const { k, walk } = this;
    if (walk > 0.01) {
      const s = Math.sin(this.phase),
        c = Math.cos(this.phase);
      p.hipL += 0.4 * s * walk;
      p.hipR -= 0.4 * s * walk;
      p.kneeL += (0.12 + 0.6 * Math.max(0, c)) * walk;
      p.kneeR += (0.12 + 0.6 * Math.max(0, -c)) * walk;
      p.shL -= 0.22 * s * walk;
      p.shR += 0.22 * s * walk;
    }
    for (const key of NUM_KEYS) p[key] += (sat[key] - p[key]) * k;
    const lean = Math.sin(Math.PI * k) * LEAN;
    p.torsoPitch += lean;
    p.headPitch -= lean * 0.55;
    p.shL += lean * 0.5;
    p.shR += lean * 0.5;
  }
}
