/**
 * (fight2) Fight poses shared by the local avatar (src/player/avatar.ts), remote players (src/net/remotes.ts,
 * src/interiors) and NPCs (src/npc/fight.ts). They write joint targets onto a Pose that already holds the
 * stand / walk pose; the caller smooths towards it. The hit sweep (src/combat/hit.ts) runs the same functions,
 * so a fist or a boot connects where it is drawn.
 *
 * Conventions (src/npc/rig.ts): sh+ = arm forward/up, elbow+ = bent, hip+ = thigh forward, knee+ = bent,
 * torsoYaw+ = right shoulder forward (left one back; measured with the limb sweep, src/combat/hit.ts), torsoPitch+ = leaning forward, rootPitch+ = falling backwards, headPitch+ = down.
 */
import type { Pose } from "../npc/rig";
import { MOVES, type MoveId, type Zone } from "./moves";

const ease = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/** 0..1 wind-up progress, 0..1 strike (fast), 0..1 recovery for time t into move m */
function phases(m: MoveId, t: number, slow = 1): { w: number; s: number; r: number } {
  const d = MOVES[m];
  const hitAt = d.hitAt * slow,
    dur = d.dur * slow;
  const strikeStart = hitAt - Math.min(hitAt * 0.45, 0.09 * slow);
  const w = ease(t / Math.max(1e-3, strikeStart));
  const s = ease((t - strikeStart) / Math.max(1e-3, hitAt - strikeStart));
  const r = ease((t - hitAt - d.post * slow) / Math.max(1e-3, dur - hitAt - d.post * slow));
  return { w, s, r };
}

/** Guard arms (fists by the chin). k 0..1. */
export function guardArms(p: Pose, k: number): void {
  p.shL += (1.35 - p.shL) * k;
  p.elbowL += (2.35 - p.elbowL) * k;
  p.armOutL += (0.12 - p.armOutL) * k;
  p.shR += (1.3 - p.shR) * k;
  p.elbowR += (2.4 - p.elbowR) * k;
  p.armOutR += (0.12 - p.armOutR) * k;
  p.twistL = (p.twistL ?? 0) + 0.3 * k;
  p.twistR = (p.twistR ?? 0) + 0.3 * k;
  p.headPitch += 0.18 * k;
  p.torsoPitch += 0.12 * k;
  p.crouch = Math.max(p.crouch, 0.06 * k);
}

/** Boxing stance under a swing: left foot a little forward, knees soft. */
function stance(p: Pose, k: number): void {
  p.hipL += (0.22 - p.hipL) * k;
  p.kneeL += (0.25 - p.kneeL) * k;
  p.hipR += (-0.12 - p.hipR) * k;
  p.kneeR += (0.2 - p.kneeR) * k;
  p.crouch = Math.max(p.crouch, 0.05 * k);
}

/**
 * The pose of move m, t seconds in. slow = the attacker's time stretch (drink, tiredness); miss = it found nothing
 * (haymakers / kicks overbalance). Returns the smoothing rate the caller should use.
 */
