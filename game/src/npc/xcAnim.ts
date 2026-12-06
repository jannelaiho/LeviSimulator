/**
 * (xc) Cross-country skiing poses: diagonal stride, double-pole, V-skate, herringbone, tuck, snowplough, glide and
 * deep-snow wading, blended by technique weight. Shared by the player avatar, remote players and NPC XC skiers
 * (one XcAnim per character). Legs are solved by 2-bone IK from the boot toe (the XC binding pivot: the heel lifts
 * off a flat ski in the kick), planted poles by solving the pole angle so the tip meets the snow.
 *
 * Sagittal body frame used below: f = metres forward of the hip, y = metres above the snow. No allocations.
 */
import { HIP_H, newPose, resetPose, type Pose } from "./rig";
import { mixPose } from "./anim";

const TH = 0.42,
  SH = 0.42,
  LEG = TH + SH;
const UARM = 0.29,
  FARM = 0.29; // forearm to the pole grip
const SHOULDER_UP = 0.48,
  TORSO_BASE = 0.05;
/** XC pole: grip to tip (rig poleGeo 1.12 m scaled by XC_POLE 1.33) */
const POLE = 1.45;
/** boot toe (binding pivot) relative to the ankle on a flat foot: 0.16 ahead, 0.1 below; toe point 0.028 above the snow */
const TOE_F = 0.16,
  TOE_D = 0.1,
  TOE_Y = 0.028;
const ROOT_Y = 0.03;

export const XC_TECHS = 8;
export interface XcAnim {
  /** smoothed technique weights */
  w: Float32Array;
  /** own phase integrator (remotes / NPCs) */
  phase: number;
}
export function newXcAnim(): XcAnim {
  const w = new Float32Array(XC_TECHS);
  w[0] = 1;
  return { w, phase: 0 };
}

export interface XcPoseIn {
  tech: number;
  /** 0..1 cycle phase (stride / skate / herringbone: two strokes, double-pole one) */
  phase: number;
  /** turn lean (+ left) */
  lean: number;
  slopePitch: number;
  speed: number;
  time: number;
  seed: number;
  /** 0..1 sunk into deep snow */
  sink: number;
  /** effort / fatigue 0..1 (heavier breathing, lower body) */
  tired: number;
}

const smooth = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------- kinematics helpers
let hipY = 0.85;
/** pelvis height above the snow for the pose so far */
function setHip(p: Pose): void {
  hipY = HIP_H - p.crouch + p.rootY;
}
const IK = { hip: 0, knee: 0 };
/** (xc) height of the groomed ribbon the skis ride on (world/xcTracks.ts draws it at +0.1 m) */
const TRACK_RIDE = 0.085;
function legIK(fx: number, dy: number): void {
  // ankle at fx forward, dy below the hip
  let d = Math.hypot(fx, dy);
  const max = LEG * 0.998;
  if (d > max) {
    fx *= max / d;
    dy *= max / d;
    d = max;
  }
  d = Math.max(0.2, d);
  const cK = (TH * TH + SH * SH - d * d) / (2 * TH * SH);
  const cH = (TH * TH + d * d - SH * SH) / (2 * TH * d);
  IK.knee = Math.PI - Math.acos(clamp(cK, -1, 1));
  IK.hip = Math.atan2(fx, dy) + Math.acos(clamp(cH, -1, 1));
}
/**
 * One leg from its boot toe: toe `tf` m forward of the hip, ski `lift` m off the snow, heel lifted by `heel` rad
 * (toe stays on the ski), leg abducted by `out` rad (skating: the side reach shortens the vertical one).
 */
