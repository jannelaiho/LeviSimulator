import { smooth01 } from "../math.ts";
import { HIP_FIST, ON_HIP } from "../npc/arms";
import { resetPose, type Pose } from "../npc/rig";
import { HIP_X, LEG } from "../npc/skeleton";

const TAU = Math.PI * 2;
/** Beats a minute of a room without music. */
export const SILENT_BPM = 126;
const HALF_TIME_BPM = 150;
const FULL_TIME_BPM = 140;
const STEPS_A_PHRASE = 8;
const BEATS_A_BAR = 4;

const HANDS_S = 0.35;
/** The longest frame time the game hands out: a frame of this length may in truth have been longer. */
const LONGEST_DT = 0.1;

/**
 * Counts dance steps along with the song: one a beat, one every other beat when the song is fast. The count never jumps:
 * after a new song, a loop or a pause it slides back onto the beat. The audio clock behind `bar` moves in steps of its
 * own, so the pace comes from the song's `bpm` and `bar` only corrects it.
 */
export class DanceClock {
  steps = 0;
  /** handsUp of the song, without its leaps at a change of songs */
  up = 0;
  private bar = 0;
  private half = false;

  tick(bar: number, dt: number, bpm: number, hands: number): number {
    if (!(dt > 0)) return this.steps;
    this.up += Math.max(-dt / HANDS_S, Math.min(dt / HANDS_S, hands - this.up));
    const heard = (bar - this.bar) * BEATS_A_BAR;
    this.bar = bar;
    if (bpm > HALF_TIME_BPM) this.half = true;
    else if (bpm < FULL_TIME_BPM) this.half = false;
    const pace = this.half ? 0.5 : 1;
    const beats = (bpm / 60) * dt;
    const moved = (dt >= LONGEST_DT && heard > beats && heard < beats * 6 ? heard : beats) * pace;
    const off = bar * BEATS_A_BAR * pace - (this.steps + moved);
    const late = off - 2 * Math.round(off / 2);
    this.steps += Math.max(0, moved + late * Math.min(1, dt * 1.5));
    return this.steps;
  }
}

/** 0 to 1: how much the song calls for hands in the air. It follows the same sixteen bars as the club's strobes. */
export function handsUp(bar: number): number {
  const b = ((bar % 16) + 16) % 16;
  return smooth01((b - 11.5) / 0.5) * (1 - smooth01((b - 15.5) / 0.5));
}

