import type { Sway } from "../npc/anim";
import { type HandPose, type Pose, SHIN, THIGH } from "../npc/rig";
import {
  armsHand,
  BEND_GRIP_S,
  bitesOf,
  CLINK_AT,
  CLINK_BACK_S,
  CLINK_BEAT_S,
  drinkTilt,
  heldAt,
  REACH_GRIP_S,
  stands,
  TWIST_MAX,
  type Act,
  type ArmAt,
  type DrinkTilt,
} from "./timing";
import { VESSEL } from "./proto";
import { clamp, smooth01 } from "../math.ts";

interface Arm {
  sh: number;
  el: number;
  out: number;
  tw: number;
}
const REACH: Arm = { sh: 1.15, el: 0.45, out: 0.1, tw: 0.15 };
const CHEST: Arm = { sh: 0.55, el: 1.6, out: 0.18, tw: 0.3 };
const POCKET: Arm = { sh: -0.15, el: 0.75, out: 0.3, tw: -0.25 };
const BITE: Arm = { sh: 1.22, el: 2.02, out: 0.08, tw: 0.5 };
const CUP_UP: Arm = { sh: 1.14, el: 2.03, out: 0.13, tw: 0.4 };
/** Where the hand is when the rim of what it holds is at the lips: the taller the thing, the lower the hand. */
const SIP: Partial<Record<number, Arm>> = {
  [VESSEL.can]: { sh: 1.24, el: 1.97, out: 0, tw: 0.49 },
  [VESSEL.thermos]: { sh: 0.89, el: 1.77, out: -0.19, tw: 0.66 },
  [VESSEL.shot]: { sh: 1.5, el: 1.9, out: 0.06, tw: 0.56 },
  [VESSEL.bottle]: { sh: 1.38, el: 1.54, out: 0.05, tw: 0.51 },
  [VESSEL.sparkling]: { sh: 1.21, el: 2.07, out: -0.25, tw: 0.65 },
};
const RAISED: ArmAt = { sh: 0.95, el: 1.3, out: 0.12, tw: 0.3, lean: 0 };
const TOUCH: ArmAt = { sh: 1.2, el: 0.7, out: 0.1, tw: 0.35, lean: 0.1 };
const CLINK_TILT = -0.22;
const STILL_IN_S = 0.3;
const SWAY_BACK_S = 0.7;
const READY: Arm = { sh: 0.6, el: 1.75, out: 0.15, tw: 0.35 };
const DOWN: Arm = { sh: 1.12, el: 0.12, out: 0.02, tw: 0 };
/** Keeps what the hand holds level with the ground. */
const DOWN_ARMED: Arm = { sh: 1, el: 0.5, out: 0.02, tw: 0 };
/** At what stands on the ground beside a wall: the shaft of a shovel, the back of a chair. */
const ACROSS: Arm = { sh: 1.12, el: 0.06, out: 0.04, tw: 0 };
const ACROSS_LEAN = 0.46;
const BEND_CROUCH = 0.44;
const BEND_LEAN = 1.08;
const STRIDE = 0.2;
const _rest: Arm = { sh: 0, el: 0, out: 0, tw: 0 };
const _a: Arm = { sh: 0, el: 0, out: 0, tw: 0 };
const _tilt: DrinkTilt = { tilt: 0, head: 0 };

function mix(out: Arm, a: Arm, b: Arm, k: number): Arm {
  out.sh = a.sh + (b.sh - a.sh) * k;
  out.el = a.el + (b.el - a.el) * k;
  out.out = a.out + (b.out - a.out) * k;
  out.tw = a.tw + (b.tw - a.tw) * k;
  return out;
}
/** Hip and knee that put the foot `ahead` metres in front of hips lowered by `crouch`. */
function leg(crouch: number, ahead: number): { hip: number; knee: number } {
  const down = THIGH + SHIN - crouch;
  const half = Math.acos(clamp(Math.hypot(down, ahead) / (THIGH + SHIN), -1, 1));
  return { hip: half + Math.atan2(ahead, down), knee: half * 2 };
}
const FRONT = leg(BEND_CROUCH, STRIDE);
const BACK = leg(BEND_CROUCH, -STRIDE);

/** 0 at rest, 1 with the hand at the thing. */
function fetchAt(a: Act, grip: number): number {
  const back = grip + 0.08;
  return a.t < back ? smooth01(a.t / (grip - 0.04)) : 1 - smooth01((a.t - back) / (a.dur - back));
}

function reachOut(p: Pose, a: Act): Arm {
  const k = fetchAt(a, REACH_GRIP_S);
  p.torsoPitch += ACROSS_LEAN * k;
  return mix(_a, _rest, ACROSS, k);
}

