import type * as THREE from "three";
import type { Doorway } from "../drive/vehicleLook";
import { clamp, smooth } from "../math.ts";
import { HIP_H, HIP_X, SHIN, THIGH } from "../npc/legs";
import type { Pose } from "../npc/rig";
import { NUM_KEYS } from "./poseKeys";
import { rideLegIK } from "./ridePose";
import { newSeated, onTilted, type Seated, seatAt } from "./vehicleSeat";

type Spot = { x: number; y: number; z: number };
export interface Standing extends Spot {
  yaw: number;
}

/** Seconds from the start at which each part begins and ends. */
const IN = { open: [0, 0.24], walk: [0, 0.28], sit: [0.2, 0.72], shut: [0.7, 1] } as const;
const OUT = { open: [0, 0.22], stand: [0.1, 0.62], shut: [0.6, 0.95] } as const;
export const CLIMB_S = IN.shut[1];
/** m/s: a car that drives off shuts its door in a hurry */
const DRIVING_OFF = 1.5;
const HURRY = 2.5;
const HURRY_PER_M = 1.2;
/** metres: somebody farther from the car than this was put into it */
const NOT_BESIDE_M = 5;
const BESIDE_DOOR = 0.5;
/** Whoever comes from round the car starts this close to the door, so nobody has to run. */
const LAST_STEPS_M = 1;
const TURN_IN = 0.55;
const DUCK = 0.8;
const DUCK_DOWN = 0.14;
const STEP_OVER = 0.16;
const ANKLE = 0.085;

const part = (t: number, [from, to]: readonly [number, number]): number => smooth(clamp((t - from) / (to - from), 0, 1));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A place in a vehicle's own metres: `x` to its right, `z` back. */
function toCar(c: Seated, p: { x: number; z: number }, out: Spot): void {
  const dx = p.x - c.x,
    dz = p.z - c.z;
  const cos = Math.cos(c.yaw),
    sin = Math.sin(c.yaw);
  out.x = dx * cos - dz * sin;
  out.z = dx * sin + dz * cos;
}

const HERE: Spot = { x: 0, y: 0, z: 0 };
const OUTSIDE: Spot = { x: 0, y: 0, z: 0 };
const SEAT: Spot = { x: 0, y: 0, z: 0 };
const LEVEL = newSeated();

/** Draws the way through a car's door: the simulation puts people in and out of the seat in one tick. */
export class ClimbIn {
  /** Which door, and how far open it stands (0 to 1). */
  door = -1;
  open = 0;
  /** 0 outside, 1 in the seat. */
  k = 0;
  /** The figure is on its way; the door may still be closing after that. */
  moving = false;
  seat = 0;
  readonly at: Standing = { x: 0, y: 0, z: 0, yaw: 0 };
  private t = 0;
  private leaving = false;
  private side = -1;
  private walked = 0;
  private readonly from = { x: 0, z: 0, yaw: 0 };
  private readonly step1 = { x: 0, z: 0 };
  private readonly sat: Spot = { x: 0, y: 0, z: 0 };
  /** Where the feet stand and which way the figure looks, in the car's metres. */
  private readonly out = { x: 0, z: 0, yaw: 0 };
  private readonly first = { x: 0, z: 0 };

  get active(): boolean {
    return this.door >= 0;
  }

  stop(): void {
    this.door = -1;
    this.open = 0;
    this.moving = false;
  }

  /** False when nobody could have come through a door: too far off, or no room beside it. */
  start(c: Seated, doors: readonly Doorway[] | undefined, seat: number, who: Standing, leaving: boolean, blocked: (x: number, z: number) => boolean): boolean {
    this.stop();
    if (!doors?.length) return false;
    toCar(c, who, HERE);
    if (!(Math.hypot(HERE.x, HERE.z) < NOT_BESIDE_M)) return false;
    const { outside } = doors[0];
    const beside = Math.abs(HERE.x) > outside;
    if (leaving && !beside) return false;
    const right = beside ? HERE.x > 0 : seat % 2 === 1;
    const index = (seat > 1 && doors.length > 2 ? 2 : 0) + (right ? 1 : 0);
    const d = doors[index];
    this.side = d.side;
    this.seat = seat;
    this.leaving = leaving;
    this.step1.x = d.side * (d.outside + BESIDE_DOOR);
    this.step1.z = d.front + (d.back - d.front) * 0.68;
    if (!leaving) {
      onTilted(c, this.step1.x, 0, this.step1.z, OUTSIDE);
      if (blocked(OUTSIDE.x, OUTSIDE.z)) return false;
      const x = d.side * Math.max(d.outside + 0.35, d.side * HERE.x);
      const dx = x - this.step1.x,
        dz = HERE.z - this.step1.z;
      const near = Math.min(1, LAST_STEPS_M / Math.max(0.01, Math.hypot(dx, dz)));
      this.from.x = this.step1.x + dx * near;
      this.from.z = this.step1.z + dz * near;
      this.from.yaw = wrap(who.yaw - c.yaw);
    }
    LEVEL.kind = c.kind;
    LEVEL.seatZ = c.seatZ;
    LEVEL.seatUp = c.seatUp;
    LEVEL.y = c.seatUp ?? 0;
    seatAt(LEVEL, seat, this.sat);
    this.first.x = HERE.x;
    this.first.z = HERE.z;
    this.door = index;
    this.t = 0;
    this.walked = 0;
    this.k = leaving ? 1 : 0;
    this.moving = true;
    this.step(0, c, 0, leaving ? who : null);
    return true;
  }