export function chance(seed: number, n: number): number {
  const h = Math.sin(seed * 127.1 + n * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** 1 as the foot comes down on a step, 0 halfway to the next. */
export const onStep = (s: number): number => 0.5 + 0.5 * Math.cos(s * TAU);
/** 0 before step `k`, 1 from it on: the foot travels in the second half of the step before. */
const stepTo = (s: number, k: number): number => smooth01((s - k) / 0.5 + 1);
const inAir = (s: number, k: number): number => {
  const u = (s - k) / 0.5 + 1;
  return u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0;
};

/** Where the ankles go: metres to the right of the body's middle, ahead of it and over the floor, for the left foot, then the right. */
type Feet = Float64Array;
const feet: Feet = new Float64Array(8);
const jumpFeet: Feet = new Float64Array(8);
const SWAY = 6,
  AIR = 7;

function stand(f: Feet, sway: number, left: number, leftLift: number, right: number, rightLift: number, ahead = 0, air = 0): void {
  f[0] = left - HIP_X - sway;
  f[1] = ahead * leftLift;
  f[2] = leftLift;
  f[3] = right + HIP_X - sway;
  f[4] = ahead * rightLift;
  f[5] = rightLift;
  f[SWAY] = sway;
  f[AIR] = air;
}

function putFoot(p: Pose, left: boolean, lat: number, ahead: number, lift: number): void {
  const side = left ? -1 : 1;
  const down = LEG - p.crouch - lift;
  const across = lat - side * HIP_X;
  const drop = Math.hypot(down, across);
  const half = Math.acos(Math.min(LEG - 0.002, Math.hypot(drop, ahead)) / LEG);
  const hip = Math.atan2(ahead, drop) + half;
  const out = side * Math.atan2(across, down);
  if (left) {
    p.hipL = hip;
    p.kneeL = half * 2;
    p.legOutL = out;
  } else {
    p.hipR = hip;
    p.kneeR = half * 2;
    p.legOutR = out;
  }
}

let swayed = 0;
/** How far to the right of their spot the dancer posed last is, in metres. */
export const danceSway = (): number => swayed;

function twoStep(s: number, wide: number): void {
  const u = s - Math.floor(s / 4) * 4;
  const right = 1 - stepTo(u, 3) + stepTo(u, 4);
  const left = stepTo(u, 1) - stepTo(u, 2);
  stand(
    feet,
    wide * Math.sin((u + 0.5) * (Math.PI / 2)),
    (left * 2 - 1) * wide - 0.03,
    0.05 * (inAir(u, 1) + inAir(u, 2)),
    (right * 2 - 1) * wide + 0.03,
    0.05 * (inAir(u, 3) + inAir(u, 4)),
  );
}

function march(s: number, lift: number): void {
  const u = s - Math.floor(s / 2) * 2;
  stand(feet, 0.025 * Math.cos(s * Math.PI), -0.04, inAir(u, 1) * lift, 0.04, inAir(u, 2) * lift, 0.6);
}

const sway = (s: number, wide: number): void => stand(feet, wide * Math.cos(s * Math.PI), -0.09, 0, 0.09, 0);

function jump(s: number, high: number): void {
  const u = s - Math.floor(s);
  const air = u > 0.25 && u < 0.95 ? Math.sin(((u - 0.25) / 0.7) * Math.PI) : 0;
  stand(jumpFeet, 0, -0.05, 0, 0.05, 0, 0, air * high);
}

const BOTH_ARMS = [true, false] as const;
const LOW = 0,
  PUMP = 1,
  BOTH = 2,
  CLAP = 3,
  POINT = 4,
  PUNCH = 5,
  ROBOT = 6,
  SWING = 7;

/** Shoulder, elbow, spread, twist and fist of the left arm, then of the right. */
type Arms = Float64Array;
const one: Arms = new Float64Array(10);
const arms: Arms = new Float64Array(10);

function arm(a: Arms, left: boolean, sh: number, elbow: number, out: number, twist: number, fist: number): void {
  const i = left ? 0 : 5;
  a[i] = sh;
  a[i + 1] = elbow;
  a[i + 2] = out;
  a[i + 3] = twist;
  a[i + 4] = fist;
}

function carryArms(a: Arms, move: number, s: number, seed: number, lefty: boolean): void {
  const hit = onStep(s);
  const side = Math.cos(s * Math.PI);
  const loose = 0.75 + chance(seed, 3) * 0.5;
  const hangs = chance(seed, 11);
  for (const left of BOTH_ARMS) {
    const swing = (left ? side : -side) * loose;
    if (hangs < 0.3 || (hangs < 0.65 && left === lefty)) arm(a, left, 0.06 + swing * 0.16, 0.45 + hit * 0.15, 0.17, 0.25, 0.4);
    else arm(a, left, 0.22 + swing * 0.22, 1.2 + hit * 0.2, 0.2, 0.35, 0.55);
  }
  switch (move) {
    case PUMP:
      arm(a, lefty, 2.35 + hit * 0.35, 0.95 - hit * 0.7, 0.2, 0, 1);
      break;
    case BOTH:
      arm(a, true, 2.5, 0.45, 0.42 - side * 0.22, 0, 0);
      arm(a, false, 2.5, 0.45, 0.42 + side * 0.22, 0, 0);
      break;
    case CLAP: {
      const apart = 1 - onStep(s / 2);
      arm(a, true, 2.3, 0.75, 0.06 + apart * 0.45, 0.35, 0);
      arm(a, false, 2.3, 0.75, 0.06 + apart * 0.45, 0.35, 0);
      break;
    }
    case POINT: {
      const up = smooth01((onStep(s / 2) - 0.25) / 0.5);
      arm(a, lefty, mix(0.55, 2.55, up), mix(0.5, 0.08, up), mix(-0.3, 0.45, up), 0, 0.35);
      arm(a, !lefty, ON_HIP[0], ON_HIP[1], ON_HIP[2], ON_HIP[3], HIP_FIST);
      break;
    }
    case PUNCH:
      arm(a, true, 0.75 + side * 0.3, 1.75 - side * 0.35, 0.18, 0.3, 1);
      arm(a, false, 0.75 - side * 0.3, 1.75 + side * 0.35, 0.18, 0.3, 1);
      break;
    case ROBOT: {
      const k = smooth01((s - Math.floor(s)) / 0.3);
      const up = Math.floor(s) % 2 ? k : 1 - k;
      arm(a, true, mix(0.2, 1.5, up), mix(0.2, 1.57, up), 0.12, 0, 0);
      arm(a, false, mix(1.5, 0.2, up), mix(1.57, 0.2, up), 0.12, 0, 0);
      break;
    }
    case SWING:
      arm(a, true, 0.5 + side * 0.75, 1.35, 0.25, 0.2, 0.8);
      arm(a, false, 0.5 - side * 0.75, 1.35, 0.25, 0.2, 0.8);
      break;
  }
}

function addArms(move: number, s: number, seed: number, lefty: boolean, share: number): void {
  if (share <= 0) return;
  carryArms(one, move, s, seed, lefty);
  for (let i = 0; i < 10; i++) arms[i] += one[i] * share;
}

/** Metres sideways in one step of sidle. */
export const SIDE_STEP = 0.24;
/** Steps sideways, to the right as `steps` grows: one foot goes, the other follows. The body is at steps x SIDE_STEP. */
export function sidle(p: Pose, steps: number, right: boolean): void {
  const n = right ? steps : -steps;
  const u = n - Math.floor(n);
  const way = right ? SIDE_STEP : -SIDE_STEP;
  const first = way * (smooth01(u * 2) - u),
    second = way * (smooth01(u * 2 - 1) - u);
  const lift = 0.035;
  const up1 = u < 0.5 ? Math.sin(u * TAU) * lift : 0,
    up2 = u > 0.5 ? Math.sin((u - 0.5) * TAU) * lift : 0;
  p.crouch += 0.004 + (up1 + up2) * 0.5;
  putFoot(p, true, (right ? second : first) - HIP_X - 0.02, 0, right ? up2 : up1);
  putFoot(p, false, (right ? first : second) + HIP_X + 0.02, 0, right ? up1 : up2);
}

/** Stands and moves on the spot with the beat, both feet on the floor; the arms are left to the caller. */
export function groove(p: Pose, steps: number, wide: number, dip: number): void {
  const side = Math.cos(steps * Math.PI);
  const hit = onStep(steps);
  p.crouch = 0.016 + hit * dip;
  p.torsoRoll = -side * wide;
  p.headPitch = -0.02 + hit * dip * 3;
  sway(steps, wide);
  swayed = feet[SWAY];
  putFoot(p, true, feet[0], feet[1], feet[2]);
  putFoot(p, false, feet[3], feet[4], feet[5]);
}

function armMove(style: number, seed: number, phrase: number, up: boolean): number {
  const c = chance(seed, phrase);
  if (style === 6) return ROBOT;
  if (style === 3) return up && c < 0.45 ? PUMP : PUNCH;
  if (up) return c < 0.3 ? PUMP : c < 0.6 ? BOTH : c < 0.85 ? CLAP : LOW;
  if (style === 4) return c < 0.4 ? POINT : LOW;
  if (style === 5) return c < 0.75 ? SWING : LOW;
  if (style === 2) return c < 0.5 ? PUNCH : LOW;
  return c < 0.14 ? PUMP : c < 0.24 ? BOTH : c < 0.32 ? CLAP : LOW;
}

/**
 * Dances. `steps` comes from the DanceClock and `up` from handsUp; `style` 0 steps from side to side, 1 sways on the
 * spot, 2 marches, 3 is techno, 4 is disco, 5 is humppa, 6 is the robot. Draw the dancer danceSway() to their right.
 */
export function dancePose(p: Pose, steps: number, seed: number, style: number, up = 0, drink = false): Pose {
  resetPose(p);
  const lag = chance(seed, 1) < 0.1 ? 0.35 : chance(seed, 2) * 0.1;
  const s = Math.max(0, steps - lag) + Math.floor(chance(seed, 5) * 4) * 2;
  const keen = 0.7 + chance(seed, 4) * 0.6;
  const hit = onStep(s);
  const side = Math.cos(s * Math.PI);

  p.crouch = 0.016 + hit * 0.045 * keen;
  p.torsoPitch = 0.05 + hit * 0.05 * keen;
  p.headPitch = -0.12 + hit * 0.14 * keen;
  p.headYaw = Math.sin(s * 0.19 + seed * 7) * 0.4;
  p.torsoRoll = -side * 0.06 * keen;
  p.torsoYaw = side * 0.1 * keen;
  if (style === 0) twoStep(s, 0.09 + 0.05 * keen);
  else if (style === 3) {
    p.torsoPitch += 0.1;
    p.headPitch += 0.22;
    p.headYaw *= 0.3;
    march(s, 0.05 * keen);
  } else if (style === 5) {
    p.torsoYaw = side * 0.28;
    march(s, 0.16 * keen);
  } else if (style === 6) {
    p.torsoRoll = 0;
    sway(s, 0.02);
  } else if (style === 2) march(s, 0.045);
  else sway(s, 0.06 * keen);
  if (up > 0 && chance(seed, 7) < 0.4 && style !== 6 && style !== 3) {
    jump(s, 0.1 * keen);
    for (let i = 0; i < 8; i++) feet[i] = mix(feet[i], jumpFeet[i], up);
  }
  swayed = feet[SWAY];
  p.rootY = feet[AIR];
  p.footPitch = -feet[AIR] * 4;
  putFoot(p, true, feet[0], feet[1], feet[2]);
  putFoot(p, false, feet[3], feet[4], feet[5]);

  const phrase = Math.floor(s / STEPS_A_PHRASE);
  const into = smooth01(s - phrase * STEPS_A_PHRASE);
  const lefty = drink || chance(seed, 6) < 0.4;
  arms.fill(0);
  addArms(armMove(style, seed, phrase, false), s, seed, lefty, into * (1 - up));
  addArms(armMove(style, seed, phrase - 1, false), s, seed, lefty, (1 - into) * (1 - up));
  addArms(armMove(style, seed, phrase, true), s, seed, lefty, into * up);
  addArms(armMove(style, seed, phrase - 1, true), s, seed, lefty, (1 - into) * up);
  p.shL = arms[0];
  p.elbowL = arms[1];
  p.armOutL = arms[2];
  p.twistL = arms[3];
  p.fistL = arms[4];
  p.shR = arms[5];
  p.elbowR = arms[6];
  p.armOutR = arms[7];
  p.twistR = arms[8];
  p.fistR = arms[9];
  if (drink) {
    p.cup = true;
    p.shR = 0.42 + up * 1.5;
    p.elbowR = 1.5 - up * 0.7;
    p.armOutR = 0.22;
    p.twistR = 0.1;
  }
  if (up > 0.5) p.expr = 1;
  return p;
}

/** The moves a player goes through, three seconds each. */
export const OWN_DANCES = [4, 0, 6] as const;

/** Applause: nobody claps in step with anybody else, and some shout. */
export function clapPose(p: Pose, t: number, seed: number): Pose {
  resetPose(p);
  const apart = Math.abs(Math.sin(t * (9 + chance(seed, 8) * 3.5) + seed));
  const high = chance(seed, 9) < 0.3 ? 0.7 : 0;
  p.shL = p.shR = 0.75 + high;
  p.elbowL = p.elbowR = 1.25;
  p.armOutL = p.armOutR = 0.05 + apart * 0.14;
  p.twistL = p.twistR = 0.62 - apart * 0.12;
  p.headPitch = -0.12 - high * 0.1;
  p.torsoRoll = Math.sin(t * 1.3 + seed) * 0.03;
  p.expr = chance(seed, Math.floor(t * 0.8 + seed)) < 0.3 ? 1 : 2;
  return p;
}
