/** Procedural animation: fills a Pose for common activities. Shared by NPCs and the player avatar. */
import { HIP_H as HIP_H_, resetPose, type Pose } from "./rig";

/** Thigh / shin lengths of the rig (src/npc/rig.ts THIGH, SHIN) and hip height above the ankle. */
const TH = 0.42, SH = 0.42, LEG = TH + SH;

/** Steps per second at a ground speed (m/s): ~1.9 Hz at a 1.4 m/s walk, ~2.5 jogging, ~3.3 sprinting. */
export function stepHz(speed: number): number {
  const s = Math.max(0, Math.min(8, speed));
  return Math.max(1.2, Math.min(3.4, 1.3 + 0.5 * s - 0.03 * s * s));
}
/** Stride length (two steps, one full cycle) in metres at a speed; deep snow (soft 0..1) shortens it. */
export function strideLen(speed: number, soft = 0): number {
  const s = Math.max(0.3, speed);
  return ((2 * s) / stepHz(s)) * (1 - 0.25 * Math.max(0, Math.min(1, soft)));
}
/**
 * Walk-cycle phase advance (radians) for moving `dist` metres at `speed` m/s. Driving the phase by
 * distance makes the stance foot stay planted (walkPose sweeps it back exactly one stride per cycle).
 */
export function stridePhase(dist: number, speed: number, soft = 0): number {
  const d = Number.isFinite(dist) ? dist : 0;
  return (d * 2 * Math.PI) / strideLen(speed, soft);
}

export interface GaitOpts {
  /** forward acceleration m/s^2 (leans into speeding up, back when braking) */
  accel?: number;
  /** yaw rate rad/s (+ = turning left): leans into the curve */
  turn?: number;
  /** 0..1 snow softness (src/fx/snowDepth.ts): deep snow = high knees, short steps */
  soft?: number;
}

/** Two-link leg IK: hip flexion / knee bend that put the ankle at (x fwd, y down<0) from the hip. */
function legIK(x: number, y: number, out: { hip: number; knee: number }): void {
  let d = Math.hypot(x, y);
  const max = LEG * 0.999;
  if (d > max) {
    x *= max / d;
    y *= max / d;
    d = max;
  }
  d = Math.max(0.2, d);
  const cK = (TH * TH + SH * SH - d * d) / (2 * TH * SH);
  const cH = (TH * TH + d * d - SH * SH) / (2 * TH * d);
  out.knee = Math.PI - Math.acos(Math.max(-1, Math.min(1, cK)));
  out.hip = Math.atan2(x, -y) + Math.acos(Math.max(-1, Math.min(1, cH)));
}
const IK = { hip: 0, knee: 0 };
/**
 * Ankle rise from the heel-to-toe roll of a planted foot x metres ahead (+) / behind (-) the hip. run 0..1:
 * (runanim) runners land flatter (midfoot) and push off higher on the toes.
 */
function roll(x: number, run = 0): number {
  // (running: the heel stays down through mid-stance, then peels off fast into the push)
  return x < 0 ? Math.min(0.11, Math.max(0, -x - 0.2 * run) * (0.3 + 0.5 * run)) : x * 0.25 * (1 - 0.7 * run);
}
/** (runanim) world foot pitch (+ toes up) of a planted foot with ankle rise r at x: toes-up heel contact ahead, toe-off behind */
function stanceFoot(x: number, r: number): number {
  return x < 0 ? -Math.asin(Math.min(0.85, r / 0.17)) : Math.min(0.26, r * 2.2);
}
const smooth = (v: number) => v * v * (3 - 2 * v);
/** last walkPose's planted feet (tests) */
export const GAIT = { stance: [false, false] };
// (runanim) scratch for the per-leg solve (no allocation per call: runs for every walking NPC each frame)
interface LegS { x: number; y: number; st: boolean; v: number; hip: number; knee: number; foot: number }
const LEGS: LegS[] = [0, 1].map(() => ({ x: 0, y: 0, st: false, v: 0, hip: 0, knee: 0, foot: 0 }));
const IKA = { hip: 0, knee: 0 }, IKB = { hip: 0, knee: 0 };
/** current walkPose body lean (cos, sin) and hip drift, for solveLeg */
const LN = { c: 1, s: 0, hx: 0 };
/**
 * (runanim) Leg IK for an ankle at x ahead of the hip (feet's reference frame) and y above its flat-foot height,
 * with the hip h above that: the hip-relative world vector is rotated into the body frame leaned by LN.
 */