function leg(p: Pose, left: boolean, tf: number, lift: number, heel: number, out: number, skiPitch: number): void {
  const c = Math.cos(heel),
    s = Math.sin(heel);
  const ax = tf - TOE_F * c + TOE_D * s;
  const ay = TOE_Y + lift + TOE_F * s + TOE_D * c;
  const dy = (hipY - ay) / Math.max(0.6, Math.cos(out));
  legIK(ax, dy);
  if (left) {
    p.hipL = IK.hip;
    p.kneeL = IK.knee;
    p.footL = -heel;
    p.legOutL = out;
    p.xcSkiL = skiPitch;
  } else {
    p.hipR = IK.hip;
    p.kneeR = IK.knee;
    p.footR = -heel;
    p.legOutR = out;
    p.xcSkiR = skiPitch;
  }
}
/** Hand height above the snow (grip) for the arm angles set so far. */
function handY(p: Pose, sh: number, elbow: number): number {
  const tp = p.torsoPitch;
  const sy = hipY + TORSO_BASE + SHOULDER_UP * Math.cos(tp);
  const au = sh - tp,
    af = au + elbow;
  return sy - UARM * Math.cos(au) - FARM * Math.cos(af);
}
/**
 * Pole angle (relative to the forearm): planted (plant = 1) the tip meets the snow behind the hand; free (plant = 0)
 * the pole swings `lift` rad further back than that, tip off the snow (never through it).
 */
function plantPole(p: Pose, sh: number, elbow: number, plant: number, lift: number): number {
  const af = sh - p.torsoPitch + elbow;
  const hy = handY(p, sh, elbow);
  // tip behind the hand: on the snow when planted; free = the basket trails just above the snow, lifted a
  // little more by `lift` (never swung up to horizontal)
  const clr = 0.02 + Math.min(0.35, Math.max(0, lift) * 0.5) * (1 - plant);
  return -Math.acos(clamp((hy - clr) / POLE, -1, 1)) - af;
}
function arm(p: Pose, left: boolean, sh: number, elbow: number, out: number, plant: number, lift: number): void {
  const pole = plantPole(p, sh, elbow, plant, lift);
  if (left) {
    p.shL = sh;
    p.elbowL = elbow;
    p.armOutL = out;
    p.poleL = pole;
  } else {
    p.shR = sh;
    p.elbowR = elbow;
    p.armOutR = out;
    p.poleR = pole;
  }
}
function base(p: Pose, a: XcPoseIn): void {
  resetPose(p);
  p.skis = 1;
  p.poles = true;
  p.xc = true;
  p.rootY = ROOT_Y - 0.05 * a.sink; // (deepski) was 0.22: on top of the world sink it buried the skis; skis float, a few cm
  p.footPitch = a.slopePitch;
  p.headPitch = -0.2;
}