export function movePose(p: Pose, m: MoveId, t: number, slow = 1, miss = false): number {
  const { w, s, r } = phases(m, t, slow);
  const ext = s * (1 - r); // how far out the limb is
  const back = w * (1 - s); // wound back
  p.expr = 1;
  switch (m) {
    case "jab":
    case "cross":
    case "hook": {
      stance(p, 1 - r * 0.5);
      // the other hand stays up
      const L = m !== "cross";
      if (L) {
        p.shR = 1.3;
        p.elbowR = 2.4;
        p.armOutR = 0.12;
      } else {
        p.shL = 1.35;
        p.elbowL = 2.35;
        p.armOutL = 0.12;
      }
      const sg = L ? -1 : 1; // torso turns the punching shoulder forward
      if (m === "hook") {
        // elbow out, arm bent ~90°, swung round across
        const sh = 1.25 + 0.3 * back,
          out = 0.95 - 0.5 * ext + 0.3 * back,
          el = 1.55 - 0.2 * ext;
        if (L) {
          p.shL = sh;
          p.armOutL = out;
          p.elbowL = el;
          p.twistL = 0.6 * ext;
        } else {
          p.shR = sh;
          p.armOutR = out;
          p.elbowR = el;
          p.twistR = 0.6 * ext;
        }
        p.torsoYaw = sg * (-0.55 * back + 0.75 * ext);
        p.pelvisYaw = sg * 0.25 * ext;
      } else {
        // the fist travels on the centre line: the arm angles in as the shoulder comes round
        const sh = 1.3 + 0.27 * ext - 0.2 * back,
          el = 2.3 - 2.18 * ext + 0.1 * back,
          out = 0.12 - 0.22 * ext;
        if (L) {
          p.shL = sh;
          p.elbowL = el;
          p.armOutL = out;
        } else {
          p.shR = sh;
          p.elbowR = el;
          p.armOutR = out;
        }
        p.torsoYaw = sg * (-0.2 * back + (m === "cross" ? 0.55 : 0.3) * ext);
        p.hipL += 0.15 * ext;
        p.kneeR += 0.15 * ext; // weight onto the front foot
      }
      p.torsoPitch += 0.2 * ext;
      p.headPitch += 0.12;
      return m === "jab" ? 38 : 32;
    }
    case "haymaker": {
      stance(p, 1);
      p.shL = 1.1;
      p.elbowL = 2.0;
      p.armOutL = 0.2;
      if (s <= 0) {
        // big telegraphed wind-up: arm way back, lean back
        p.shR = -0.4 - 0.4 * w;
        p.elbowR = 1.2;
        p.armOutR = 1.3;
        p.torsoYaw = -0.8 * w;
        p.torsoPitch -= 0.15 * w;
        p.kneeL += 0.25;
        p.kneeR += 0.25;
      } else {
        const k = 1 - r;
        // a wide looping swing: the fist comes round from the right and crosses the centre line at impact
        p.shR = -0.8 + 2.45 * s;
        p.elbowR = 0.35 + 0.4 * (1 - s);
        p.armOutR = 1.3 - 1.2 * s + 0.15 * r;
        p.torsoYaw = -0.8 + 1.5 * s + 0.25 * r;
        p.torsoPitch += 0.3 * s * k;
        p.hipL += 0.2 * s;
        p.kneeL += 0.15 * s;
        if (miss) p.rootRoll += 0.35 * Math.sin(Math.min(1, r * 1.5) * Math.PI);
      }
      return 26;
    }
    case "shove": {
      stance(p, 1);
      if (s <= 0) {
        p.shL = p.shR = 1.0;
        p.elbowL = p.elbowR = 1.9;
        p.armOutL = p.armOutR = 0.25;
        p.torsoPitch -= 0.05;
      } else {
        const k = ext;
        p.shL = p.shR = 1.0 + 0.5 * k;
        p.elbowL = p.elbowR = 1.9 - 1.7 * k;
        p.armOutL = p.armOutR = 0.12;
        p.torsoPitch += 0.3 * k;
        p.hipL += 0.4 * k;
        p.kneeL += 0.3 * k;
      }
      return 30;
    }
    case "lowkick": {
      // a low round kick to the thigh: hips turn, the right shin swings across low
      guardArms(p, 0.8);
      p.hipL = 0.05;
      p.kneeL = 0.3;
      p.hipR = -0.35 * back + 0.85 * ext;
      p.kneeR = 0.9 * back + 0.25 * ext + 0.2 * (1 - ext);
      p.legOutR = 0.08 * ext;
      p.pelvisYaw = 0.5 * ext - 0.2 * back;
      p.torsoYaw = -0.45 * ext;
      p.torsoRoll = -0.12 * ext;
      p.footR = -0.4 * ext;
      if (miss) p.rootRoll -= 0.2 * Math.sin(Math.min(1, r * 1.4) * Math.PI);
      return 30;
    }
    case "pushkick": {
      // chamber the knee high, then drive the sole straight out; lean back to keep balance
      guardArms(p, 0.7);
      p.hipL = 0.05;
      p.kneeL = 0.35 + 0.1 * ext;
      const chamber = w * (1 - s * 0.6);
      p.hipR = 1.25 * chamber + 1.45 * ext;
      p.kneeR = 1.95 * chamber * (1 - s) + 0.15 * ext + 0.3 * r;
      if (ext > 0.05) {
        p.hipR = Math.max(p.hipR, 1.1 + 0.35 * ext);
        p.kneeR = Math.min(p.kneeR + 0.2 * (1 - ext), 1.9);
      }
      p.torsoPitch -= 0.35 * (chamber + ext) * 0.7;
      p.footR = 0.5 * ext;
      p.shL += 0.15;
      p.armOutL += 0.3 * ext;
      p.armOutR += 0.3 * ext;
      if (miss) p.rootPitch -= 0.12 * Math.sin(Math.min(1, r * 1.3) * Math.PI); // falls into the empty space
      return 26;
    }
    case "dropkick": {
      // a leap: body goes flat in the air, both feet out in front, then gravity
      const air = Math.min(1, w + s);
      p.rootY = 0.55 * Math.sin(Math.min(1, t / (MOVES.dropkick.hitAt * slow * 1.6)) * Math.PI);
      p.rootPitch = 0.6 * air;
      p.hipL = p.hipR = 0.5 + 1.05 * air;
      p.kneeL = p.kneeR = 1.4 * (1 - s) * w + 0.08;
      p.legOutL = p.legOutR = 0.05;
      p.shL = p.shR = 0.6 + 1.6 * air;
      p.armOutL = p.armOutR = 0.7 * air;
      p.elbowL = p.elbowR = 0.4;
      p.torsoPitch += 0.3 * air;
      p.headPitch += 0.5 * air;
      p.footL = p.footR = 0.4 * ext;
      return 24;
    }
    case "stomp": {
      // a prod with the boot at somebody on the ground: knee up, look down, push the sole down and away
      guardArms(p, 0.4);
      p.headPitch += 0.55;
      p.torsoPitch += 0.2;
      p.hipL = -0.05;
      p.kneeL = 0.25;
      p.hipR = 1.0 * back + 0.55 * ext;
      p.kneeR = 1.4 * back + 0.25 * ext;
      p.footR = 0.3 * ext;
      return 26;
    }
  }
  return 26;
}