function solveLeg(x: number, y: number, h: number, out: { hip: number; knee: number }): void {
  const Y = y - h;
  x -= LN.hx;
  legIK(x * LN.c - Y * LN.s, x * LN.s + Y * LN.c, out);
}

/**
 * Walk / jog / sprint cycle. phase in radians (one full stride = 2*PI; advance it with stridePhase so the
 * feet don't slide), speed in m/s. Planted stance feet are solved with IK (they sweep back at exactly the body
 * speed); the swing leg follows a lifted ankle arc when walking and, when running (runanim rework), real running
 * kinematics: heel recovery tucked up under the hip, knee drive, the shin unfolding and the thigh pawing back
 * before a midfoot landing just ahead of the hip, the foot plantar-flexing at toe-off. A run leans the whole
 * body from the ankles (rootPitch, compensated in the leg IK so feet stay planted), the pelvis and shoulders
 * counter-rotate while the head stays facing forward and level, the body dips at mid-stance and floats through a
 * ballistic flight phase, and the arms swing front to back from the shoulder with ~90° elbows. Speed drives it
 * all and every term is continuous in speed (no pops walk -> run -> sprint -> stop). Callers add drunk sway.
 */
export function walkPose(p: Pose, phase: number, speed: number, o?: GaitOpts): Pose {
  resetPose(p);
  if (!Number.isFinite(phase)) phase = 0;
  const sp = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const soft = Math.max(0, Math.min(1, o?.soft ?? 0));
  // 0 = walk, 1 = full run (jog from ~2.4 m/s), sprint adds on top
  // (runanim) walk up to ~2.45 m/s, a clear light jog from ~2.9 (people switch to running at 2-2.5 m/s): a short
  // smooth transition so the common 3 m/s pace reads as one gait, not a half-walk half-jog
  const rw = Math.max(0, Math.min(1, (sp - 2.45) / 0.45));
  const run = rw * rw * (3 - 2 * rw);
  const jr = Math.max(0, Math.min(1, (sp - 3) / 1.5)); // light jog (3 m/s) .. full run (4.5)
  const sprint = Math.max(0, Math.min(1, (sp - 4.5) / 2.5));
  const amt = Math.min(1, sp / 0.9); // tiny shuffles near standstill
  const stride = strideLen(sp, soft);
  // stance share of the cycle: walking ~0.62 (double support), running less (flight phase); capped so the planted
  // foot never has to reach further than the leg allows (longer strides = more flight)
  const maxStance = 0.8 - 0.1 * run; // metres the planted foot sweeps at most
  const duty = Math.min(0.62 - 0.24 * run - 0.05 * sprint, maxStance / Math.max(0.1, stride));
  const reach = (stride * duty) / 2; // half the planted sweep
  // the sweep sits forward of the hip when walking (heel strike ahead), behind it when running: the foot lands
  // just ahead of the hip (under the centre of mass) and pushes off well behind
  const xOff = reach * (0.1 - 0.4 * run);
  const lift = (0.06 + 0.1 * run + 0.05 * sprint + 0.1 * soft) * amt;
  const u0 = phase / (2 * Math.PI);
  // whole-body lean from the ankles (+ forward): with running speed and acceleration (back when braking)
  const acc = Math.max(-6, Math.min(6, o?.accel ?? 0));
  const lean = ((0.035 + 0.02 * jr) * run + 0.045 * sprint) * amt + Math.max(-0.12, Math.min(0.12, 0.012 * acc * Math.min(1, sp)));
  const cL = Math.cos(lean), sL = Math.sin(lean);
  // ---- feet: planted sweep or swing, per leg
  let stanceCompress = 0;
  let pelvisW = LEG * 0.985; // walk: standing ankle depth below the hip (slightly bent knees)
  let needSt = LEG * 0.999; // the planted foot must reach
  for (let leg = 0; leg < 2; leg++) {
    const r = LEGS[leg];
    let u = u0 + (leg ? 0.5 : 0);
    u -= Math.floor(u);
    if (u < duty) {
      // stance: planted, sweeping back under the hip at exactly the body speed, heel-to-toe roll
      r.v = u / duty;
      r.x = reach * (1 - 2 * r.v) + xOff;
      r.y = roll(r.x, run);
      r.st = true;
      stanceCompress = Math.max(stanceCompress, Math.sin(Math.PI * r.v));
      needSt = Math.min(needSt, Math.sqrt(Math.max(0, (LEG * 0.995) ** 2 - r.x * r.x)) + r.y);
    } else {
      // walking swing: the foot comes through on an arc (continuous with the roll at toe-off and heel strike)
      r.v = (u - duty) / (1 - duty);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * r.v);
      r.x = -reach + 2 * reach * e + xOff;
      r.y = lift * Math.sin(Math.PI * r.v) + roll(-reach + xOff, run) * (1 - e) + roll(reach + xOff, run) * e;
      r.st = false;
    }
    // walk: the pelvis comes down far enough for this foot to reach (swing feet too, so the height is
    // continuous when a foot leaves / meets the ground; a lifted swing foot never binds)
    pelvisW = Math.min(pelvisW, Math.sqrt(Math.max(0, (LEG * 0.995) ** 2 - r.x * r.x)) + r.y);
    GAIT.stance[leg] = r.st;
  }
  // walk: the body vaults over the planted leg (highest at mid-stance, ~3 cm)
  pelvisW -= 0.03 * amt * (0.5 - 0.5 * Math.cos(4 * Math.PI * (u0 - duty / 2)));
  let pelvisH = pelvisW;
  let hTO = pelvisW, hTD = pelvisW; // (run) pelvis height at toe-off / touchdown
  if (run > 0) {
    // run: dips at mid-stance (knees soak it up), then a ballistic flight; heights from the contact / flight
    // times so the bounce follows the cadence (~6-9 cm peak to peak)
    const tc = 2 / stepHz(sp); // cycle time
    const tSt = duty * tc, tFl = Math.max(0, 0.5 - duty) * tc;
    const P = Math.min(0.055, (9.81 * tFl * tFl) / 8) * 0.85; // flight rise
    const C = Math.min(0.045, tFl > 0.02 ? (4 * P * tSt) / (Math.PI * tFl) : 0.02) * 0.85; // stance dip
    // contact height: the leg just reaches at touchdown and toe-off with a softly bent knee
    const xT = reach + xOff, xO = -reach + xOff;
    // (the body is already rising through the push-off: a near-straight rear leg at toe-off)
    const KR = 0.025;
    const hB = Math.min(
      Math.sqrt(Math.max(0, (LEG * 0.98) ** 2 - xT * xT)) + roll(xT, 1),
      Math.sqrt(Math.max(0, (LEG * 0.995) ** 2 - xO * xO)) + roll(xO, 1) - KR,
    );
    // position within the current step: stance (s < 2*duty of a step) then flight
    let s = 2 * u0;
    s -= Math.floor(s);
    const sd = Math.min(1, 2 * duty);
    const tau = (s - sd) / Math.max(1e-3, 1 - sd);
    const hR = s < sd ? hB - C * Math.sin((Math.PI * s) / sd) + KR * smooth(s / sd) : hB + KR * (1 - tau) + P * 4 * tau * (1 - tau);
    pelvisH = pelvisW + (hR - pelvisW) * run;
    hTO = pelvisW + (hB + KR - pelvisW) * run;
    hTD = pelvisW + (hB - pelvisW) * run;
  }
  pelvisH -= (0.01 * sprint + 0.04 * soft) * stanceCompress * amt;
  pelvisH = Math.max(LEG * 0.86, Math.min(LEG * 0.999, Math.min(pelvisH, needSt)));
  // ---- leg IK in the leaned body frame (hip-relative world vector rotated by the lean)
  // (the hip rides (pelvisH)*tan(lean) ahead of the feet's reference: take its bounce out so planted feet stay put)
  LN.c = cL;
  LN.s = sL;
  LN.hx = (pelvisH - LEG * 0.93) * (sL / cL);
  const hover = (0.24 + 0.12 * jr) * run + 0.2 * sprint; // knee drive: thigh peak beyond the touchdown angle (paws back after)
  const fold = (1.0 + 0.3 * jr) * run + 0.4 * sprint; // heel recovery: knee flexion added mid-swing
  const ftO = stanceFoot(-reach + xOff, roll(-reach + xOff, run)), ftT = stanceFoot(reach + xOff, roll(reach + xOff, run));
  for (const r of LEGS) {
    solveLeg(r.x, r.y, pelvisH, IK);
    r.hip = IK.hip;
    r.knee = IK.knee;
    if (r.st) {
      r.foot = stanceFoot(r.x, r.y);
      continue;
    }
    const v = r.v, e = smooth(v);
    if (run > 0) {
      // swing endpoints: the leg as the stance IK has it at toe-off / touchdown (at the contact pelvis height,
      // easing to the current one at the very ends so the hand-over to the stance IK is seamless)
      solveLeg(-reach + xOff, roll(-reach + xOff, run), pelvisH + (hTO - pelvisH) * smooth(Math.min(1, v * 4)), IKA);
      solveLeg(reach + xOff, roll(reach + xOff, run), pelvisH + (hTD - pelvisH) * smooth(Math.min(1, (1 - v) * 4)), IKB);
      // heel kicks up and tucks under the hip (knee flexion peaks early), the thigh drives through to its peak
      // late in swing, then the shin unfolds and the thigh pulls back into the landing
      const h = IKA.hip + (IKB.hip - IKA.hip) * (1 - (1 - v) * (1 - v)) + hover * Math.sin(Math.PI * Math.pow(v, 2.4));
      const k = IKA.knee + (IKB.knee - IKA.knee) * e + fold * Math.sin(Math.PI * Math.pow(v, 0.72));
      r.hip += (h - r.hip) * run;
      r.knee += (k - r.knee) * run;
    }
    // swing foot: hangs off the shin (toes trailing after toe-off, pulled up for the landing)
    const shin = r.hip - r.knee - lean;
    const b = Math.sin(Math.PI * v);
    r.foot = (ftO + (ftT - ftO) * e) * (1 - b) + b * (shin - 0.15 * (1 - v) + 0.12 * v) * (0.4 + 0.6 * run);
  }
  const L = LEGS[0], R = LEGS[1];
  const k = amt;
  p.hipL = L.hip * k;
  p.hipR = R.hip * k;
  p.kneeL = L.knee * k + 0.04 * (1 - k);
  p.kneeR = R.knee * k + 0.04 * (1 - k);
  // hip height above the ground along the leaned body axis (ankles sit LEG below the rig's hip joint)
  p.crouch = (HIP_H_ - (pelvisH + (HIP_H_ - LEG)) / cL) * k;
  p.rootPitch = -lean;
  p.footPitch = lean; // feet stay level in the world under the lean ...
  p.footL = L.foot * k; // ... plus their own roll / toe-off / swing pitch
  p.footR = R.foot * k;
  p.legOutL = p.legOutR = 0.03 - 0.02 * run; // runners' feet land close to a line
  // ---- arms. walk: opposite to the feet, elbows soft
  const swingW = 0.28 * k;
  const lf = reach > 1e-3 ? Math.max(-1, Math.min(1, (L.x - xOff) / reach)) : 0; // -1..1 (left foot forward = +)
  const rf = reach > 1e-3 ? Math.max(-1, Math.min(1, (R.x - xOff) / reach)) : 0;
  let shL = rf * swingW + 0.05, shR = lf * swingW + 0.05;
  let elL = 0.25 + Math.max(0, shL) * 0.4, elR = 0.25 + Math.max(0, shR) * 0.4;
  let twL = 0, twR = 0;
  let pelY = (lf - rf) * 0.05 * k, torY = -(lf - rf) * 0.06 * k;
  if (run > 0) {
    // run: a pendulum from the shoulder against the opposite leg (forward peak at its touchdown), reaching
    // further back than forward; the elbow holds ~90° and closes in front (hand to chest height), opens behind;
    // the forearm comes in a little in front, but the hands don't cross the midline
    const a = Math.cos(2 * Math.PI * (u0 - 0.97)); // +1: left leg reaching forward (right arm forward)
    const A = (0.36 + 0.14 * jr + 0.28 * sprint) * k;
    const fR = 0.5 + 0.5 * a, fL = 0.5 - 0.5 * a; // 0 back .. 1 front
    const sR = -0.12 + A * a, sLr = -0.12 - A * a;
    const eB = 1.42 - 0.32 * sprint, eF = 0.3 + 0.4 * sprint;
    shL += (sLr - shL) * run;
    shR += (sR - shR) * run;
    elL += (eB + eF * fL - elL) * run;
    elR += (eB + eF * fR - elR) * run;
    twL = (0.08 + 0.22 * fL) * run;
    twR = (0.08 + 0.22 * fR) * run;
    // pelvis turns with the forward leg, the shoulders counter-rotate (in the world, not just against the hips)
    pelY += ((0.11 + 0.04 * sprint) * a * k - pelY) * run;
    torY += (-(0.11 + 0.04 * sprint + 0.12 + 0.06 * sprint) * a * k - torY) * run;
  }
  p.shL = shL;
  p.shR = shR;
  p.elbowL = elL;
  p.elbowR = elR;
  p.twistL = twL;
  p.twistR = twR;
  p.armOutL = p.armOutR = 0.12 + 0.02 * run;
  p.pelvisYaw = pelY;
  p.torsoYaw = torY;
  // the head stays facing forward and level while the trunk turns and leans under it
  p.headYaw = -(pelY + torY) * 0.85 * run;
  // body shifts over the stance foot (small), torso stays level
  const side = (L.st ? 1 : 0) - (R.st ? 1 : 0);
  p.rootRoll = side * 0.012 * k * (1 - 0.6 * run);
  p.torsoRoll = -p.rootRoll * 0.6;
  // trunk on top of the whole-body lean: a little more forward when running, and into acceleration
  const turn = Math.max(-4, Math.min(4, o?.turn ?? 0));
  p.torsoPitch = 0.04 + 0.04 * run + 0.06 * sprint + 0.025 * acc + 0.06 * soft * k;
  // into the curve, but much less than a cyclist would: people mostly turn with their feet (max ~7°)
  p.rootRoll += Math.max(-0.12, Math.min(0.12, 0.35 * Math.atan((sp * turn) / 9.81)));
  // gaze: walking a touch down; running level-ish, compensating the lean (the head is carried, not tipped)
  const gaze = -0.02 - p.torsoPitch * 0.3;
  p.headPitch = gaze + (0.06 - lean - p.torsoPitch - gaze) * run;
  if (!Number.isFinite(p.hipL + p.hipR + p.kneeL + p.kneeR + p.crouch + p.footL + p.footR)) {
    resetPose(p);
  }
  return p;
}

