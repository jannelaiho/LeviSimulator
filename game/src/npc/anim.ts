/** Procedural animation: fills a Pose for common activities. Shared by NPCs and the player avatar. */
import { resetPose, type Pose } from "./rig";

/**
 * Walk / run cycle. phase in radians (one stride = 2*PI), speed in m/s.
 * Leaves the body upright; callers add drunk sway etc. on top.
 */
export function walkPose(p: Pose, phase: number, speed: number): Pose {
  resetPose(p);
  const run = Math.max(0, Math.min(1, (speed - 2.2) / 1.8));
  const amp = Math.min(1, speed / 1.4) * (0.42 + 0.33 * run);
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  p.hipL = s * amp;
  p.hipR = -s * amp;
  const k0 = 0.08 + 0.25 * run;
  const kA = (0.7 + 0.9 * run) * Math.min(1, speed / 1.2);
  p.kneeL = k0 + kA * Math.max(0, c) * Math.max(0, c + 0.3);
  p.kneeR = k0 + kA * Math.max(0, -c) * Math.max(0, -c + 0.3);
  p.shL = -s * amp * (0.75 + 0.3 * run);
  p.shR = s * amp * (0.75 + 0.3 * run);
  p.elbowL = 0.25 + 1.1 * run + Math.max(0, p.shL) * 0.6;
  p.elbowR = 0.25 + 1.1 * run + Math.max(0, p.shR) * 0.6;
  p.armOutL = p.armOutR = 0.14;
  p.torsoPitch = 0.04 + 0.2 * run;
  p.torsoYaw = -s * 0.08 * amp;
  p.pelvisYaw = s * 0.06 * amp;
  p.crouch = -Math.cos(phase * 2) * (0.012 + 0.03 * run) + 0.02 + 0.05 * run;
  p.headPitch = -0.02 - 0.12 * run;
  return p;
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
