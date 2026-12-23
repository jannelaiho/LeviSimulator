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

type Part = readonly [number, number];
/** How somebody gets into one kind of seat. The parts are seconds from the start at which each begins and ends. */
interface Way {
  in: { open: Part; walk: Part; sit: Part; shut: Part };
  out: { open: Part; stand: Part; shut: Part };
  /** How far they turn towards the vehicle before they get in, in radians. */
  turnIn: number;
  duck: number;
  duckDown: number;
  /** metres the body is lifted halfway */
  rise: number;
  /** The foot next to the vehicle goes first, as onto a running board. */
  nearFirst: boolean;
  lead: Part;
  trail: Part;
  /** metres the last foot is lifted over a seat it has to cross */
  swing: number;
}
const DOOR: Way = {
  in: { open: [0, 0.24], walk: [0, 0.28], sit: [0.2, 0.72], shut: [0.7, 1] },
  out: { open: [0, 0.22], stand: [0.1, 0.62], shut: [0.6, 0.95] },
  turnIn: 0.55,
  duck: 0.8,
  duckDown: 0.14,
  rise: 0,
  nearFirst: false,
  lead: [0, 0.6],
  trail: [0.4, 1],
  swing: 0,
};
const UP_STEPS: Way = {
  ...DOOR,
  in: { open: [0, 0.3], walk: [0, 0.14], sit: [0.1, 0.84], shut: [0.8, 1] },
  out: { open: [0, 0.18], stand: [0.08, 0.86], shut: [0.6, 0.95] },
  turnIn: 1.45,
  duck: 0.5,
  lead: [0, 0.65],
  trail: [0.35, 1],
};
/** An open seat: `outside` is half its width, `stand` where one stands beside it and `ahead` how far in front of the seat. */
interface OpenWay extends Way {
  outside: number;
  stand: number;
  ahead: number;
}
const NO_DOOR = { open: [0, 1], shut: [0, 1] } as const;
const OPEN: Way = { ...DOOR, in: { ...NO_DOOR, walk: [0, 0.2], sit: [0.14, 0.74] }, out: { ...NO_DOOR, stand: [0, 0.58] }, turnIn: 0.25, duck: 0, duckDown: 0 };
const ASTRIDE: OpenWay = {
  ...OPEN,
  in: { ...NO_DOOR, walk: [0, 0.18], sit: [0.1, 0.82] },
  out: { ...NO_DOOR, stand: [0, 0.66] },
  rise: 0.17,
  nearFirst: true,
  lead: [0, 0.36],
  trail: [0.2, 1],
  swing: 0.84,
  outside: 0.4,
  stand: 0.8,
  ahead: 0,
};
const ONTO_RUNNERS: OpenWay = { ...OPEN, outside: 0.25, stand: 0.65, ahead: 0 };
const ONTO_SEAT: OpenWay = { ...OPEN, duck: 0.35, outside: 0.25, stand: 0.7, ahead: 0.4 };
const openWay = (c: Seated, seat: number): OpenWay => (c.kind === "snowmobile" ? ASTRIDE : seat > 0 ? ONTO_SEAT : ONTO_RUNNERS);

export const CLIMB_S = DOOR.in.shut[1];
/** m/s: a car that drives off shuts its door in a hurry */
const DRIVING_OFF = 1.5;
const HURRY = 2.5;
const HURRY_PER_M = 1.2;
/** metres: somebody farther from the car than this was put into it */
const NOT_BESIDE_M = 5;
const BESIDE_DOOR = 0.5;
/** Whoever comes from round the car starts this close to the door, so nobody has to run. */
const LAST_STEPS_M = 1;
const STEP_OVER = 0.16;
const ANKLE = 0.085;
/** metres: the leg would turn over with a foot above the hip */
const FOOT_UNDER_HIP = -0.03;
const SETTLE: Part = [0.35, 1];
const SETTLE_AFTER_SWING: Part = [0.75, 1];
const REACH_UP = 1.9;
const PULL = 0.4;

const part = (t: number, [from, to]: Part): number => smooth(clamp((t - from) / (to - from), 0, 1));
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** Up at once and down at the end, to clear something wide. */
const over = (v: number): number => smooth(Math.min(1, 1.7 * Math.sin(Math.PI * v)));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A place in a vehicle's own metres: `x` to its right, `z` back. */
function toCar(c: { x: number; z: number; yaw: number }, p: { x: number; z: number }, out: Spot): void {
  const dx = p.x - c.x,
    dz = p.z - c.z;
  const cos = Math.cos(c.yaw),
    sin = Math.sin(c.yaw);
  out.x = dx * cos - dz * sin;
  out.z = dx * sin + dz * cos;
}