/** Blend pose b into a by w (numeric fields only). */
export function mixPose(a: Pose, b: Pose, w: number): Pose {
  const A = a as unknown as Record<string, unknown>, B = b as unknown as Record<string, unknown>;
  for (const k in A) {
    const x = A[k], y = B[k];
    if (typeof x === "number" && typeof y === "number") A[k] = x + (y - x) * w;
  }
  return a;
}

/**
 * Standing idle; variant picks a gesture style (0 chat, 1 drinking, 2 arms crossed, 3 hands on hips, 4 phone,
 * 5 relaxed: arms hanging loose, breathing, the odd glance at the mitts).
 */
export function idlePose(p: Pose, t: number, variant: number, seed: number): Pose {
  resetPose(p);
  const b = Math.sin(t * 1.7 + seed) * 0.5 + 0.5;
  p.crouch = b * 0.008;
  const shift = Math.sin(t * 0.37 + seed * 3);
  p.rootRoll = shift * 0.025;
  p.torsoRoll = -shift * 0.02;
  p.hipL = 0.02 + shift * 0.04;
  p.hipR = 0.02 - shift * 0.04;
  p.legOutL = p.legOutR = 0.07;
  p.kneeL = 0.06 + Math.max(0, shift) * 0.12;
  p.kneeR = 0.06 + Math.max(0, -shift) * 0.12;
  p.headYaw = Math.sin(t * 0.23 + seed * 7) * 0.45;
  p.headPitch = Math.sin(t * 0.31 + seed) * 0.08;
  switch (variant) {
    case 0: {
      // animated talker: one hand gestures in bursts
      const g = Math.max(0, Math.sin(t * 0.8 + seed * 5));
      p.shR = 0.3 + g * (0.4 + 0.3 * Math.sin(t * 5.1 + seed));
      p.elbowR = 0.9 + g * 0.6;
      p.armOutR = 0.2 + g * 0.2;
      p.shL = 0.1 + g * 0.15 * Math.sin(t * 3.7);
      p.elbowL = 0.4;
      // talking: the mouth opens and closes while gesturing
      if (g > 0.2 && Math.sin(t * 9.3 + seed * 3) > 0.1) p.expr = 1;
      break;
    }
    case 1: {
      // beer in hand, sip now and then
      const sip = Math.pow(Math.max(0, Math.sin(t * 0.45 + seed * 2)), 12);
      p.cup = true;
      p.shR = 0.35 + sip * 0.9;
      p.elbowR = 1.5 + sip * 0.75;
      p.armOutR = 0.25 - sip * 0.15;
      p.headPitch -= sip * 0.35;
      p.shL = 0.05;
      p.elbowL = 0.3;
      break;
    }
    case 2: // arms crossed (cold!): upper arms twisted so the forearms fold across the chest
      p.shL = 0.36;
      p.shR = 0.3;
      p.armOutL = p.armOutR = 0.2;
      p.elbowL = p.elbowR = 1.65;
      p.twistL = p.twistR = 1.2;
      p.crouch += Math.sin(t * 9 + seed) * 0.004; // shivering
      break;
    case 3: // hands on hips: elbows out, forearms folded back in to the waist
      p.shL = p.shR = -0.3;
      p.armOutL = p.armOutR = 0.6;
      p.elbowL = p.elbowR = 1.7;
      p.twistL = p.twistR = 1.3;
      break;
    case 5: {
      // relaxed: arms hang loose with soft elbows, hands turned in toward the thighs; chest rises with
      // each breath and the arms swing a touch with the weight shift
      const br = Math.sin(t * 1.5 + seed * 2);
      p.torsoPitch = -0.012 * br;
      p.shL = 0.05 + 0.015 * br - shift * 0.03;
      p.shR = 0.04 + 0.015 * br + shift * 0.03;
      p.armOutL = 0.11 + 0.012 * (br + 1) + Math.max(0, shift) * 0.03;
      p.armOutR = 0.11 + 0.012 * (br + 1) + Math.max(0, -shift) * 0.03;
      p.elbowL = 0.32 + 0.03 * br;
      p.elbowR = 0.28 + 0.03 * br;
      p.twistL = p.twistR = 0.35;
      // every ~20 s: a quick look at the mitts (cold fingers?)
      const g = Math.pow(Math.max(0, Math.sin(t * 0.31 + seed * 4)), 24);
      p.shR += g * 0.55;
      p.elbowR += g * 1.1;
      p.twistR += g * 0.4;
      p.headPitch += g * 0.35;
      p.headYaw *= 1 - g;
      break;
    }
    default: // phone: held in front of the chest, head down
      p.shR = 0.3;
      p.elbowR = 1.5;
      p.armOutR = 0.1;
      p.twistR = 0.45;
      p.headPitch = 0.45;
      break;
  }
  return p;
}