function bend(p: Pose, k: number, left: boolean): void {
  const front = left ? BACK : FRONT;
  const back = left ? FRONT : BACK;
  p.crouch += (BEND_CROUCH - p.crouch) * k;
  p.hipL += (front.hip - p.hipL) * k;
  p.kneeL += (front.knee - p.kneeL) * k;
  p.hipR += (back.hip - p.hipR) * k;
  p.kneeR += (back.knee - p.kneeR) * k;
  p.torsoPitch += (BEND_LEAN - p.torsoPitch) * k;
}

/** Keeps the share `k` of what breath and drink do to somebody on their feet. */
function standStill(p: Pose, k: number): void {
  p.rootRoll *= k;
  p.torsoRoll *= k;
  p.torsoPitch *= k;
  p.torsoYaw *= k;
}

/** Somebody seated keeps the lean of the seat: only the share `k` of what drink added goes. */
function sitStill(p: Pose, sway: Readonly<Sway>, k: number): void {
  p.rootRoll -= sway.root * k;
  p.torsoRoll -= sway.roll * k;
  p.torsoPitch -= sway.pitch * k;
}

const wrap = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

// Callers keep one HandFrame and fill it per frame, so it must not be allocated per call.
export interface HandFrame {
  yaw: number;
  turn: boolean;
  /** What drink has done to the pose of somebody who cannot turn the feet. */
  sway?: Readonly<Sway> | null;
}

const raised = (a: Act): number => smooth01(a.t / 0.35) * smooth01((a.dur - a.t) / 0.4);

function envelope(a: Act): number {
  if (a.kind === "offer") return smooth01(a.t / 0.3);
  if (a.kind === "raise") return raised(a);
  if (a.kind === "clink" && a.out) return smooth01((a.dur - a.t) / 0.25);
  return smooth01(a.t / 0.25) * smooth01((a.dur - a.t) / 0.25);
}

