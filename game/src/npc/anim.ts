/** Procedural animation: fills a Pose for common activities. Shared by NPCs and the player avatar. */
import { HIP_H as HIP_H_, newPose, resetPose, type Pose } from "./rig"; // (gait) newPose: locoPose scratch

/** Thigh / shin lengths of the rig (src/npc/rig.ts THIGH, SHIN) and hip height above the ankle. */
const TH = 0.42,
  SH = 0.42,
  LEG = TH + SH;

/** Steps per second at a ground speed (m/s): ~1.9 Hz at a 1.4 m/s walk, ~2.5 jogging, ~3.3 sprinting. */
export function stepHz(speed: number): number {
  const s = Math.max(0, Math.min(8, speed));
  // (gait) walking cadence a touch above the adult average: the rig's legs are short for its stride, so this keeps
  // walking steps (and the pelvis bob) natural; it fades out into the jog. Mirrored in src/sim/physics.ts gaitPhase.
  const wb = (0.14 + 0.1 * Math.max(0, Math.min(1, (s - 1.4) / 1))) * Math.min(1, s / 1.2) * (1 - Math.max(0, Math.min(1, (s - 2.45) / 0.6)) ** 2);
  return Math.max(1.2, Math.min(3.4, 1.3 + 0.5 * s - 0.03 * s * s + wb));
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
const smooth = (v: number) => v * v * (3 - 2 * v);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** smooth minimum (no kink where two height limits cross) */
function smin(a: number, b: number, k: number): number {
  const h = clamp01(0.5 + (0.5 * (b - a)) / k);
  return b + (a - b) * h - k * h * (1 - h);
}
// (gait) boot sole points relative to the ankle (src/npc/rig.ts bootGeo: sole bottom 0.108 below, heel 0.088 behind, toe 0.212 ahead)
const HEEL = 0.088,
  TOE = 0.212,
  SOLE = 0.108;
const RK = { x: 0, y: 0 };
/**
 * (gait) Foot rocker: ankle position (x ahead of the hip, y above its flat-foot height) of a planted foot whose flat
 * footprint has its ankle at xr, pitched by a (+ toes up, rolling on the heel; - heel up, rolling on the toe). The
 * pivot (heel / toe) stays put while xr sweeps back at body speed, so the contact point never skates.
 */
function rocker(xr: number, a: number): void {
  if (a >= 0) {
    const c = Math.cos(a),
      s = Math.sin(a);
    RK.x = xr - HEEL + HEEL * c - SOLE * s;
    RK.y = HEEL * s + SOLE * c - SOLE;
  } else {
    const c = Math.cos(-a),
      s = Math.sin(-a);
    RK.x = xr + TOE - TOE * c + SOLE * s;
    RK.y = TOE * s + SOLE * c - SOLE;
  }
}
/** highest pelvis (above the flat-foot ankle height) that still lets a leg reach an ankle at (x, y) at k * full length */
const reachH = (x: number, y: number, k: number) => Math.sqrt(Math.max(0, (LEG * k) ** 2 - x * x)) + y;
/** last walkPose's planted feet (tests) */
export const GAIT = { stance: [false, false] };
// (runanim) scratch for the per-leg solve (no allocation per call: runs for every walking NPC each frame)
interface LegS {
  x: number;
  y: number;
  st: boolean;
  v: number;
  hip: number;
  knee: number;
  foot: number;
}
const LEGS: LegS[] = [0, 1].map(() => ({ x: 0, y: 0, st: false, v: 0, hip: 0, knee: 0, foot: 0 }));
const IKA = { hip: 0, knee: 0 },
  IKB = { hip: 0, knee: 0 };
/** current walkPose body lean (cos, sin) and hip drift, for solveLeg */
const LN = { c: 1, s: 0, hx: 0, sy: 0 };
/** (gait) lateral offset of a foot from the pelvis centre: the pelvis turn swings it fore-aft by this * sin(yaw) */
const PLAT = 0.13;
/**
 * (runanim) Leg IK for an ankle at x ahead of the hip (feet's reference frame) and y above its flat-foot height,
 * with the hip h above that: the hip-relative world vector is rotated into the body frame leaned by LN.
 */
function solveLeg(x: number, y: number, h: number, out: { hip: number; knee: number }, side: number): void {
  const Y = y - h;
  // (gait) the pelvis turn carries this hip joint forward / back: take it out so the planted foot doesn't skate
  x -= LN.hx + side * PLAT * LN.sy;
  legIK(x * LN.c - Y * LN.s, x * LN.s + Y * LN.c, out);
}

/**
 * Walk / jog / sprint cycle. phase in radians (one full stride = 2*PI; advance it with stridePhase so the feet
 * don't slide), speed in m/s. (gait rework) Planted feet roll heel -> flat -> toe on a rigid boot (rocker): the
 * heel or toe pivot is fixed in the world while the body passes over it, so the ankle sweeps back less than the
 * body travels and the legs can stay long (no crouch). Walking: heel strike on a nearly straight knee, the knee
 * folds to ~60° early in swing for toe clearance, the pelvis is highest at mid-stance and lowest in double support
 * (~4 cm, a smooth sine), the pelvis turns with the forward leg and the shoulders counter-rotate, arms swing
 * opposite the legs on a pendulum with soft elbows, weight shifts over the stance foot, head steady. Running:
 * midfoot landing, strong toe-off, heel kick-up and knee drive, ballistic flight, lean from the hips with speed,
 * ~90° pumping elbows. Every term is continuous in phase and speed (no pops walk -> jog -> run -> stop).
 */
export function walkPose(p: Pose, phase: number, speed: number, o?: GaitOpts): Pose {
  resetPose(p);
  if (!Number.isFinite(phase)) phase = 0;
  const sp = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const soft = clamp01(o?.soft ?? 0);
  // 0 = walk, 1 = full run: a short smooth transition from ~2.45 to 2.9 m/s, so the common 3 m/s pace is one gait
  const run = smooth(clamp01((sp - 2.45) / 0.45));
  const walk = 1 - run;
  const jr = clamp01((sp - 3) / 1.5); // light jog (3 m/s) .. full run (4.5)
  const sprint = clamp01((sp - 4.5) / 2.5);
  const amt = Math.min(1, sp / 0.9); // tiny shuffles near standstill
  const stride = strideLen(sp, soft);
  // stance share of the cycle: walking ~0.62 (double support), less for a brisk walk, running ~0.38 (flight)
  const wd = 0.62 - 0.06 * clamp01((sp - 1.4) / 1.0);
  const maxStance = 1.0 - 0.18 * run; // metres the body may travel over one planted foot (rocker included)
  const duty = Math.min(wd * walk + (0.38 - 0.06 * sprint) * run, maxStance / Math.max(0.1, stride));
  const S = stride * duty; // body travel over the planted foot
  // where the planted footprint sits: walking a little ahead of the hip at heel strike (it ends well behind, the
  // rocker brings the ankle forward again); running the foot lands just ahead of the hip and pushes off far behind
  const X0 = S * (0.4 - 0.1 * run);
  // foot pitch: heel strike toes up (walking) / near flat midfoot landing (running), toe-off heel well up
  const th0 = (0.24 * walk + 0.05 * run) * amt;
  const phiMax = (0.62 * walk + (0.85 + 0.15 * sprint) * run) * amt;
  const vFlat = 0.16 * walk + 0.12 * run; // heel rocker done (foot flat)
  const vHeel = 0.5 * walk + 0.32 * run; // heel starts to rise
  const u0 = phase / (2 * Math.PI);
  // whole-body lean from the ankles (+ forward): with running speed and acceleration (back when braking)
  const acc = Math.max(-6, Math.min(6, o?.accel ?? 0));
  // (gait v2: understated run, ~10° total lean at 6.5 m/s with the trunk pitch below)
  const lean = ((0.03 + 0.015 * jr) * run + 0.02 * sprint) * amt + Math.max(-0.1, Math.min(0.1, 0.01 * acc * Math.min(1, sp)));
  const cL = Math.cos(lean),
    sL = Math.sin(lean);
  // ---- feet: planted (rocker) or swing, per leg
  let stanceCompress = 0;
  for (let leg = 0; leg < 2; leg++) {
    const r = LEGS[leg];
    let u = u0 + (leg ? 0.5 : 0);
    u -= Math.floor(u);
    if (u < duty) {
      const v = u / duty;
      r.v = v;
      const a = v < vHeel ? th0 * (1 - smooth(Math.min(1, v / vFlat))) : -phiMax * Math.pow((v - vHeel) / (1 - vHeel), 1.5);
      rocker(X0 - S * v, a);
      r.x = RK.x;
      r.y = RK.y;
      r.foot = a;
      r.st = true;
      stanceCompress = Math.max(stanceCompress, Math.sin(Math.PI * v));
    } else {
      r.v = (u - duty) / (1 - duty);
      r.st = false;
    }
    GAIT.stance[leg] = r.st;
  }
  // contact ankles: heel strike (ahead) and toe-off (behind)
  rocker(X0, th0);
  const xT = RK.x,
    yT = RK.y;
  rocker(X0 - S, -phiMax);
  const xO = RK.x,
    yO = RK.y;
  // ---- pelvis height (above the flat-foot ankle height)
  // walk: a smooth two-per-cycle sine, highest at mid-stance, lowest in double support where the front leg is
  // just straight at heel strike (the rear knee is already folding for push-off)
  const hMid = LEG * 0.992;
  const hDS = Math.min(hMid, reachH(xT, yT, 0.996), reachH(xO, yO, 0.975) + 0.01);
  const uDS = Math.max(0, duty - 0.5) / 2; // middle of double support (left heel strike at u0 = 0)
  let pelvisW = hDS + (hMid - hDS) * (0.5 - 0.5 * Math.cos(4 * Math.PI * (u0 - uDS)));
  pelvisW = hMid + (pelvisW - hMid) * amt;
  let pelvisH = pelvisW;
  let hTO = pelvisW,
    hTD = pelvisW; // (run) pelvis height at toe-off / touchdown
  if (run > 0) {
    // run: dips at mid-stance (knees soak it up), then a ballistic flight; heights from the contact / flight
    // times so the bounce follows the cadence (~6-9 cm peak to peak)
    const tc = 2 / stepHz(sp); // cycle time
    const tSt = duty * tc,
      tFl = Math.max(0, 0.5 - duty) * tc;
    const P = Math.min(0.035, (9.81 * tFl * tFl) / 8) * 0.7; // flight rise (gait v2: less bounce)
    const C = Math.min(0.03, tFl > 0.02 ? (4 * P * tSt) / (Math.PI * tFl) : 0.02) * 0.6; // stance dip (gait: shallower, knees ~40-45°)
    // contact height: the leg just reaches at touchdown with a softly bent knee, nearly straight at toe-off
    const KR = 0.025;
    const hB = Math.min(reachH(xT, yT, 0.975), reachH(xO, yO, 0.995) - KR);
    let s = 2 * u0;
    s -= Math.floor(s);
    const sd = Math.min(1, 2 * duty);
    const tau = (s - sd) / Math.max(1e-3, 1 - sd);
    const hR = s < sd ? hB - C * Math.sin((Math.PI * s) / sd) + KR * smooth(s / sd) : hB + KR * (1 - tau) + P * 4 * tau * (1 - tau);
    pelvisH = pelvisW + (hR - pelvisW) * run;
    hTO = pelvisW + (hB + KR - pelvisW) * run;
    hTD = pelvisW + (hB - pelvisW) * run;
  }
  pelvisH -= (0.01 * sprint + 0.05 * soft) * stanceCompress * amt;
  // planted legs must always reach (soft limit: no kink in the bob)
  for (const r of LEGS) if (r.st) pelvisH = smin(pelvisH, reachH(r.x, r.y, 0.998), 0.02);
  pelvisH = Math.max(LEG * 0.8, Math.min(LEG * 0.999, pelvisH));
  // ---- leg IK in the leaned body frame (hip-relative world vector rotated by the lean)
  // (the hip rides (pelvisH)*tan(lean) ahead of the feet's reference: take its bounce out so planted feet stay put)
  LN.c = cL;
  LN.s = sL;
  LN.hx = (pelvisH - LEG * 0.93) * (sL / cL);
  // (gait) pelvis turn (needed by the leg IK): with the forward leg (left leg forward = left hip forward = -yaw)
  const a = Math.cos(2 * Math.PI * (u0 - 0.03)); // +1: left leg forward (right arm forward)
  let pelY = -(0.07 + 0.03 * Math.min(1, sp / 2.4)) * a * amt;
  pelY += (-(0.08 + 0.02 * sprint) * a * amt - pelY) * run; // (gait v2: less hip twist, reads calmer from behind)
  LN.sy = Math.sin(pelY);
  // swing shaping: knee drive (thigh peak beyond the touchdown angle, paws back after) and knee fold (heel
  // recovery: walking ~60° early in swing for toe clearance, running the heel tucks up under the hip)
  // (gait v2) moderate knee lift and heel kick: a jogger in winter boots, not a sprinter
  const hover = 0.07 * walk + ((0.14 + 0.08 * jr) * run + 0.1 * sprint) + 0.22 * soft;
  const fold = (0.62 + 0.08 * clamp01((sp - 1) / 1.4)) * walk + ((0.75 + 0.15 * jr) * run + 0.15 * sprint) + 0.45 * soft;
  const kPow = 0.62 * walk + 0.72 * run;
  for (let li = 0; li < 2; li++) {
    const r = LEGS[li],
      side = li ? 1 : -1;
    if (r.st) {
      solveLeg(r.x, r.y, pelvisH, IK, side);
      r.hip = IK.hip;
      r.knee = IK.knee;
      continue;
    }
    const v = r.v,
      e = smooth(v);
    // swing endpoints: the leg as the stance IK has it at toe-off / touchdown (at the contact pelvis height,
    // easing to the current one at the very ends so the hand-over to the stance IK is seamless)
    solveLeg(xO, yO, pelvisH + (hTO - pelvisH) * smooth(Math.min(1, v * 4)), IKA, side);
    solveLeg(xT, yT, pelvisH + (hTD - pelvisH) * smooth(Math.min(1, (1 - v) * 4)), IKB, side);
    // the thigh swings through fast (peak late in swing), the knee folds early then unfolds for the landing
    r.hip = IKA.hip + (IKB.hip - IKA.hip) * (1 - (1 - v) * (1 - v)) + hover * Math.sin(Math.PI * Math.pow(v, 2.4));
    r.knee = IKA.knee + (IKB.knee - IKA.knee) * e + fold * Math.sin(Math.PI * Math.pow(v, kPow));
    // walking: lift the whole foot a little through mid / late swing (thigh up, shin back: the ankle rises without
    // reaching forward) so it doesn't skim the snow into the heel strike
    const lift = (0.11 + 0.1 * soft) * walk * Math.sin(Math.PI * Math.pow(v, 1.5));
    r.hip += lift;
    r.knee += 2 * lift;
    // swing foot: toes trailing after toe-off, level / toes up again by mid-swing (clearance) and for the strike
    const fe = smooth(Math.min(1, v * (1.9 - 0.6 * run)));
    r.foot = -phiMax + (th0 + phiMax) * fe + 0.1 * walk * amt * Math.sin(Math.PI * v);
  }
  const L = LEGS[0],
    R = LEGS[1];
  const k = amt;
  p.hipL = L.hip * k;
  p.hipR = R.hip * k;
  p.kneeL = L.knee * k + 0.04 * (1 - k);
  p.kneeR = R.knee * k + 0.04 * (1 - k);
  // hip height above the ground along the leaned body axis (ankles sit LEG below the rig's hip joint)
  p.crouch = (HIP_H_ - (pelvisH + (HIP_H_ - LEG)) / cL) * k;
  p.rootPitch = -lean;
  p.footPitch = lean; // feet stay level in the world under the lean ...
  p.footL = L.foot * k; // ... plus their own rocker / toe-off / swing pitch
  p.footR = R.foot * k;
  // runners' feet land close to a line; (gait) plus the sideways swing the pelvis turn gives a foot ahead / behind
  // (taken out so planted feet don't slide sideways): side * x * sin(yaw) / leg length
  const out0 = 0.04 - 0.008 * run; // (gait v2: feet keep a little track width, no tightrope from behind)
  p.legOutL = out0 - (L.st ? L.x : xO + (xT - xO) * smooth(L.v)) * LN.sy * 1.2 * k;
  p.legOutR = out0 + (R.st ? R.x : xO + (xT - xO) * smooth(R.v)) * LN.sy * 1.2 * k;
  // ---- arms: a pendulum against the opposite leg (right arm forward as the left foot strikes), lagging a touch
  const fR = 0.5 + 0.5 * a,
    fL = 0.5 - 0.5 * a; // 0 back .. 1 front
  // walk: relaxed swing from the shoulder, bigger with speed, more forward than back, elbows soft and a bit more
  // bent in front; forearms turned in slightly
  const Aw = (0.16 + 0.1 * Math.min(2.4, sp)) * k;
  let shL = 0.04 - Aw * a,
    shR = 0.04 + Aw * a;
  let elL = 0.22 + 0.35 * fL * k,
    elR = 0.22 + 0.35 * fR * k;
  let twL = 0.12,
    twR = 0.12;
  // pelvis turns with the forward leg (left leg forward = left hip forward = -yaw), shoulders counter-rotate
  // shoulders counter-rotate against the pelvis (pelY above)
  let torY = -pelY * 2.1;
  if (run > 0) {
    // run: the elbow holds ~90° and closes in front (hand to chest height), opens behind; reaches further back
    // than forward; the forearm comes in a little in front, but the hands don't cross the midline
    const A = (0.3 + 0.08 * jr + 0.12 * sprint) * k; // (gait v2: relaxed arm swing)
    const sR = -0.12 + A * a,
      sLr = -0.12 - A * a;
    const eB = 1.42 - 0.32 * sprint,
      eF = 0.3 + 0.4 * sprint;
    shL += (sLr - shL) * run;
    shR += (sR - shR) * run;
    elL += (eB + eF * fL - elL) * run;
    elR += (eB + eF * fR - elR) * run;
    twL += (0.08 + 0.22 * fL - twL) * run;
    twR += (0.08 + 0.22 * fR - twR) * run;
    torY += (-pelY * 2.0 - torY) * run;
  }
  p.shL = shL;
  p.shR = shR;
  p.elbowL = elL;
  p.elbowR = elR;
  p.twistL = twL;
  p.twistR = twR;
  p.armOutL = p.armOutR = 0.13 + 0.02 * run;
  p.pelvisYaw = pelY;
  p.torsoYaw = torY;
  // (gait) feet keep pointing down the line of travel while the pelvis turns above them (no twisting on the snow)
  p.skiYawL = p.skiYawR = -pelY;
  // the head stays facing forward while the trunk turns under it
  p.headYaw = -(pelY + torY) * 0.9;
  // weight shifts over the stance foot (smooth: peak at mid single support), shoulders stay level-ish
  p.rootRoll = Math.cos(2 * Math.PI * (u0 - duty / 2)) * 0.022 * k * (1 - 0.6 * run);
  p.torsoRoll = -p.rootRoll * 0.7;
  // trunk on top of the whole-body lean: forward from the hips with running speed, into acceleration
  const turn = Math.max(-4, Math.min(4, o?.turn ?? 0));
  p.torsoPitch = 0.03 + (0.04 + 0.02 * jr) * run + 0.04 * sprint + 0.02 * acc + 0.07 * soft * k; // (gait v2: subtle lean)
  // into the curve, but much less than a cyclist would: people mostly turn with their feet (max ~7°)
  p.rootRoll += Math.max(-0.12, Math.min(0.12, 0.35 * Math.atan((sp * turn) / 9.81)));
  // gaze: the head is carried level (compensates the lean, trunk pitch and part of the bob), walking a touch down
  p.headPitch = 0.04 * walk + 0.06 * run - lean - p.torsoPitch * 0.9;
  if (!Number.isFinite(p.hipL + p.hipR + p.kneeL + p.kneeR + p.crouch + p.footL + p.footR)) {
    resetPose(p);
  }
  return p;
}

/** Blend pose b into a by w (numeric fields only). */
export function mixPose(a: Pose, b: Pose, w: number): Pose {
  const A = a as unknown as Record<string, unknown>,
    B = b as unknown as Record<string, unknown>;
  for (const k in A) {
    const x = A[k],
      y = B[k];
    if (typeof x === "number" && typeof y === "number") A[k] = x + (y - x) * w;
  }
  return a;
}

/**
 * (gait) Per-character locomotion state, shared by the player, NPCs and remote players: smoothed ground speed and
 * acceleration, turn rate, snow softness and the distance-driven stride phase. Keep one per character.
 */
export interface Gait {
  phase: number;
  speed: number;
  /** d(speed)/dt of the smoothed speed (continuous: drives the accel lean) */
  acc: number;
  turn: number;
  soft: number;
  x: number;
  z: number;
  yaw: number;
  ok: boolean;
  /** (gait) jump: airborne blend 0..1, time since takeoff (-1 = grounded), vertical speed, takeoff speed, leading leg
   *  (+1 right / -1 left), landing absorb amount and time since touchdown, anticipation crouch 0..1 */
  air: number;
  airT: number;
  vy: number;
  vy0: number;
  lead: number;
  land: number;
  landT: number;
  wind: number;
}
export function newGait(phase = 0): Gait {
  return { phase, speed: 0, acc: 0, turn: 0, soft: 0, x: 0, z: 0, yaw: 0, ok: false, air: 0, airT: -1, vy: 0, vy0: 3.8, lead: 1, land: 0, landT: 9, wind: 0 };
}
/** (gait) forget the last position (teleports, mode changes): the next track() moves nothing */
export function gaitReset(g: Gait): void {
  g.ok = false;
}
/**
 * (gait) Feed the character's rendered (interpolated) position and facing each frame: the phase advances by the
 * distance actually covered (planted feet stay put whatever the frame rate / sim tick / network timing) and the
 * speed follows the real ground speed. maxSpeed caps glitches (e.g. the sim speed + a margin).
 */
export function gaitTrack(g: Gait, x: number, z: number, yaw: number, dt: number, soft = 0, maxSpeed = 12): void {
  if (!(dt > 0)) return;
  let dist = g.ok ? Math.hypot(x - g.x, z - g.z) : 0;
  if (!Number.isFinite(dist) || dist > 3) dist = 0; // teleports, respawns
  let dy = g.ok ? yaw - g.yaw : 0;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  g.x = x;
  g.z = z;
  g.yaw = yaw;
  g.ok = Number.isFinite(x + z + yaw);
  gaitAdvance(g, dist, dy, dt, soft, maxSpeed);
}
/**
 * (gait) Advance by `dist` metres covered and `dYaw` turned in dt. The speed goes through a critically damped spring
 * (~0.25 s, sub-stepped: no frame-rate or network jitter, no overshoot, smooth starts and stops); its rate of change
 * is the acceleration. The turn rate and softness are low-passed (mouse jitter shouldn't rock the body).
 */
export function gaitAdvance(g: Gait, dist: number, dYaw: number, dt: number, soft = 0, maxSpeed = 12): void {
  if (!(dt > 0)) return;
  if (!Number.isFinite(dist) || dist < 0) dist = 0;
  const v = Math.min(maxSpeed, dist / dt);
  const n = Math.min(8, Math.ceil(dt / 0.017)),
    h = dt / n,
    w = 10;
  for (let i = 0; i < n; i++) {
    g.acc += (w * w * (v - g.speed) - 2 * w * g.acc) * h;
    g.speed += g.acc * h;
  }
  if (!(g.speed > 0)) g.speed = 0;
  if (!Number.isFinite(g.acc)) g.acc = 0;
  const tr = Number.isFinite(dYaw) ? dYaw / dt : 0;
  g.turn += ((Math.abs(tr) < 12 ? tr : 0) - g.turn) * (1 - Math.exp(-4 * dt));
  g.soft += ((Number.isFinite(soft) ? soft : 0) - g.soft) * (1 - Math.exp(-3 * dt));
  // (gait) the stride holds still in the air (the jump pose takes over) and picks up again on landing
  if (g.airT < 0) g.phase = (g.phase + stridePhase(dist, Math.max(0.3, g.speed), g.soft)) % (Math.PI * 200);
}
const LOCO = newPose();
const LOCO_OPTS: GaitOpts = { accel: 0, turn: 0, soft: 0 };
/** (gait) idle -> walk blend weight at a smoothed speed (0 below ~0.12 m/s, 1 above ~0.67) */
export function locoWeight(speed: number): number {
  return smooth(clamp01((speed - 0.12) / 0.55));
}
/**
 * (gait) Standing idle <-> walk <-> jog <-> run by the smoothed gait speed, with no pose snapping: idle below
 * ~0.12 m/s, the cycle above ~0.67 (walkPose itself fades its stride to a neutral stance at low speed), a smooth
 * blend in between. No allocation.
 */
export function locoPose(p: Pose, g: Gait, t: number, idleVariant: number, seed: number): Pose {
  const w = locoWeight(g.speed);
  if (w <= 0) return idlePose(p, t, idleVariant, seed);
  LOCO_OPTS.accel = g.acc;
  LOCO_OPTS.turn = g.turn;
  LOCO_OPTS.soft = g.soft;
  if (w >= 1) return walkPose(p, g.phase, g.speed, LOCO_OPTS);
  walkPose(LOCO, g.phase, g.speed, LOCO_OPTS);
  idlePose(p, t, idleVariant, seed);
  return mixPose(p, LOCO, w);
}

/**
 * (gait) Jump state from the sim: grounded flag, vertical speed (m/s) and the standing-jump anticipation (wind 0..1,
 * from PlayerState.jumpWind). Call every frame (any mode that can jump), then jumpPose after the locomotion pose.
 */
export function gaitAir(g: Gait, grounded: boolean, vy: number, dt: number, wind = 0): void {
  if (!(dt > 0)) return;
  if (!Number.isFinite(vy)) vy = 0;
  if (!grounded) {
    if (g.airT < 0) {
      // takeoff: the leg swinging forward leads the leap (left foot planted in the first half of the cycle)
      g.airT = 0;
      g.vy0 = Math.max(1.5, vy);
      const u = g.phase / (2 * Math.PI);
      g.lead = u - Math.floor(u) < 0.5 ? 1 : -1;
    } else g.airT += dt;
    g.vy = vy;
    g.air += (1 - g.air) * (1 - Math.exp(-24 * dt));
  } else {
    if (g.airT >= 0) {
      // touchdown: absorb by the impact speed (a standing hop ~0.55, a drop off a wall up to 1)
      g.land = clamp01((-g.vy - 0.8) / 5.5);
      g.landT = 0;
      g.airT = -1;
    }
    g.landT += dt;
    g.air += (0 - g.air) * (1 - Math.exp(-20 * dt));
  }
  g.wind += (clamp01(wind) - g.wind) * (1 - Math.exp(-35 * dt));
}
/** (gait) both legs fold to drop the pelvis d metres with the feet staying under the hips (crouch / absorb) */
function squat(p: Pose, d: number): void {
  if (d <= 0) return;
  const al = Math.acos(Math.max(0.3, (LEG - d) / LEG));
  p.hipL += al;
  p.hipR += al;
  p.kneeL += 2 * al;
  p.kneeR += 2 * al;
  p.crouch += d;
}
const JT = { hipL: 0, hipR: 0, kneeL: 0, kneeR: 0, footL: 0, footR: 0, shL: 0, shR: 0, elL: 0, elR: 0 };
/**
 * (gait) Jump overlay on the locomotion pose: anticipation crouch (standing jumps), takeoff extension (legs long, toes
 * pointed, arms swinging up), a compact tuck at the apex (standing) or a stride split led by the swing leg (running),
 * legs reaching down for the landing, then a landing absorb that settles back into the run / idle. Everything is
 * driven by the vertical speed and blended (no snapping). No allocation.
 */
export function jumpPose(p: Pose, g: Gait): void {
  // anticipation: sink, lean in, arms swing back
  const w = g.wind;
  if (w > 0.002) {
    squat(p, 0.15 * w);
    p.torsoPitch += 0.32 * w;
    p.headPitch -= 0.28 * w;
    p.shL += (-0.5 - p.shL) * w;
    p.shR += (-0.5 - p.shR) * w;
    p.elbowL += (0.35 - p.elbowL) * w;
    p.elbowR += (0.35 - p.elbowR) * w;
  }
  const a = g.air;
  if (a > 0.002) {
    const q = Math.max(-1.3, Math.min(1, g.vy / Math.max(1, g.vy0))); // 1 takeoff, 0 apex, <0 falling
    const up = Math.max(0, q),
      down = clamp01(-q);
    const tuck = smooth(clamp01(1 - Math.abs(q)));
    const r = smooth(clamp01((g.speed - 1) / 3)); // standing hop .. running leap
    const s = smooth(clamp01((1 - q) / 2)); // 0 takeoff .. 1 landing
    // standing: extend, tuck at the apex, reach down for the landing
    const hS = 0.08 + 0.8 * tuck + 0.3 * down,
      kS = 0.1 + 1.25 * tuck + 0.35 * down;
    const fS = -0.45 * up + 0.08 * down;
    // running: leading leg forward, trailing leg behind with the heel up; lead reaches for the ground, trail swings in
    const hLd = 0.75 - 0.3 * s,
      kLd = 0.7 - 0.45 * s,
      hTr = -0.3 + 0.45 * s,
      kTr = 1.05 - 0.2 * s;
    const right = g.lead > 0;
    JT.hipR = hS + ((right ? hLd : hTr) - hS) * r;
    JT.kneeR = kS + ((right ? kLd : kTr) - kS) * r;
    JT.hipL = hS + ((right ? hTr : hLd) - hS) * r;
    JT.kneeL = kS + ((right ? kTr : kLd) - kS) * r;
    JT.footR = fS + ((right ? 0.1 * s : -0.35) - fS) * r;
    JT.footL = fS + ((right ? -0.35 : 0.1 * s) - fS) * r;
    // arms: standing, up and forward at takeoff, forward at the apex, out for balance coming down; running, the arm
    // opposite the leading leg forward, bent elbows
    const shS = 1.0 * up + 0.55 * tuck + 0.35 * down;
    JT.shL = shS + ((right ? 0.65 : -0.35) - shS) * r;
    JT.shR = shS + ((right ? -0.35 : 0.65) - shS) * r;
    JT.elL = 0.45 + 0.75 * r;
    JT.elR = 0.45 + 0.75 * r;
    const pelY = 0.09 * g.lead * r;
    const mix = (x: number, y: number) => x + (y - x) * a;
    p.hipL = mix(p.hipL, JT.hipL);
    p.hipR = mix(p.hipR, JT.hipR);
    p.kneeL = mix(p.kneeL, JT.kneeL);
    p.kneeR = mix(p.kneeR, JT.kneeR);
    p.footL = mix(p.footL, JT.footL);
    p.footR = mix(p.footR, JT.footR);
    p.shL = mix(p.shL, JT.shL);
    p.shR = mix(p.shR, JT.shR);
    p.elbowL = mix(p.elbowL, JT.elL);
    p.elbowR = mix(p.elbowR, JT.elR);
    p.armOutL = mix(p.armOutL, 0.22 + 0.25 * down * (1 - r));
    p.armOutR = mix(p.armOutR, 0.22 + 0.25 * down * (1 - r));
    p.twistL = mix(p.twistL, 0.15);
    p.twistR = mix(p.twistR, 0.15);
    p.legOutL = mix(p.legOutL, 0.06);
    p.legOutR = mix(p.legOutR, 0.06);
    p.crouch = mix(p.crouch, 0);
    p.rootPitch = mix(p.rootPitch, -0.05 * r);
    p.footPitch = -p.rootPitch;
    p.rootRoll = mix(p.rootRoll, 0);
    p.torsoPitch = mix(p.torsoPitch, 0.04 + 0.12 * tuck * (1 - r) + 0.1 * r);
    p.pelvisYaw = mix(p.pelvisYaw, pelY);
    p.torsoYaw = mix(p.torsoYaw, -1.8 * pelY);
    p.skiYawL = p.skiYawR = mix(p.skiYawL, -pelY);
    p.headYaw = mix(p.headYaw, 0.8 * 0.8 * pelY);
    p.headPitch = mix(p.headPitch, 0.06 - p.torsoPitch + 0.1 * down);
  }
  // landing absorb: knees soak it up (less when running on: the stride takes it), arms forward for balance
  if (g.airT < 0 && g.landT < 0.9 && g.land > 0.01) {
    const env = g.land * Math.min(1, g.landT / 0.06) * Math.exp(-Math.max(0, g.landT - 0.06) * 8);
    const c = env * (1 - 0.6 * smooth(clamp01((g.speed - 1) / 3)));
    squat(p, 0.15 * c);
    p.torsoPitch += 0.28 * c;
    p.headPitch -= 0.2 * c;
    p.shL += 0.35 * c;
    p.shR += 0.35 * c;
    p.armOutL += 0.15 * c;
    p.armOutR += 0.15 * c;
  }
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