/** Ends a leg just as `sat` has it, which may be with the foot over the hip. */
function settleLeg(p: Pose, sat: Pose, side: number, k: number): void {
  if (side < 0) {
    p.hipL = mix(p.hipL, sat.hipL, k);
    p.kneeL = mix(p.kneeL, sat.kneeL, k);
    p.legOutL = mix(p.legOutL, sat.legOutL, k);
  } else {
    p.hipR = mix(p.hipR, sat.hipR, k);
    p.kneeR = mix(p.kneeR, sat.kneeR, k);
    p.legOutR = mix(p.legOutR, sat.legOutR, k);
  }
}

/** True beside the right side of a vehicle, false beside its left one. */
export function onRight(c: { x: number; z: number; yaw: number }, p: { x: number; z: number }): boolean {
  toCar(c, p, HERE);
  return HERE.x > 0;
}

const HERE: Spot = { x: 0, y: 0, z: 0 };
const OUTSIDE: Spot = { x: 0, y: 0, z: 0 };
const A: Spot = { x: 0, y: 0, z: 0 };
const B: Spot = { x: 0, y: 0, z: 0 };
const LEVEL = newSeated();

/** Draws the way into a seat and out of it: the simulation puts people in and out in one tick. */
export class ClimbIn {
  /** Which door, or -1 without one, and how far open it stands (0 to 1). */
  door = -1;
  open = 0;
  /** 0 outside, 1 in the seat. */
  k = 0;
  /** The figure is on its way; the door may still be closing after that. */
  moving = false;
  active = false;
  seat = 0;
  readonly at: Standing = { x: 0, y: 0, z: 0, yaw: 0 };
  private way: Way = DOOR;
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
  /** Steps between the ground and the seat, as metres from the middle line and up. */
  private steps: readonly (readonly [number, number])[] = [];
  /** Which of the stretches between those the figure is on, and how far along it. */
  private stretch = 0;
  private along = 0;

  stop(): void {
    this.door = -1;
    this.open = 0;
    this.moving = this.active = false;
  }

  /** Still on the way into another seat than this one. */
  intoOther(seat: number): boolean {
    return this.moving && !this.leaving && this.seat !== seat;
  }

  /** False when nobody could have come this way: too far off, or no room beside the seat. No doors at all is a way in from any side. */
  start(c: Seated, doors: readonly Doorway[] | undefined, seat: number, who: Standing, leaving: boolean, blocked: (x: number, z: number) => boolean): boolean {
    this.stop();
    if (!doors) return false;
    toCar(c, who, HERE);
    if (!(Math.hypot(HERE.x, HERE.z) < NOT_BESIDE_M)) return false;
    const open = doors.length ? null : openWay(c, seat);
    const outside = open?.outside ?? doors[0].outside;
    const beside = Math.abs(HERE.x) > outside;
    if (leaving && !beside) return false;
    const right = open ? HERE.x > 0 : beside ? HERE.x > 0 : seat % 2 === 1;
    this.side = right ? 1 : -1;
    this.seat = seat;
    this.leaving = leaving;
    LEVEL.kind = c.kind;
    LEVEL.seatZ = c.seatZ;
    LEVEL.seatUp = c.seatUp;
    LEVEL.y = c.seatUp ?? 0;
    seatAt(LEVEL, seat, this.sat);
    if (open) {
      this.way = open;
      this.steps = [];
      this.step1.x = this.side * open.stand;
      this.step1.z = this.sat.z - open.ahead;
    } else {
      this.door = (seat > 1 && doors.length > 2 ? 2 : 0) + (right ? 1 : 0);
      const d = doors[this.door];
      this.steps = d.steps ?? [];
      this.way = d.steps ? UP_STEPS : DOOR;
      this.step1.x = d.side * (d.stand ?? d.outside + BESIDE_DOOR);
      this.step1.z = d.front + (d.back - d.front) * 0.68;
    }
    if (!leaving) {
      onTilted(c, this.step1.x, 0, this.step1.z, OUTSIDE);
      if (blocked(OUTSIDE.x, OUTSIDE.z)) {
        this.stop();
        return false;
      }
      const x = this.side * Math.max(doors[0]?.stand ?? outside + 0.35, this.side * HERE.x);
      const dx = x - this.step1.x,
        dz = HERE.z - this.step1.z;
      const near = Math.min(1, LAST_STEPS_M / Math.max(0.01, Math.hypot(dx, dz)));
      this.from.x = this.step1.x + dx * near;
      this.from.z = this.step1.z + dz * near;
      this.from.yaw = this.turned(who.yaw - c.yaw, this.side * this.way.turnIn);
    }
    this.first.x = HERE.x;
    this.first.z = HERE.z;
    this.t = 0;
    this.walked = 0;
    this.moving = this.active = true;
    this.step(0, c, 0, leaving ? who : null);
    return true;
  }