/** Skis carried on the right shoulder (pose.skis = 2): the right hand comes up and holds them. */
export function skisOnShoulder(p: Pose): void {
  p.skis = 2;
  p.shR = 0.55;
  p.elbowR = 2.35;
  p.armOutR = 0.15;
  p.twistR = 0.2;
}

/** Ski stance. lean: roll into the turn (+ left). tuck 0..1. plough: snowplough (beginners). */
export function skiPose(p: Pose, lean: number, tuck: number, plough: number, slopePitch: number, t: number, seed: number): Pose {
  resetPose(p);
  p.skis = 1;
  p.poles = true;
  p.rootY = 0.03;
  p.rootRoll = lean;
  const flex = 0.42 + tuck * 0.55 + Math.sin(t * 2.3 + seed) * 0.03;
  // the outside leg is longer, the inside one more bent
  const inL = Math.max(0, lean) * 0.6;
  const inR = Math.max(0, -lean) * 0.6;
  p.hipL = flex + inL * 0.6;
  p.hipR = flex + inR * 0.6;
  p.kneeL = flex * 1.6 + inL;
  p.kneeR = flex * 1.6 + inR;
  p.crouch = 0.04 + flex * 0.14 + tuck * 0.12 + (inL + inR) * 0.05;
  p.torsoPitch = 0.12 + flex * 0.35 + tuck * 0.55;
  p.torsoRoll = -lean * 0.45; // upper body stays quieter than the legs
  p.headPitch = -0.15 - tuck * 0.5;
  p.legOutL = p.legOutR = 0.04 + plough * 0.1;
  p.footPitch = slopePitch;
  p.shL = p.shR = 0.45 + tuck * 0.5;
  p.elbowL = p.elbowR = 0.6 + tuck * 0.5;
  p.armOutL = p.armOutR = 0.22 - tuck * 0.12;
  p.poleL = p.poleR = -1.35 - tuck * 0.5;
  // pole plant on the inside of the turn
  if (lean > 0.15) p.shL += 0.25;
  if (lean < -0.15) p.shR += 0.25;
  if (plough > 0) {
    p.skiYawL = -0.32 * plough;
    p.skiYawR = 0.32 * plough;
    p.kneeL += 0.1;
    p.kneeR += 0.1;
  }
  return p;
}