// ---------------------------------------------------------------- techniques
/** Diagonal stride. Half-phase h 0..2 per leg: kick 0..0.35, recovery ..1, glide ..2. */
function strideLeg(p: Pose, left: boolean, h: number, deep: number): void {
  const back = -0.5 + 0.2 * deep;
  let tf: number,
    lift = 0,
    heel = 0,
    ski = 0;
  if (h < 0.35) {
    const k = h / 0.35;
    tf = lerp(0.12, back, smooth(k));
    heel = 0.75 * Math.pow(k, 1.5) * (1 - 0.5 * deep);
  } else if (h < 1) {
    const r = (h - 0.35) / 0.65;
    tf = lerp(back, 0.5 - 0.15 * deep, smooth(r));
    heel = 0.75 * (1 - 0.5 * deep) * (1 - smooth(r * 2.2));
    lift = (0.06 + 0.2 * deep) * Math.sin(Math.PI * r);
    ski = 0.12 * Math.sin(Math.PI * r) * (1 - deep) - 0.15 * deep * Math.sin(Math.PI * r);
  } else {
    tf = lerp(0.5 - 0.15 * deep, 0.12, h - 1);
  }
  leg(p, left, tf, lift, heel, 0.04, ski);
}
/** Diagonal-stride arm: plants with the same side's kick, pushes past the hip, swings forward relaxed. */
function strideArm(p: Pose, left: boolean, h: number): void {
  if (h < 0.8) {
    const u = h / 0.8;
    const sh = lerp(0.95, -0.55, smooth(u));
    const el = lerp(0.55, 0.12, u);
    arm(p, left, sh, el, 0.12, u < 0.85 ? 1 : 1 - (u - 0.85) / 0.15, 0.35);
  } else {
    const r = (h - 0.8) / 1.2;
    const sh = lerp(-0.55, 0.95, smooth(r));
    const el = lerp(0.12, 0.55, r) + 0.2 * Math.sin(Math.PI * r);
    // the pole trails behind the hand, then swings down to the next plant
    arm(p, left, sh, el, 0.12, smooth((r - 0.8) / 0.2), 0.35 + 0.25 * Math.sin(Math.PI * r));
  }
}
function stride(p: Pose, a: XcPoseIn, deep: number): void {
  base(p, a);
  const ph = a.phase % 1;
  const hR = ph * 2,
    hL = (ph * 2 + 1) % 2;
  p.crouch = 0.14 + 0.03 * Math.cos(ph * Math.PI * 4) + 0.06 * deep + 0.04 * a.tired;
  p.torsoPitch = 0.5 + 0.05 * Math.sin(ph * Math.PI * 4 + 1) + 0.1 * deep + 0.06 * a.tired;
  setHip(p);
  strideLeg(p, false, hR, deep);
  strideLeg(p, true, hL, deep);
  strideArm(p, false, hR);
  strideArm(p, true, hL);
  // hips and shoulders counter-rotate with the stride
  const sw = Math.sin(ph * Math.PI * 2);
  p.pelvisYaw = 0.12 * sw;
  p.torsoYaw = -0.18 * sw;
  p.rootRoll += 0.04 * sw;
  p.headYaw = 0.12 * sw;
}
/** Double-pole stroke u 0..1: reach up, crunch down onto the poles, push through, swing back up. */
function dpoleArms(p: Pose, u: number, outK = 1): void {
  let sh: number,
    el: number,
    plant: number,
    free = 0.3;
  if (u < 0.18) {
    const k = smooth(u / 0.18);
    sh = lerp(0.9, 1.3, k);
    el = 0.6;
    plant = smooth((u - 0.1) / 0.08);
  } else if (u < 0.6) {
    const k = smooth((u - 0.18) / 0.42);
    sh = lerp(1.3, -0.15, k);
    el = lerp(0.6, 0.12, k);
    plant = u < 0.55 ? 1 : 1 - (u - 0.55) / 0.05;
  } else if (u < 0.75) {
    const k = smooth((u - 0.6) / 0.15);
    sh = lerp(-0.15, -0.6, k);
    el = 0.12;
    plant = 0;
    free = 0.3 + 0.4 * k;
  } else {
    const k = smooth((u - 0.75) / 0.25);
    sh = lerp(-0.6, 0.9, k);
    el = lerp(0.12, 0.6, k);
    plant = 0;
    free = lerp(0.7, 0.3, k);
  }
  arm(p, true, sh, el, 0.18 * outK, plant, free);
  arm(p, false, sh, el, 0.18 * outK, plant, free);
}
function dpole(p: Pose, a: XcPoseIn): void {
  base(p, a);
  const u = a.phase % 1;
  // body: tall at the plant, folding at the hips through the push, rising again
  const crunch = u < 0.18 ? 0 : u < 0.6 ? smooth((u - 0.18) / 0.42) : 1 - smooth((u - 0.6) / 0.4);
  p.crouch = 0.05 + 0.13 * crunch;
  p.torsoPitch = 0.22 + 0.8 * crunch;
  p.headPitch = -0.2 - 0.45 * crunch;
  setHip(p);
  const heel = u < 0.18 ? 0.18 * Math.sin((u / 0.18) * Math.PI) : 0; // up on the toes into the plant
  leg(p, true, 0.06 - 0.08 * crunch, 0, heel, 0.05, 0);
  leg(p, false, 0.06 - 0.08 * crunch, 0, heel, 0.05, 0);
  dpoleArms(p, u);
}
/** V-skate (V2: a double-pole with every stroke). Half-phase h 0..2 per leg: push out 0..0.45, recover ..1, glide ..2. */
function skateLeg(p: Pose, left: boolean, h: number, roll: number): void {
  let tf: number,
    lift = 0,
    out: number,
    heel = 0;
  if (h < 0.45) {
    const k = smooth(h / 0.45);
    tf = lerp(0.12, -0.18, k);
    out = lerp(0.1, 0.5, k);
    heel = 0.15 * k;
  } else if (h < 1) {
    const r = (h - 0.45) / 0.55;
    tf = lerp(-0.18, 0.18, smooth(r));
    out = lerp(0.5, 0.12, smooth(r));
    lift = 0.09 * Math.sin(Math.PI * r);
  } else {
    tf = lerp(0.18, 0.12, h - 1);
    out = 0.1;
  }
  // the body rolls over the gliding ski (pivot between the feet): keep the pushing edge on the snow
  const side = left ? 1 : -1;
  lift -= side * roll * (0.1 + 0.8 * Math.sin(out));
  leg(p, left, tf, lift, heel, out, 0);
}
function skate(p: Pose, a: XcPoseIn): void {
  base(p, a);
  const ph = a.phase % 1;
  const hR = ph * 2,
    hL = (ph * 2 + 1) % 2;
  p.crouch = 0.13 + 0.04 * Math.cos(ph * Math.PI * 4) + 0.04 * a.tired;
  p.torsoPitch = 0.42 + 0.12 * Math.max(0, Math.sin(ph * Math.PI * 4 - 0.6));
  setHip(p);
  // weight over the gliding ski (left while the right pushes)
  const side = Math.sin(ph * Math.PI * 2);
  const roll = 0.08 * side;
  skateLeg(p, false, hR, roll);
  skateLeg(p, true, hL, roll);
  p.skiYawL = 0.3;
  p.skiYawR = -0.3;
  p.rootRoll += roll;
  p.torsoRoll = -0.05 * side;
  p.pelvisYaw = 0.22 * side;
  p.torsoYaw = 0.1 * side;
  p.headYaw = -0.15 * side;
  dpoleArms(p, (ph * 2) % 1, 1.4);
}
/** Herringbone: skis in a wide V, short alternating steps, poles planted behind. */
function herring(p: Pose, a: XcPoseIn): void {
  base(p, a);
  const ph = a.phase % 1;
  p.crouch = 0.12;
  p.torsoPitch = 0.48 + 0.04 * Math.sin(ph * Math.PI * 4);
  p.headPitch = -0.4;
  setHip(p);
  for (const left of [true, false]) {
    const h = left ? (ph * 2 + 1) % 2 : ph * 2;
    const step = h < 1;
    const k = step ? smooth(h) : h - 1;
    const tf = step ? lerp(-0.12, 0.2, k) : lerp(0.2, -0.12, k);
    const lift = step ? 0.13 * Math.sin(Math.PI * h) : 0;
    leg(p, left, tf, lift, 0, 0.2, step ? -0.1 * Math.sin(Math.PI * h) : 0);
    // the arm on the standing side pushes: pole planted behind
    const sh = step ? lerp(0.55, 0.1, k) : lerp(0.1, 0.55, smooth(k));
    arm(p, left, step ? -0.05 + 0.6 * k : 0.55 - 0.6 * k, 0.45, 0.32, step ? 0.3 : 1, 0.3);
    void sh;
  }
  p.skiYawL = 0.6;
  p.skiYawR = -0.6;
  p.rootRoll += 0.06 * Math.sin(ph * Math.PI * 2);
}
function tuck(p: Pose, a: XcPoseIn): void {
  base(p, a);
  p.crouch = 0.3;
  p.torsoPitch = 1.12;
  p.headPitch = -0.95;
  setHip(p);
  leg(p, true, 0.1, 0, 0, 0.05, 0);
  leg(p, false, 0.1, 0, 0, 0.05, 0);
  // fists in front of the face, poles tucked under the arms pointing back
  for (const left of [true, false]) {
    arm(p, left, 0.95, 1.65, 0.12, 1, 0);
    if (left) p.poleL = -Math.PI / 2 - (0.95 - 1.12 + 1.65);
    else p.poleR = -Math.PI / 2 - (0.95 - 1.12 + 1.65);
  }
  p.headYaw = 0.03 * Math.sin(a.time * 1.3 + a.seed);
}
function plough(p: Pose, a: XcPoseIn): void {
  base(p, a);
  p.crouch = 0.13;
  p.torsoPitch = 0.3;
  setHip(p);
  leg(p, true, 0.12, 0, 0, 0.3, 0);
  leg(p, false, 0.12, 0, 0, 0.3, 0);
  p.kneeL += 0.12;
  p.kneeR += 0.12;
  p.skiYawL = -0.2;
  p.skiYawR = 0.2;
  // arms out for balance, poles trailing
  arm(p, true, 0.35, 0.45, 0.3, 0, 0.25);
  arm(p, false, 0.35, 0.45, 0.3, 0, 0.25);
  p.expr = a.speed > 6 ? 1 : 0;
}
function glide(p: Pose, a: XcPoseIn): void {
  base(p, a);
  const br = Math.sin(a.time * (1.6 + 2 * a.tired) + a.seed) * (0.015 + 0.03 * a.tired); // breathing
  p.crouch = 0.06 + br + 0.05 * a.tired;
  p.torsoPitch = 0.2 + 0.25 * a.tired;
  setHip(p);
  leg(p, true, 0.1, 0, 0, 0.05, 0);
  leg(p, false, 0.1, 0, 0, 0.05, 0);
  // resting on the poles: tips beside the boots
  arm(p, true, 0.3 + 0.2 * a.tired, 0.4, 0.2, 1, 0);
  arm(p, false, 0.3 + 0.2 * a.tired, 0.4, 0.2, 1, 0);
  p.headPitch = -0.1 + 0.25 * a.tired;
}