  /** `who` is where the simulation has somebody who has got out. */
  step(dt: number, c: Seated, speed: number, who: Standing | null): void {
    if (!this.active) return;
    const { out, from, step1, way, side } = this;
    const hasDoor = this.door >= 0;
    if (this.leaving && who) {
      const w = way.out;
      toCar(c, who, HERE);
      this.walked = Math.hypot(HERE.x - this.first.x, HERE.z - this.first.z);
      this.t += dt * (1 + this.walked * HURRY_PER_M);
      this.open = hasDoor ? part(this.t, w.open) * (1 - part(this.t, w.shut)) : 0;
      this.setK(1 - part(this.t, w.stand));
      out.x = HERE.x;
      out.z = HERE.z;
      const turn = side * way.turnIn;
      out.yaw = this.steps.length ? this.turned(who.yaw - c.yaw, turn) : wrap(who.yaw - c.yaw) + turn * Math.sin(Math.PI * this.k);
      this.moving = this.t < w.stand[1];
      if (this.t >= (hasDoor ? w.shut[1] : w.stand[1])) this.stop();
      return;
    }
    const w = way.in;
    this.t += dt * (Math.abs(speed) > DRIVING_OFF ? HURRY : 1);
    this.open = hasDoor ? part(this.t, w.open) * (1 - part(this.t, w.shut)) : 0;
    this.setK(part(this.t, w.sit));
    const u = part(this.t, w.walk);
    out.x = mix(from.x, step1.x, u);
    out.z = mix(from.z, step1.z, u);
    out.yaw = mix(from.yaw, side * way.turnIn, u);
    this.moving = this.t < w.sit[1];
    if (this.t >= (hasDoor ? w.shut[1] : w.sit[1])) this.stop();
  }

  /** The angle `yaw` counted the short way round from `to`. */
  private turned(yaw: number, to: number): number {
    return to + wrap(yaw - to);
  }

  private setK(k: number): void {
    this.k = k;
    const n = this.steps.length;
    this.stretch = Math.min(n, Math.floor(k * (n + 1)));
    this.along = k * (n + 1) - this.stretch;
  }

  /** How far they are from standing to sitting: on steps they stand. */
  private get seated(): number {
    return this.stretch === this.steps.length ? this.along : 0;
  }

  /** Which way the figure looks at step `i`, against the vehicle: 0 is the ground. */
  private yawAt(i: number): number {
    return i === 0 ? this.out.yaw : i > this.steps.length ? 0 : this.side * this.way.turnIn;
  }

  private get yaw(): number {
    return mix(this.yawAt(this.stretch), this.yawAt(this.stretch + 1), this.along);
  }

  private stepAt(i: number, p: Spot): Spot {
    const { out, sat, steps } = this;
    if (i === 0) {
      p.x = out.x;
      p.y = 0;
      p.z = out.z;
    } else if (i > steps.length) {
      p.x = sat.x;
      p.y = sat.y;
      p.z = sat.z;
    } else {
      p.x = this.side * steps[i - 1][0];
      p.y = steps[i - 1][1];
      p.z = this.step1.z;
    }
    return p;
  }

  private inWorld(i: number, c: Seated, who: Standing | null, p: Spot): void {
    if (i > this.steps.length) seatAt(c, this.seat, p);
    else if (i === 0 && this.leaving && who) {
      p.x = who.x;
      p.y = who.y;
      p.z = who.z;
    } else {
      this.stepAt(i, p);
      onTilted(c, p.x, p.y - (c.seatUp ?? 0), p.z, p);
    }
  }

  private get lifted(): number {
    return this.way.rise * Math.sin(Math.PI * this.k);
  }