/** Snowboard stance (body already rotated sideways by the caller). edge: + toe side, - heel side. */
export function boardPose(p: Pose, edge: number, slopePitch: number, t: number, seed: number): Pose {
  resetPose(p);
  p.board = true;
  p.rootY = 0.06;
  p.legOutL = p.legOutR = 0.24;
  p.hipL = p.hipR = 0.35;
  p.kneeL = p.kneeR = 0.65;
  p.crouch = 0.12;
  p.rootPitch = -edge * 0.28 + slopePitch * 0;
  p.torsoPitch = 0.15 + Math.max(0, edge) * 0.25;
  p.torsoYaw = 0.5;
  p.headYaw = 0.95; // looking down the hill
  p.shL = 0.3;
  p.armOutL = 0.6 + Math.sin(t * 1.3 + seed) * 0.1;
  p.armOutR = 0.5;
  p.shR = -0.2;
  p.elbowL = 0.5;
  p.elbowR = 0.4;
  return p;
}

/** Sitting on a chairlift. */
export function seatedPose(p: Pose, t: number, seed: number, skis: boolean): Pose {
  resetPose(p);
  p.hipL = p.hipR = 1.45;
  p.kneeL = 1.25 + Math.sin(t * 0.9 + seed) * 0.15;
  p.kneeR = 1.25 + Math.sin(t * 0.9 + seed + 1.3) * 0.15;
  p.legOutL = p.legOutR = 0.08;
  p.torsoPitch = -0.08;
  p.shL = p.shR = 0.35;
  p.elbowL = p.elbowR = 0.9;
  p.armOutL = p.armOutR = 0.05;
  p.headYaw = Math.sin(t * 0.2 + seed * 4) * 0.7;
  p.headPitch = 0.1;
  p.footPitch = 0.5;
  if (skis) {
    p.skis = 1;
    p.poles = true;
    p.poleL = p.poleR = -0.9;
  }
  return p;
}