const SCR = [newPose(), newPose()];
/** Fill `out` with the blended XC pose for this frame. `dt` advances the technique blend (0 = no blend change). */
export function xcPose(out: Pose, an: XcAnim, a: XcPoseIn, dt: number): Pose {
  const w = an.w;
  const k = dt > 0 ? 1 - Math.exp(-dt * 7) : 0;
  let sum = 0;
  for (let i = 0; i < XC_TECHS; i++) {
    w[i] += ((i === a.tech ? 1 : 0) - w[i]) * k;
    if (w[i] < 0.02) w[i] = 0;
    sum += w[i];
  }
  if (sum <= 0) w[a.tech] = sum = 1;
  // blend the techniques in weight order: out = first, then mix the others in
  let acc = 0;
  let first = true;
  for (let i = 0; i < XC_TECHS; i++) {
    if (w[i] <= 0) continue;
    const t = first ? out : SCR[0];
    techPose(t, i, a);
    acc += w[i];
    if (!first) mixPose(out, t, w[i] / acc);
    first = false;
  }
  out.xc = true;
  out.skis = 1;
  out.poles = true;
  // turn lean
  out.rootRoll += a.lean;
  out.torsoRoll += -a.lean * 0.4;
  // (xc) the groomed corridor is a ribbon drawn 0.1 m above the terrain (world/xcTracks.ts LIFT): ride on it
  // (skis a touch into the grooves), fading out as you sink into the deep snow off the trail
  out.rootY += TRACK_RIDE * Math.max(0, 1 - a.sink * 3);
  return out;
}
function techPose(p: Pose, tech: number, a: XcPoseIn): void {
  switch (tech) {
    case 1:
      return stride(p, a, 0);
    case 2:
      return dpole(p, a);
    case 3:
      return skate(p, a);
    case 4:
      return herring(p, a);
    case 5:
      return tuck(p, a);
    case 6:
      return plough(p, a);
    case 7:
      return stride(p, a, 1);
    default:
      return glide(p, a);
  }
}

/** Advance a free-running phase (remotes / NPCs): `period` s per stroke (half a stride cycle, a whole pole cycle). */
export function xcAdvance(an: XcAnim, tech: number, period: number, dt: number): number {
  const per = Math.max(0.35, period);
  const rate = tech === 2 ? 1 / per : tech === 1 || tech === 3 || tech === 4 || tech === 7 ? 0.5 / per : 0;
  an.phase = (an.phase + rate * dt) % 1;
  return an.phase;
}