  /** `who` is where the simulation has somebody who has got out. */
  step(dt: number, c: Seated, speed: number, who: Standing | null): void {
    if (!this.active) return;
    const { out, from, step1 } = this;
    if (this.leaving && who) {
      toCar(c, who, HERE);
      this.walked = Math.hypot(HERE.x - this.first.x, HERE.z - this.first.z);
      this.t += dt * (1 + this.walked * HURRY_PER_M);
      this.open = part(this.t, OUT.open) * (1 - part(this.t, OUT.shut));
      this.k = 1 - part(this.t, OUT.stand);
      out.x = HERE.x;
      out.z = HERE.z;
      out.yaw = wrap(who.yaw - c.yaw) + this.side * TURN_IN * Math.sin(Math.PI * this.k);
      this.moving = this.t < OUT.stand[1];
      if (this.t >= OUT.shut[1]) this.stop();
      return;
    }
    this.t += dt * (Math.abs(speed) > DRIVING_OFF ? HURRY : 1);
    this.open = part(this.t, IN.open) * (1 - part(this.t, IN.shut));
    this.k = part(this.t, IN.sit);
    const u = part(this.t, IN.walk);
    out.x = from.x + (step1.x - from.x) * u;
    out.z = from.z + (step1.z - from.z) * u;
    out.yaw = from.yaw + wrap(this.side * TURN_IN - from.yaw) * u;
    this.moving = this.t < IN.sit[1];
    if (this.t >= IN.shut[1]) this.stop();
  }

  /** Puts `at` where the figure is, on its way between the seat and the ground outside. */
  place(c: Seated, who: Standing | null): Standing {
    const { at, out, k } = this;
    seatAt(c, this.seat, SEAT);
    if (this.leaving && who) {
      OUTSIDE.x = who.x;
      OUTSIDE.y = who.y;
      OUTSIDE.z = who.z;
    } else {
      const raised = c.seatUp ?? 0;
      onTilted(c, out.x, -raised, out.z, OUTSIDE);
    }
    at.x = OUTSIDE.x + (SEAT.x - OUTSIDE.x) * k;
    at.y = OUTSIDE.y + (SEAT.y - OUTSIDE.y) * k;
    at.z = OUTSIDE.z + (SEAT.z - OUTSIDE.z) * k;
    at.yaw = c.yaw + out.yaw * (1 - k);
    return at;
  }

  turn(c: Seated, turned: number, q: THREE.Quaternion, e: THREE.Euler): void {
    q.setFromEuler(e.set((c.pitch ?? 0) * this.k, this.at.yaw - turned, (c.roll ?? 0) * this.k, "YXZ"));
  }

  /** `p` stands and `sat` sits; leaves in `p` what is between the two. One foot goes in first and comes out last. */
  pose(p: Pose, sat: Pose, scale: number): void {
    const { k, out, side } = this;
    for (const key of NUM_KEYS) p[key] += (sat[key] - p[key]) * k;
    if (k > 0.1) {
      p.skis = 0;
      p.poles = p.board = p.boardCarry = false;
    }
    const duck = Math.sin(Math.PI * k);
    p.torsoPitch += duck * DUCK;
    p.headPitch -= duck * DUCK * 0.35;
    p.crouch += duck * DUCK_DOWN;
    if (k <= 0) {
      if (this.leaving) return;
      const stride = Math.sin(part(this.t, IN.walk) * Math.PI * 2) * 0.45;
      p.hipL += stride;
      p.hipR -= stride;
      p.kneeL += Math.max(0, -stride) + 0.1;
      p.kneeR += Math.max(0, stride) + 0.1;
      return;
    }
    const yaw = out.yaw * (1 - k);
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    const fx = out.x + (this.sat.x - out.x) * k,
      fy = this.sat.y * k,
      fz = out.z + (this.sat.z - out.z) * k;
    const pelvis = HIP_H - p.crouch;
    const shin = sat.hipL - sat.kneeL;
    const satY = -THIGH * Math.cos(sat.hipL) - SHIN * Math.cos(shin),
      satZ = -THIGH * Math.sin(sat.hipL) - SHIN * Math.sin(shin);
    for (const s of [-1, 1]) {
      const v = s === -side ? smooth(clamp(k / 0.6, 0, 1)) : smooth(clamp((k - 0.4) / 0.6, 0, 1));
      const dx = out.x - fx,
        dz = out.z - fz;
      const x = (dx * cos - dz * sin) / scale + s * HIP_X,
        y = (ANKLE - fy) / scale - pelvis,
        z = (dx * sin + dz * cos) / scale;
      rideLegIK(p, s, x + (s * HIP_X - x) * v, y + (satY - y) * v + STEP_OVER * Math.sin(Math.PI * v), z + (satZ - z) * v);
    }
  }
}