/** Lying in the snow after a crash. style 0 = on the back (starfish), 1 = face down, 2 = sitting. */
export function crashPose(p: Pose, style: number, t: number, struggle: number): Pose {
  resetPose(p);
  p.expr = 1;
  const w = Math.sin(t * 7) * struggle;
  if (style === 2) {
    p.hipL = p.hipR = 1.5;
    p.kneeL = 0.3 + w * 0.2;
    p.kneeR = 0.5;
    p.legOutL = p.legOutR = 0.25;
    p.crouch = 0.7;
    p.torsoPitch = -0.35;
    p.shL = p.shR = -0.5;
    p.armOutL = p.armOutR = 0.4;
    p.elbowL = p.elbowR = 0.2;
    p.headPitch = -0.2 + w * 0.1;
    return p;
  }
  p.rootPitch = style === 0 ? Math.PI / 2 : -Math.PI / 2;
  p.rootY = 0.16;
  p.armOutL = 1.25 + w * 0.3;
  p.armOutR = 1.35 - w * 0.3;
  p.shL = p.shR = 0.3;
  p.elbowL = p.elbowR = 0.3;
  p.legOutL = 0.35;
  p.legOutR = 0.3;
  p.hipL = 0.2 + w * 0.3;
  p.kneeL = 0.3 + w * 0.3;
  p.hipR = 0.1;
  p.kneeR = 0.6;
  p.headYaw = style === 0 ? 0.4 : -0.6;
  return p;
}