  /** Puts `at` where the figure is, on its way between the seat and the ground outside. */
  place(c: Seated, who: Standing | null): Standing {
    const { at, along } = this;
    this.inWorld(this.stretch, c, who, A);
    this.inWorld(this.stretch + 1, c, who, B);
    at.x = mix(A.x, B.x, along);
    at.y = mix(A.y, B.y, along) + this.lifted;
    at.z = mix(A.z, B.z, along);
    at.yaw = c.yaw + this.yaw;
    return at;
  }

  turn(c: Seated, turned: number, q: THREE.Quaternion, e: THREE.Euler): void {
    q.setFromEuler(e.set((c.pitch ?? 0) * this.k, this.at.yaw - turned, (c.roll ?? 0) * this.k, "YXZ"));
  }

  /** `p` stands and `sat` sits; leaves in `p` what is between the two. */
  pose(p: Pose, sat: Pose, scale: number): void {
    const { k, way, seated, along } = this;
    for (const key of NUM_KEYS) p[key] += (sat[key] - p[key]) * seated;
    if (k > 0.1) {
      p.skis = 0;
      p.poles = p.board = p.boardCarry = false;
    }
    const duck = Math.sin(Math.PI * seated);
    p.torsoPitch += duck * way.duck;
    p.headPitch -= duck * way.duck * 0.35;
    p.crouch += duck * way.duckDown;
    if (k <= 0) {
      if (this.leaving) return;
      const stride = Math.sin(part(this.t, way.in.walk) * Math.PI * 2) * 0.45;
      p.hipL += stride;
      p.hipR -= stride;
      p.kneeL += Math.max(0, -stride) + 0.1;
      p.kneeR += Math.max(0, stride) + 0.1;
      return;
    }
    if (this.steps.length) this.pullUp(p);
    const { yaw } = this;
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    this.stepAt(this.stretch, A);
    this.stepAt(this.stretch + 1, B);
    const fx = mix(A.x, B.x, along),
      fy = mix(A.y, B.y, along) + this.lifted,
      fz = mix(A.z, B.z, along);
    const pelvis = HIP_H - p.crouch;
    const last = this.stretch === this.steps.length;
    for (const s of [-1, 1]) {
      const leads = (s === this.side) === way.nearFirst;
      const v = part(along, leads ? way.lead : way.trail);
      const ax = ((A.x - fx) * cos - (A.z - fz) * sin) / scale + s * HIP_X,
        ay = (A.y + ANKLE - fy) / scale - pelvis,
        az = ((A.x - fx) * sin + (A.z - fz) * cos) / scale;
      let bx: number, by: number, bz: number;
      if (last) {
        const hip = s < 0 ? sat.hipL : sat.hipR,
          shin = hip - (s < 0 ? sat.kneeL : sat.kneeR),
          spread = s * (s < 0 ? sat.legOutL : sat.legOutR);
        const down = THIGH * Math.cos(hip) + SHIN * Math.cos(shin);
        bx = s * HIP_X + down * Math.sin(spread);
        by = -down * Math.cos(spread);
        bz = -THIGH * Math.sin(hip) - SHIN * Math.sin(shin);
      } else {
        bx = ((B.x - fx) * cos - (B.z - fz) * sin) / scale + s * HIP_X;
        by = (B.y + ANKLE - fy) / scale - pelvis;
        bz = ((B.x - fx) * sin + (B.z - fz) * cos) / scale;
      }
      const up = way.swing && !leads ? way.swing * over(v) : STEP_OVER * Math.sin(Math.PI * v);
      rideLegIK(p, s, mix(ax, bx, v), Math.min(FOOT_UNDER_HIP, mix(ay, by, v) + up), mix(az, bz, v));
      if (last) settleLeg(p, sat, s, part(v, way.swing ? SETTLE_AFTER_SWING : SETTLE));
    }
  }

  /** Hand over hand on the way up. */
  private pullUp(p: Pose): void {
    const w = smooth(clamp(4 * Math.min(this.k, 1 - this.k), 0, 1));
    const turn = Math.sin(this.k * Math.PI * 4) * PULL;
    p.shL = mix(p.shL, REACH_UP + turn, w);
    p.shR = mix(p.shR, REACH_UP - turn, w);
    p.elbowL = mix(p.elbowL, 0.6 - turn, w);
    p.elbowR = mix(p.elbowR, 0.6 + turn, w);
    p.fistL = mix(p.fistL, 0.9, w);
    p.fistR = mix(p.fistR, 0.9, w);
  }
}
