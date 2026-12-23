import type { HandPose, Pose, RestPose, SmokePose } from "../rig";
import { armsAt } from "../arms";
import { castOf, type Cast } from "./cast";
import type { Look } from "../rigTypes";
import { clamp } from "../../math.ts";
import { feelGround, newFooting, standOnSlope, type Footing, type GroundAt } from "./footing";

export interface Motion {
  pose: Pose;
  hipX: number;
  hipRoll: number;
  headRoll: number;
  shrug: number;
  armOut: number;
  wristL: number;
  wristR: number;
  raiseL: number;
  raiseR: number;
  footRoll: number;
  /** How far loose things trail to the side and bounce: a scarf's end, a coat's hem, a backpack. */
  sway: number;
  bounce: number;
}
interface Spring {
  x: number;
  v: number;
}
interface State extends Motion {
  time: number;
  weight: Spring;
  nod: Spring;
  roll: Spring;
  trail: Spring;
  jolt: Spring;
  swing: number;
  rest: number;
  footing: Footing;
}

const WRIST_REST = 0.2;
const RELAXED = {
  hipX: 0,
  hipRoll: 0,
  headRoll: 0,
  shrug: 0,
  armOut: 0,
  wristL: WRIST_REST,
  wristR: WRIST_REST,
  raiseL: 0,
  raiseR: 0,
  sway: 0,
  bounce: 0,
  footRoll: 0,
};
/** One per batch: the same look can be drawn by two batches in a frame. */
export type Motions = WeakMap<Look, State>;
const drawn = new WeakMap<Pose, State>();

function spring(s: Spring, target: number, stiffness: number, damping: number, dt: number): void {
  const steps = Math.max(1, Math.ceil(dt / 0.017));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    s.v += (stiffness * stiffness * (target - s.x) - 2 * damping * stiffness * s.v) * h;
    s.x += s.v * h;
  }
}

function stateOf(states: Motions, look: Look, src: Pose, time: number): State {
  let s = states.get(look);
  if (!s) {
    s = {
      ...RELAXED,
      pose: { ...src },
      time,
      weight: { x: 0, v: 0 },
      nod: { x: 0, v: 0 },
      roll: { x: 0, v: 0 },
      trail: { x: 0, v: 0 },
      jolt: { x: 0, v: 0 },
      swing: 0,
      rest: resting(src),
      footing: newFooting(),
    };
    states.set(look, s);
  }
  return s;
}