/** Drunk overlay on any upright pose. d 0..1 */
export function drunkOverlay(p: Pose, d: number, t: number, seed: number): void {
  if (d <= 0) return;
  if (d > 0.35 && p.expr === 0) p.expr = Math.sin(t * 0.6 + seed) > 0.75 ? 1 : 2; // big grin, the odd "WOOO"
  const s1 = Math.sin(t * 1.3 + seed);
  const s2 = Math.sin(t * 0.71 + seed * 2.1);
  p.rootRoll += (s1 * 0.12 + s2 * 0.07) * d;
  p.torsoRoll += s2 * 0.12 * d;
  p.torsoPitch += (0.06 + Math.sin(t * 0.5 + seed) * 0.08) * d;
  p.headPitch += Math.sin(t * 0.9 + seed) * 0.25 * d;
  p.headYaw += s1 * 0.3 * d;
  p.armOutL += 0.35 * d * (0.5 + 0.5 * s2);
  p.armOutR += 0.35 * d * (0.5 - 0.5 * s2);
  p.kneeL += 0.1 * d;
  p.kneeR += 0.1 * d;
}

/** Sliding downhill on your behind: sitting, legs forward, leaning on the hands; arms up "wheee" when fast. */
export function buttPose(p: Pose, speed: number, steer: number, t: number): Pose {
  crashPose(p, 2, t, 0);
  p.skis = 0;
  p.poles = false;
  p.kneeL = 0.35 + Math.max(0, steer) * 0.5;
  p.kneeR = 0.35 + Math.max(0, -steer) * 0.5;
  p.torsoRoll = -steer * 0.25;
  const wheee = Math.min(1, Math.max(0, (speed - 5) / 6));
  p.shL = p.shR = -0.5 * (1 - wheee) + 2.8 * wheee + Math.sin(t * 9) * 0.15 * wheee;
  p.armOutL = p.armOutR = 0.4 + 0.3 * wheee;
  p.headPitch = -0.15 * wheee;
  return p;
}
