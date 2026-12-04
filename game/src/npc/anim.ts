/** Procedural animation: fills a Pose for common activities. Shared by NPCs and the player avatar. */
import { resetPose, type Pose } from "./rig";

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
/** ankle rise from the heel-to-toe roll of a planted foot x metres ahead (+) / behind (-) the hip */
function roll(x: number): number {
  return x < 0 ? Math.min(0.11, -x * 0.3) : x * 0.25;
}
/** last walkPose's planted feet (tests) */
export const GAIT = { stance: [false, false] };

/**
 * Walk / jog / sprint cycle. phase in radians (one full stride = 2*PI; advance it with stridePhase so the
 * feet don't slide), speed in m/s. The feet follow a planted stance sweep and a lifted swing arc and the
 * legs are solved with IK; a run (duty < 0.5) gets a flight phase, knee drive and heel kick. Arms swing
 * against the legs, the pelvis turns with the stepping leg and the shoulders counter-rotate, the body bobs
 * and shifts over the stance foot. Leaves the body upright apart from the lean; callers add drunk sway.
 */
export function walkPose(p: Pose, phase: number, speed: number, o?: GaitOpts): Pose {
  resetPose(p);
  if (!Number.isFinite(phase)) phase = 0;
  const sp = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const soft = Math.max(0, Math.min(1, o?.soft ?? 0));
  // 0 = walk, 1 = full run (jog from ~2.4 m/s), sprint adds on top
  const run = Math.max(0, Math.min(1, (sp - 2.3) / 1.4));
  const sprint = Math.max(0, Math.min(1, (sp - 4.5) / 2.5));
  const amt = Math.min(1, sp / 0.9); // tiny shuffles near standstill
  const stride = strideLen(sp, soft);
  // stance share of the cycle: walking ~0.62 (double support), running ~0.38 (flight phase)
  // (capped so the planted foot never has to reach further than the leg allows: longer strides = more flight)
  const maxStance = 0.8 - 0.12 * run; // metres the planted foot sweeps at most (longer = lunging)
  const duty = Math.min(0.62 - 0.24 * run - 0.05 * sprint, maxStance / Math.max(0.1, stride));
  const reach = (stride * duty) / 2; // half the planted sweep
  // the sweep sits forward of the hip when walking (heel strike ahead), behind it when running (toe-off push)
  const xOff = reach * (0.1 - 0.3 * run);
  const lift = (0.06 + 0.1 * run + 0.05 * sprint + 0.1 * soft) * amt;
  const u0 = phase / (2 * Math.PI);
  let stanceCompress = 0;
  let pelvisH = LEG * (0.985 - 0.03 * run); // standing ankle depth below the hip (slightly bent knees)
  // stance foot constraint: the pelvis has to come down far enough for the planted foot to reach
  const need: number[] = [];
  const res: { hip: number; knee: number; x: number; y: number; st: boolean; v: number }[] = [];
  for (let leg = 0; leg < 2; leg++) {
    let u = u0 + (leg ? 0.5 : 0);
    u -= Math.floor(u);
    let x: number, up: number, st: boolean, v: number;
    if (u < duty) {
      // stance: planted, sweeping back under the hip at exactly the body speed
      v = u / duty;
      x = reach * (1 - 2 * v) + xOff;
      // heel-to-toe roll: the ankle rises as the foot rolls onto the toes behind the body
      up = roll(x);
      st = true;
      stanceCompress = Math.max(stanceCompress, Math.sin(Math.PI * v));
    } else {
      // swing: the foot comes through on an arc (heel kicks up behind when running, knee drives forward)
      v = (u - duty) / (1 - duty);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * v);
      x = -reach + 2 * reach * e + xOff + reach * 0.25 * run * Math.sin(Math.PI * v);
      // the lift peaks early when running (heel kick), mid-swing when walking
      const pk = Math.sin(Math.PI * Math.pow(v, 1 / (1 + 0.8 * run)));
      up = lift * pk + (0.13 * run + 0.07 * sprint) * Math.max(0, Math.sin(Math.PI * Math.min(1, v * 1.6))) * amt;
      // continuous with the heel-to-toe roll at toe-off and heel strike
      up += roll(-reach + xOff) * (1 - e) + roll(reach + xOff) * e;
      st = false;
    }
    // the pelvis must come down far enough for this foot to reach (swing feet too, so the height is
    // continuous when a foot leaves / meets the ground; a lifted swing foot never binds)
    need.push(Math.sqrt(Math.max(0, (LEG * 0.995) ** 2 - x * x)) + up);
    res.push({ hip: 0, knee: 0, x, y: up, st, v });
    GAIT.stance[leg] = st;
  }
  for (const n of need) pelvisH = Math.min(pelvisH, n);
  // walking: the body vaults over the planted leg (highest at mid-stance, ~3 cm)
  pelvisH -= 0.03 * (1 - run) * amt * (0.5 - 0.5 * Math.cos(4 * Math.PI * (u0 - duty / 2)));
  // run: knees soak up mid-stance, then the body floats during flight
  const flight = 1 - stanceCompress; // 0 mid-stance .. 1 off the ground (continuous)
  pelvisH -= (0.025 * run + 0.01 * sprint) * stanceCompress * amt;
  pelvisH += 0.02 * run * flight;
  pelvisH = Math.max(LEG * 0.88, Math.min(LEG * 0.999, pelvisH));
  for (const r of res) {
    legIK(r.x, -(pelvisH - r.y), IK);
    r.hip = IK.hip;
    r.knee = IK.knee;
  }
  const L = res[0], R = res[1];
  const k = amt;
  p.hipL = L.hip * k;
  p.hipR = R.hip * k;
  p.kneeL = L.knee * k + 0.04 * (1 - k);
  p.kneeR = R.knee * k + 0.04 * (1 - k);
  p.crouch = (LEG - pelvisH) * k;
  // arms: opposite to the legs, elbows bend more the faster you go
  const swingA = (0.28 + 0.2 * run + 0.12 * sprint) * k;
  const lf = reach > 1e-3 ? Math.max(-1, Math.min(1, (L.x - xOff) / reach)) : 0; // -1..1 (left foot forward = +)
  const rf = reach > 1e-3 ? Math.max(-1, Math.min(1, (R.x - xOff) / reach)) : 0;
  p.shL = rf * swingA + 0.05 + 0.05 * run;
  p.shR = lf * swingA + 0.05 + 0.05 * run;
  const elb = 0.25 + 1.0 * run + 0.1 * sprint;
  p.elbowL = elb + Math.max(0, p.shL) * (0.4 + 0.1 * run);
  p.elbowR = elb + Math.max(0, p.shR) * (0.4 + 0.1 * run);
  p.armOutL = p.armOutR = 0.12 + 0.04 * run;
  // pelvis turns with the forward leg, the shoulders counter-rotate
  p.pelvisYaw = (lf - rf) * 0.5 * (0.1 + 0.06 * run) * k;
  p.torsoYaw = -(lf - rf) * 0.5 * (0.12 + 0.08 * run) * k;
  // body shifts over the stance foot (small), torso stays level
  const side = (L.st ? 1 : 0) - (R.st ? 1 : 0);
  p.rootRoll = side * 0.012 * k * (1 - 0.5 * run);
  p.torsoRoll = -p.rootRoll * 0.6;
  // lean: forward with speed and acceleration (back when braking), into the curve when turning
  const acc = Math.max(-6, Math.min(6, o?.accel ?? 0));
  const turn = Math.max(-4, Math.min(4, o?.turn ?? 0));
  p.torsoPitch = 0.04 + 0.14 * run + 0.06 * sprint + 0.025 * acc + 0.06 * soft * k;
  p.rootPitch = -Math.max(-0.12, Math.min(0.12, 0.012 * acc * Math.min(1, sp)));
  // into the curve, but much less than a cyclist would: people mostly turn with their feet (max ~7°)
  p.rootRoll += Math.max(-0.12, Math.min(0.12, 0.35 * Math.atan((sp * turn) / 9.81)));
  p.headPitch = -0.02 - 0.1 * run - p.torsoPitch * 0.3;
  if (!Number.isFinite(p.hipL + p.hipR + p.kneeL + p.kneeR + p.crouch)) {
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