/** Where somebody stands, on ground whose slope their feet follow. */
export interface Spot {
  groundAt: GroundAt;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Weight, lag and breath layered on top of a pose, which is left as it was. `time` is in real seconds. */
export function moved(states: Motions, src: Pose, look: Look, time: number, spot?: Spot): Motion {
  const s = stateOf(states, look, src, time);
  const p = Object.assign(s.pose, src);
  Object.assign(s, RELAXED);
  const dt = clamp(time - s.time, 0, 0.1);
  s.time = time;
  drawn.set(src, s);
  s.rest += clamp(resting(src) - s.rest, -dt * 7, dt * 4);

  s.raiseL = raised(p.shL);
  s.raiseR = raised(p.shR);

  const seed = look.seed ?? 0.37;
  const upright = Math.abs(p.rootPitch) < 0.6 && Math.abs(p.rootRoll) < 0.9 && p.hipL + p.hipR < 1.8 && !p.board && !p.xc;
  const skiing = upright && p.skis === 1;
  const stride = Math.max(Math.abs(p.hipL - p.hipR), Math.abs(p.kneeL - p.kneeR) * 0.6);
  const walking = upright && !skiing ? clamp(stride * 1.6, 0, 1) : 0;
  const armsBusy = clamp(Math.max(Math.abs(p.shL), Math.abs(p.shR)) * 1.4 - 0.7, 0, 1);
  const standing = upright && !skiing && p.hipL + p.hipR < 0.6 ? (1 - clamp(stride * 5, 0, 1)) * (1 - armsBusy) : 0;

  spring(s.weight, walking > 0 ? clamp((p.kneeL - p.kneeR) * 1.1, -1, 1) : 0, 13, 0.55, dt);
  spring(s.nod, clamp(p.crouch * 3 - 0.1, -0.5, 1) * 0.5, 14, 0.55, dt);
  spring(s.roll, upright ? -(p.rootRoll + p.torsoRoll) - s.weight.x * 0.05 : 0, 11, 0.55, dt);
  const swing = (p.shR - p.shL) * 0.5;
  const lag = dt > 0 ? clamp((swing - s.swing) / Math.max(dt, 0.008), -8, 8) * 0.03 : 0;
  s.swing = swing;
  if (spot) feelGround(s.footing, spot.groundAt, spot.x, spot.y, spot.z, spot.yaw, dt);
  spring(s.trail, s.weight.x * 0.16 - s.roll.x * 0.5, 9, 0.22, dt);
  spring(s.jolt, s.nod.x, 12, 0.25, dt);
  if (!upright) return s;
  s.sway = clamp(s.trail.x, -0.5, 0.5);
  s.bounce = clamp(s.jolt.x - s.nod.x, -0.5, 0.5);

  const weight = s.weight.x;
  s.hipX = weight * 0.026 * (0.4 + 0.6 * walking);
  s.hipRoll = weight * 0.085;
  s.headRoll = clamp(s.roll.x * 0.9, -0.35, 0.35);
  s.shrug = Math.sin(time * 1.6 + seed * 9) * 0.007 + Math.abs(s.nod.v) * 0.004;
  s.wristL = WRIST_REST + lag;
  s.wristR = WRIST_REST - lag;
  const c = castOf(look);
  if (!skiing) bear(s, p, c, standing, walking);
  if (c.stance && s.rest > 0) restArms(p, STANCES[c.stance], s.rest);
  if (walking > 0) walk(s, p, walking, 1 - armsBusy);
  if (standing > 0) stand(s, p, standing, time, seed);
  if (src.skis === 2 || src.boardCarry) {
    p.shR = src.shR;
    p.elbowR = src.elbowR;
    p.armOutR = src.armOutR;
    p.twistR = src.twistR;
  }
  if (skiing) ski(s, p, time, seed);
  else if (spot) {
    standOnSlope(p, s.footing, walking);
    s.footRoll = Math.atan(s.footing.right) - p.rootRoll;
  }
  return s;
}

/** 1 for a pose with both thighs out in front, as on a chair, down to 0 for one that stands, walks or skis. */
export const seated = (p: Pose): number => Math.min(1, Math.max(0, (Math.min(p.hipL, p.hipR) - 1.1) / 0.3));

/** How somebody carries themselves, standing or walking. */
function bear(s: State, p: Pose, c: Cast, standing: number, walking: number): void {
  p.torsoPitch += c.slump * 0.16 - c.leanBack * 0.11;
  p.headPitch -= c.slump * 0.1 - c.leanBack * 0.05;
  s.shrug -= c.slump * 0.022;
  s.armOut += c.wide * 0.15 + Math.max(0, c.belly) * 0.1;
  p.legOutL += c.wide * 0.05;
  p.legOutR += c.wide * 0.05;
  p.skiYawL -= c.wide * 0.32 * standing;
  p.skiYawR += c.wide * 0.32 * standing;
  p.kneeL += c.slump * 0.08;
  p.kneeR += c.slump * 0.08;
  p.hipL += c.slump * 0.04;
  p.hipR += c.slump * 0.04;
  const small = 1 - 0.4 * c.shuffle * walking;
  p.hipL *= small;
  p.hipR *= small;
  p.kneeL *= small;
  p.kneeR *= small;
  s.hipRoll *= 1 + c.wide * 0.5 * walking;
  s.headRoll += Math.sin(c.nose * 40) * 0.05;
}

function walk(s: State, p: Pose, k: number, free: number): void {
  const mid = (p.shL + p.shR) / 2;
  const wide = 1 + 0.2 * k * free;
  p.shL = mid + (p.shL - mid) * wide;
  p.shR = mid + (p.shR - mid) * wide;
  p.elbowL += 0.12 * k * free;
  p.elbowR += 0.12 * k * free;
  p.torsoRoll -= s.weight.x * 0.05 * k;
  p.torsoPitch += 0.05 * k;
  p.torsoYaw *= 1 + 0.35 * k * free;
  p.headPitch += s.nod.x * 0.25 * k;
  p.headYaw *= 1 + 0.2 * k;
  p.crouch -= 0.012 * k * Math.abs(s.weight.x);
  s.armOut += 0.05 * k * free;
}

/** How far the collarbone lifts for an arm: none up to shoulder height, all the way well before the arm is upright. */
const raised = (shoulder: number): number => {
  const k = clamp((shoulder - 1.3) / 0.9, 0, 1);
  return k * k * (3 - 2 * k);
};

/** How free the arms are: not at all once something is held or a pose has moved them on purpose. */
function resting(p: RestPose & HandPose & SmokePose): number {
  if (!p.rest || p.cup || p.phone || p.poles || p.flag || p.shovel || p.held || p.cig) return 0;
  return Math.abs(armsAt(p) - (p.restArms ?? 0)) < 1e-3 ? p.rest : 0;
}

/** Shoulder swing, elbow, spread and twist of each arm; a missing arm hangs. */
type Arm = readonly [number, number, number, number];
const POCKET: Arm = [-0.3, 0.8, 0.42, 0.75];
const HIP: Arm = [-0.35, 1.65, 0.72, 1.15];
const STANCES: readonly (readonly [Arm | null, Arm | null])[] = [
  [null, null],
  [POCKET, POCKET],
  [HIP, HIP],
  [
    [0.3, 0.75, 0.02, 1.05],
    [0.34, 0.72, 0.02, 1.0],
  ],
  [
    [0.36, 1.65, 0.2, 1.2],
    [0.3, 1.65, 0.2, 1.2],
  ],
  [POCKET, null],
];

function restArms(p: Pose, [l, r]: readonly [Arm | null, Arm | null], k: number): void {
  if (l) {
    p.shL += (l[0] - p.shL) * k;
    p.elbowL += (l[1] - p.elbowL) * k;
    p.armOutL += (l[2] - p.armOutL) * k;
    p.twistL += (l[3] - p.twistL) * k;
  }
  if (r) {
    p.shR += (r[0] - p.shR) * k;
    p.elbowR += (r[1] - p.elbowR) * k;
    p.armOutR += (r[2] - p.armOutR) * k;
    p.twistR += (r[3] - p.twistR) * k;
  }
}

function stand(s: State, p: Pose, k: number, time: number, seed: number): void {
  const lean = Math.tanh(Math.sin(time * 0.16 + seed * 20) * 5) * k;
  const turn = Math.sin(time * 0.31 + seed * 11);
  s.hipX += lean * 0.06;
  s.hipRoll += lean * 0.16;
  p.torsoRoll += lean * 0.1;
  if (lean > 0) {
    p.kneeL += 0.3 * lean;
    p.hipL += 0.2 * lean;
  } else {
    p.kneeR -= 0.3 * lean;
    p.hipR -= 0.2 * lean;
  }
  p.torsoYaw += turn * 0.12 * k;
  p.headPitch += Math.sin(time * 0.9 + seed) * 0.06 * k;
  s.headRoll += Math.tanh(turn * 3) * 0.1 * k;
  s.shrug += Math.max(0, Math.sin(time * 2.3)) * 0.008 * k;
}

function ski(s: State, p: Pose, time: number, seed: number): void {
  const lean = p.rootRoll;
  const chatter = Math.sin(time * 7 + seed) * 0.012 + Math.sin(time * 11.3) * 0.008;
  p.crouch += chatter;
  p.kneeL += chatter * 3;
  p.kneeR += chatter * 3;
  p.hipL += chatter * 1.5;
  p.hipR += chatter * 1.5;
  p.torsoRoll -= lean * 0.42;
  p.torsoYaw -= lean * 0.4;
  p.armOutL += 0.22;
  p.armOutR += 0.22;
  p.shL += 0.1;
  p.shR += 0.1;
  s.hipX = -lean * 0.1;
  s.headRoll = -(p.rootRoll + p.torsoRoll) * 0.8;
}

/** The slope somebody was last drawn on, for the shadow under them. */
export const footingOf = (states: Motions, look: Look): Footing | undefined => states.get(look)?.footing;

let still: Motion | null = null;
export const unmoved = (pose: Pose): boolean => drawn.delete(pose);

/** The motion a pose is drawn with now, so that what a hand holds follows the hand; a hidden person has none. */
export function drawnMotion(pose: Pose): Motion {
  const m = drawn.get(pose);
  if (m && performance.now() / 1000 - m.time < 0.2) return m;
  still ??= { ...RELAXED, pose };
  still.pose = pose;
  return still;
}