export function handPose(p: Pose, a: Act, f: HandFrame): number {
  const L = a.side < 0;
  const hp = p as HandPose;
  _rest.sh = L ? p.shL : p.shR;
  _rest.el = L ? p.elbowL : p.elbowR;
  _rest.out = L ? p.armOutL : p.armOutR;
  _rest.tw = L ? p.twistL : p.twistR;
  const u = a.t / a.dur;
  let tilt = 0;
  let head = 0;
  let arm: Arm = _rest;
  switch (a.kind) {
    case "offer": {
      arm = mix(_a, _rest, REACH, smooth01(a.t / 0.35));
      arm.sh += 0.03 * Math.sin(a.t * 2.1);
      head = 0.1;
      break;
    }
    case "raise": {
      const k = raised(a);
      arm = mix(_a, _rest, a.hold ?? RAISED, k);
      arm.sh += 0.025 * Math.sin(a.t * 2.3) * k;
      head = -0.06 * k;
      break;
    }
    case "clink": {
      const hold = a.hold ?? RAISED;
      const to = a.to ?? TOUCH;
      const back = a.t - CLINK_AT;
      const met = back < 0 ? smooth01(a.t / CLINK_AT) : 1 - smooth01(back / CLINK_BACK_S);
      if (back < 0) arm = mix(_a, a.out ? hold : _rest, to, met);
      else if (back < CLINK_BACK_S) arm = mix(_a, hold, to, met);
      else arm = mix(_a, hold, _rest, smooth01((back - CLINK_BACK_S - CLINK_BEAT_S) / (a.dur - CLINK_AT - CLINK_BACK_S - CLINK_BEAT_S)));
      hp.steady = smooth01(a.t / STILL_IN_S) * smooth01((a.dur - a.t) / SWAY_BACK_S);
      if (f.turn) standStill(p, 1 - hp.steady);
      else if (f.sway) sitStill(p, f.sway, hp.steady);
      p.torsoPitch += to.lean * met;
      p.torsoRoll += (to.roll ?? 0) * met;
      tilt = CLINK_TILT * met * met;
      head = -0.08 * smooth01(back / 0.2) * smooth01((a.dur - a.t) / 0.5);
      if (back > 0 && back < 0.9) p.expr = 2;
      break;
    }
    case "give": {
      if (stands(a.kind, a.vessel)) {
        arm = reachOut(p, a);
        break;
      }
      // reach out (unless the hand is already out from an offer), hold a beat, let go with a little push, back
      const r = u < 0.6 ? (a.out ? 1 : smooth01(u / 0.35)) : 1 - smooth01((u - 0.6) / 0.4);
      arm = mix(_a, _rest, REACH, r);
      arm.sh += 0.1 * smooth01((u - 0.45) / 0.12) * (1 - smooth01((u - 0.6) / 0.15));
      head = 0.12 * r;
      break;
    }
    case "take": {
      if (stands(a.kind, a.vessel)) {
        arm = reachOut(p, a);
        break;
      }
      if (u < 0.55) arm = mix(_a, _rest, REACH, smooth01(u / 0.35));
      else if (u < 0.78) arm = mix(_a, REACH, CHEST, smooth01((u - 0.55) / 0.23));
      else if (a.pocket && u < 0.9) arm = mix(_a, CHEST, POCKET, smooth01((u - 0.78) / 0.12));
      else if (a.pocket) arm = mix(_a, POCKET, _rest, smooth01((u - 0.9) / 0.1));
      else arm = mix(_a, CHEST, _rest, smooth01((u - 0.78) / 0.22));
      head = 0.15 * (1 - smooth01((u - 0.6) / 0.3));
      break;
    }
    case "pickup":
    case "putdown": {
      const k = fetchAt(a, BEND_GRIP_S);
      bend(p, k, L);
      arm = mix(_a, _rest, armsHand(a) ? DOWN_ARMED : DOWN, k);
      if (L) p.armOutR += 0.1 * k;
      else p.armOutL += 0.1 * k;
      head = 0.1 * k;
      break;
    }
    case "light": {
      if (u < 0.35) arm = mix(_a, POCKET, READY, smooth01(u / 0.35));
      else if (u < 0.78) {
        const k = smooth01((u - 0.35) / 0.43);
        arm = mix(_a, READY, REACH, k);
        arm.tw += 0.1 * Math.sin(a.t * 18);
      } else arm = mix(_a, REACH, _rest, smooth01((u - 0.78) / 0.22));
      tilt = -0.65 * smooth01((u - 0.25) / 0.35) * (1 - smooth01((u - 0.72) / 0.16));
      head = 0.08 * (1 - smooth01((u - 0.5) / 0.35));
      break;
    }
    case "eat": {
      const n = bitesOf(a.style);
      const b0 = 0.14,
        b1 = 0.86;
      if (u < b0) arm = mix(_a, _rest, READY, smooth01(u / b0));
      else if (u < b1) {
        const c = ((u - b0) / (b1 - b0)) * n;
        const up = Math.sin(Math.PI * clamp((c - Math.floor(c)) * 1.25, 0, 1));
        arm = mix(_a, READY, BITE, up * up * (3 - 2 * up));
        head = 0.14 * up + 0.04 * Math.sin(a.t * 14) * (1 - up);
        if (up > 0.85) p.expr = 1;
      } else arm = mix(_a, READY, _rest, smooth01((u - b1) / (1 - b1)));
      break;
    }
    case "drink": {
      const { tilt: tmax, head: hmax } = drinkTilt(a.style, _tilt);
      const up = u < 0.3 ? smooth01(u / 0.3) : u < 0.72 ? 1 : 1 - smooth01((u - 0.72) / 0.28);
      const tip = smooth01((u - 0.22) / 0.18) * (1 - smooth01((u - 0.62) / 0.16));
      arm = mix(_a, _rest, SIP[a.style] ?? CUP_UP, up);
      tilt = tmax * tip + 0.25 * up;
      head = -hmax * tip;
      arm.sh += 0.12 * tip;
      break;
    }
  }
  if (L) {
    p.shL = arm.sh;
    p.elbowL = arm.el;
    p.armOutL = arm.out;
    p.twistL = arm.tw;
  } else {
    p.shR = arm.sh;
    p.elbowR = arm.el;
    p.armOutR = arm.out;
    p.twistR = arm.tw;
    p.cup = false;
  }
  p.headPitch += head;
  hp.held = heldAt(a.kind, a.t, a.dur, a.pocket) ? a.vessel : 0;
  hp.heldL = L;
  hp.heldTilt = tilt;
  if (Number.isFinite(a.face)) {
    const w = envelope(a);
    const rel = wrap(a.face - f.yaw);
    if (f.turn) p.rootYaw = rel * w;
    else {
      const tw = clamp(rel, -TWIST_MAX, TWIST_MAX);
      p.torsoYaw += tw * w;
      p.headYaw += clamp(rel - tw, -0.5, 0.5) * w;
    }
  }
  return a.kind === "drink" && a.style === VESSEL.shot ? 26 : 18;
}

export function clearHeld(p: Pose): void {
  const hp = p as HandPose;
  hp.held = 0;
  hp.heldL = false;
  hp.heldTilt = 0;
  hp.steady = 0;
}