/** Dodge / step back: a quick lean away, weight on the back foot (k 0..1 envelope, side -1 left .. 1 right, 0 = back). */
export function dodgePose(p: Pose, k: number, side: number): void {
  guardArms(p, 0.8 * k);
  p.torsoPitch -= 0.28 * k * (1 - Math.abs(side));
  p.torsoRoll += -0.35 * side * k;
  p.headPitch -= 0.15 * k;
  p.hipL += 0.3 * k;
  p.kneeR += 0.45 * k;
  p.kneeL += 0.15 * k;
  p.crouch = Math.max(p.crouch, 0.1 * k);
}

/**
 * Hit reaction overlay, k = strength envelope 0..1 (fades), side = which way the blow came from (-1 left .. 1
 * right, as seen by the victim). Head: snaps back / away; body: folds over; leg: the knee buckles.
 */
export function reactPose(p: Pose, zone: Zone, k: number, side = 0): void {
  if (k <= 0) return;
  p.expr = 1;
  if (zone === "head") {
    p.headPitch -= 0.5 * k;
    p.headYaw += 0.55 * side * k;
    p.torsoPitch -= 0.22 * k;
    p.rootPitch += 0.12 * k;
    p.torsoRoll += 0.15 * side * k;
    p.shL += 0.5 * k;
    p.shR += 0.4 * k;
    p.armOutL += 0.35 * k;
    p.armOutR += 0.35 * k;
    p.hipR -= 0.3 * k;
    p.kneeR += 0.25 * k;
  } else if (zone === "body") {
    p.torsoPitch += 0.55 * k;
    p.headPitch += 0.35 * k;
    p.crouch = Math.max(p.crouch, 0.14 * k);
    p.hipL += 0.35 * k;
    p.hipR += 0.35 * k;
    p.kneeL += 0.4 * k;
    p.kneeR += 0.4 * k;
    p.shL += 0.45 * k;
    p.shR += 0.45 * k;
    p.elbowL += 0.9 * k;
    p.elbowR += 0.9 * k;
    p.armOutL -= 0.1 * k;
    p.armOutR -= 0.1 * k;
  } else {
    // the kicked leg buckles (right as default; side < 0 = left)
    const L = side < 0;
    if (L) {
      p.kneeL += 1.0 * k;
      p.hipL += 0.25 * k;
    } else {
      p.kneeR += 1.0 * k;
      p.hipR += 0.25 * k;
    }
    p.crouch = Math.max(p.crouch, 0.18 * k);
    p.rootRoll += (L ? 0.18 : -0.18) * k;
    p.torsoRoll += (L ? -0.2 : 0.2) * k;
    p.armOutL += 0.6 * k;
    p.armOutR += 0.6 * k;
    p.shL += 0.3 * k;
    p.shR += 0.3 * k;
  }
}

/** Groggy: rubber knees, head lolling (k 0..1). */
export function groggyPose(p: Pose, k: number, time: number): void {
  if (k <= 0) return;
  p.headPitch += (0.15 + 0.15 * Math.sin(time * 2.1)) * k;
  p.headYaw += 0.25 * Math.sin(time * 1.3) * k;
  p.rootRoll += 0.08 * Math.sin(time * 1.7) * k;
  p.torsoRoll += 0.1 * Math.sin(time * 1.7 + 1) * k;
  p.kneeL += 0.2 * k;
  p.kneeR += 0.2 * k;
  p.crouch = Math.max(p.crouch, 0.08 * k);
  p.armOutL += 0.15 * k;
  p.armOutR += 0.15 * k;
  p.shL -= 0.1 * k;
  p.shR -= 0.1 * k;
}
