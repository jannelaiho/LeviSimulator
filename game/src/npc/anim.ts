import { mixPose } from "./mixPose";
import { newPose, resetPose, type Pose, type RestPose } from "./rig";
import { FARM, SHOULDER_Y, TORSO_Y, UARM } from "./skeleton";
import { armsAt, CROSSED, handOnHip, setArms } from "./arms";
import { HEEL, SOLE, TOE } from "./body/steps";
import { chat } from "./converse";
import { HIP_H, HIP_X, LEG, legIK } from "./legs";
import { smooth, clamp01 } from "../math.ts";
export {
  BOARD_SKID_EDGE,
  BOARD_SKID_YAW,
  BOARD_STANCE_YAW,
  boardNotOnYet,
  boardUnderArm,
  holdBoard,
  bootsOnly,
  equipmentBoardYaw,
  equipmentPose,
  freeHandBusy,
  onSnowGear,
  skisOnShoulder,
  swapFooting,
} from "./equipment";

export function stepHz(speed: number): number {
  const s = Math.max(0, Math.min(8, speed));
  const wb = (0.14 + 0.1 * Math.max(0, Math.min(1, (s - 1.4) / 1))) * Math.min(1, s / 1.2) * (1 - Math.max(0, Math.min(1, (s - 2.45) / 0.6)) ** 2);
  return Math.max(1.2, Math.min(3.4, 1.3 + 0.5 * s - 0.03 * s * s + wb));
}
export function strideLen(speed: number, soft = 0, steep = 0): number {
  const s = Math.max(0.3, speed);
  return ((2 * s) / stepHz(s)) * (1 - 0.25 * Math.max(0, Math.min(1, soft))) * (1 - 0.28 * Math.max(0, Math.min(1, steep)));
}
export function stridePhase(dist: number, speed: number, soft = 0, steep = 0): number {
  const d = Number.isFinite(dist) ? dist : 0;
  return (d * 2 * Math.PI) / strideLen(speed, soft, steep);
}

export interface GaitOpts {
  accel?: number;
  turn?: number;
  soft?: number;
  /** 0 on the flat to 1 on a steep slope, up or down: shorter and quicker steps. */
  steep?: number;
}

const IK = { hip: 0, knee: 0 };
function smin(a: number, b: number, k: number): number {
  const h = clamp01(0.5 + (0.5 * (b - a)) / k);
  return b + (a - b) * h - k * h * (1 - h);
}
const RK = { x: 0, y: 0 };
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
const reachH = (x: number, y: number, k: number) => Math.sqrt(Math.max(0, (LEG * k) ** 2 - x * x)) + y;
export const GAIT = { stance: [false, false] };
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
const LN = { c: 1, s: 0, hx: 0, sy: 0 };
const PLAT = 0.13;
function solveLeg(x: number, y: number, h: number, out: { hip: number; knee: number }, side: number): void {
  const Y = y - h;
  x -= LN.hx + side * PLAT * LN.sy;
  legIK(x * LN.c - Y * LN.s, x * LN.s + Y * LN.c, out);
}

function swingArms(p: Pose, a: number, sp: number, k: number, run: number, jr: number, sprint: number, pelY: number): number {
  const fR = 0.5 + 0.5 * a,
    fL = 0.5 - 0.5 * a;
  const Aw = (0.17 + 0.09 * Math.min(2.4, sp)) * k;
  const mid = 0.04 - 0.11 * k;
  let shL = mid - Aw * a,
    shR = mid + Aw * a;
  let elL = 0.16 + 0.24 * fL * k,
    elR = 0.16 + 0.24 * fR * k;
  let twL = 0.12,
    twR = 0.12;
  let torY = -pelY * 2.25;
  if (run > 0) {
    // run: the elbow holds about 90° and closes in front, opens behind; the arm reaches further back than forward
    // the forearm comes in a little in front, but the hands don't cross the midline
    const A = (0.3 + 0.08 * jr + 0.12 * sprint) * k;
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
    torY += (-pelY * 2.15 - torY) * run;
  }
  p.shL = shL;
  p.shR = shR;
  p.elbowL = elL;
  p.elbowR = elR;
  p.twistL = twL;
  p.twistR = twR;
  p.armOutL = p.armOutR = 0.13 + 0.02 * run;
  return torY;
}

function setLegPose(p: Pose, k: number, pelvisH: number, cL: number, lean: number, run: number, xO: number, xT: number): void {
  const L = LEGS[0],
    R = LEGS[1];
  p.hipL = L.hip * k;
  p.hipR = R.hip * k;
  p.kneeL = L.knee * k + 0.04 * (1 - k);
  p.kneeR = R.knee * k + 0.04 * (1 - k);
  p.crouch = (HIP_H - (pelvisH + (HIP_H - LEG)) / cL) * k;
  p.rootPitch = -lean;
  p.footPitch = lean;
  p.footL = L.foot * k;
  p.footR = R.foot * k;
  p.swingL = L.st ? 0 : L.v * k;
  p.swingR = R.st ? 0 : R.v * k;
  const { stride, duty, lands } = SHAPE;
  p.plantL = (lands + (1 - L.v) * (1 - duty) * stride) * k;
  p.plantR = (lands + (1 - R.v) * (1 - duty) * stride) * k;
  // (taken out so planted feet don't slide sideways): side * x * sin(yaw) / leg length
  const out0 = OUT - 0.008 * run;
  p.legOutL = out0 - (L.st ? L.x : xO + (xT - xO) * smooth(L.v)) * LN.sy * 1.2 * k;
  p.legOutR = out0 + (R.st ? R.x : xO + (xT - xO) * smooth(R.v)) * LN.sy * 1.2 * k;
}

const SHAPE = { stride: 0, duty: 0, lands: 0 };
const running = (sp: number): number => smooth(clamp01((sp - 2.45) / 0.45));
/** How long a stride is, for how much of it a foot stands, and how far ahead of the hips it comes down. */
function shapeStride(sp: number, soft: number, steep: number | undefined): void {
  const run = running(sp);
  const sprint = clamp01((sp - 4.5) / 2.5);
  const wd = 0.62 - 0.06 * clamp01((sp - 1.4) / 1.0);
  const maxStance = 1.0 - 0.18 * run;
  SHAPE.stride = strideLen(sp, soft, steep);
  SHAPE.duty = Math.min(wd * (1 - run) + (0.38 - 0.06 * sprint) * run, maxStance / Math.max(0.1, SHAPE.stride));
  SHAPE.lands = SHAPE.stride * SHAPE.duty * (0.4 - 0.1 * run);
}

const OUT = 0.04;

export const FOOTFALL = { x: 0, z: 0, fx: 0, fz: 0, right: false };
/** Steps begun by a stride position: even while the left foot stands, odd while the right does. */
export const stepsAt = (phase: number): number => Math.floor(phase / Math.PI + 1e-4);
/** Where the middle of the sole is that came down last, and the way it points, in the units and at the size that `g` is tracked in. */
export function footfall(g: Gait): typeof FOOTFALL {
  const sp = g.speed + g.pivot;
  shapeStride(sp, clamp01(g.soft), g.steep);
  const steps = stepsAt(g.phase);
  const since = Math.max(0, g.phase - steps * Math.PI) / (2 * Math.PI);
  const ahead = (SHAPE.lands - SHAPE.stride * since) * Math.min(1, sp / 0.9) + (TOE - HEEL) / 2;
  const right = steps % 2 !== 0;
  const side = (right ? 1 : -1) * (HIP_X + OUT * LEG);
  const fx = -Math.sin(g.yaw);
  const fz = -Math.cos(g.yaw);
  FOOTFALL.x = g.x + fx * ahead - fz * side;
  FOOTFALL.z = g.z + fz * ahead + fx * side;
  FOOTFALL.fx = fx;
  FOOTFALL.fz = fz;
  FOOTFALL.right = right;
  return FOOTFALL;
}

export function walkPose(p: Pose, phase: number, speed: number, o?: GaitOpts): Pose {
  resetPose(p);
  if (!Number.isFinite(phase)) phase = 0;
  const sp = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const soft = clamp01(o?.soft ?? 0);
  const run = running(sp);
  const walk = 1 - run;
  const jr = clamp01((sp - 3) / 1.5);
  const sprint = clamp01((sp - 4.5) / 2.5);
  const amt = Math.min(1, sp / 0.9);
  shapeStride(sp, soft, o?.steep);
  const { stride, duty, lands: X0 } = SHAPE;
  const S = stride * duty;
  const th0 = (0.24 * walk + 0.05 * run) * amt;
  const phiMax = (0.62 * walk + (0.85 + 0.15 * sprint) * run) * amt;
  const vFlat = 0.16 * walk + 0.12 * run;
  const vHeel = 0.5 * walk + 0.32 * run;
  const u0 = phase / (2 * Math.PI);
  const acc = Math.max(-14, Math.min(8, o?.accel ?? 0));
  const lean = ((0.03 + 0.015 * jr) * run + 0.07 * sprint) * amt + Math.max(-0.17, Math.min(0.1, 0.012 * acc * Math.min(1, sp)));
  const cL = Math.cos(lean),
    sL = Math.sin(lean);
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
  rocker(X0, th0);
  const xT = RK.x,
    yT = RK.y;
  rocker(X0 - S, -phiMax);
  const xO = RK.x,
    yO = RK.y;
  const hMid = LEG * 0.992;
  const hDS = Math.min(hMid, reachH(xT, yT, 0.996), reachH(xO, yO, 0.975) + 0.01);
  const uDS = Math.max(0, duty - 0.5) / 2;
  let pelvisW = hDS + (hMid - hDS) * (0.5 - 0.5 * Math.cos(4 * Math.PI * (u0 - uDS)));
  pelvisW = hMid + (pelvisW - hMid) * amt;
  let pelvisH = pelvisW;
  let hTO = pelvisW,
    hTD = pelvisW;
  if (run > 0) {
    // times so the bounce follows the cadence (~6-9 cm peak to peak)
    const tc = 2 / stepHz(sp);
    const tSt = duty * tc,
      tFl = Math.max(0, 0.5 - duty) * tc;
    const P = Math.min(0.035, (9.81 * tFl * tFl) / 8) * 0.7;
    const C = Math.min(0.03, tFl > 0.02 ? (4 * P * tSt) / (Math.PI * tFl) : 0.02) * 0.6;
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
  LN.c = cL;
  LN.s = sL;
  LN.hx = (pelvisH - LEG * 0.93) * (sL / cL);
  const a = Math.cos(2 * Math.PI * (u0 - 0.03));
  let pelY = -(0.07 + 0.03 * Math.min(1, sp / 2.4)) * a * amt;
  pelY += (-(0.08 + 0.02 * sprint) * a * amt - pelY) * run;
  LN.sy = Math.sin(pelY);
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
    solveLeg(xO, yO, pelvisH + (hTO - pelvisH) * smooth(Math.min(1, v * 4)), IKA, side);
    solveLeg(xT, yT, pelvisH + (hTD - pelvisH) * smooth(Math.min(1, (1 - v) * 4)), IKB, side);
    r.hip = IKA.hip + (IKB.hip - IKA.hip) * (1 - (1 - v) * (1 - v)) + hover * Math.sin(Math.PI * Math.pow(v, 2.4));
    r.knee = IKA.knee + (IKB.knee - IKA.knee) * e + fold * Math.sin(Math.PI * Math.pow(v, kPow));
    const lift = (0.11 + 0.1 * soft) * walk * Math.sin(Math.PI * Math.pow(v, 1.5));
    r.hip += lift;
    r.knee += 2 * lift;
    const fe = smooth(Math.min(1, v * (1.9 - 0.6 * run)));
    r.foot = -phiMax + (th0 + phiMax) * fe + 0.1 * walk * amt * Math.sin(Math.PI * v);
  }
  const k = amt;
  setLegPose(p, k, pelvisH, cL, lean, run, xO, xT);
  const torY = swingArms(p, a, sp, k, run, jr, sprint, pelY);
  p.pelvisYaw = pelY;
  p.torsoYaw = torY;
  p.skiYawL = p.skiYawR = -pelY;
  p.headYaw = -(pelY + torY) * 0.9;
  p.rootRoll = Math.cos(2 * Math.PI * (u0 - duty / 2)) * 0.034 * k * (1 - 0.45 * run);
  p.torsoRoll = -p.rootRoll * 0.82;
  const turn = Math.max(-4, Math.min(4, o?.turn ?? 0));
  p.torsoPitch = 0.03 + (0.04 + 0.02 * jr) * run + 0.04 * sprint + 0.014 * acc + 0.07 * soft * k;
  p.rootRoll += Math.max(-0.24, Math.min(0.24, 0.6 * Math.atan((sp * turn) / 9.81)));
  p.headPitch = 0.04 * walk + 0.06 * run - lean - p.torsoPitch * 0.9;
  if (!Number.isFinite(p.hipL + p.hipR + p.kneeL + p.kneeR + p.crouch + p.footL + p.footR)) {
    resetPose(p);
  }
  return p;
}

export interface Gait {
  phase: number;
  speed: number;
  acc: number;
  turn: number;
  soft: number;
  x: number;
  z: number;
  yaw: number;
  ok: boolean;
  air: number;
  airT: number;
  vy: number;
  vy0: number;
  lead: number;
  land: number;
  landT: number;
  wind: number;
  pivot: number;
  steep: number;
  y: number;
  /** Phase left of the step that ends a walk; negative while walking on. */
  lastStep: number;
}
export function newGait(phase = 0): Gait {
  return {
    phase,
    speed: 0,
    acc: 0,
    turn: 0,
    soft: 0,
    x: 0,
    z: 0,
    yaw: 0,
    ok: false,
    air: 0,
    airT: -1,
    vy: 0,
    vy0: 3.8,
    lead: 1,
    land: 0,
    landT: 9,
    wind: 0,
    pivot: 0,
    steep: 0,
    y: Number.NaN,
    lastStep: -1,
  };
}
/** Metres of rise per metre walked that count as fully steep. */
const STEEP = 0.4;
export function gaitReset(g: Gait): void {
  g.ok = false;
}
export function gaitTrack(g: Gait, x: number, z: number, yaw: number, dt: number, soft = 0, maxSpeed = 12, y = Number.NaN): void {
  if (!(dt > 0)) return;
  let dist = g.ok ? Math.hypot(x - g.x, z - g.z) : 0;
  if (!Number.isFinite(dist) || dist > 3) dist = 0;
  if (dist > 0.004) {
    const rise = Math.abs(y - g.y) / dist;
    g.steep += ((rise < 1.2 ? Math.min(1, rise / STEEP) : 0) - g.steep) * (1 - Math.exp(-5 * dt));
  }
  g.y = y;
  let dy = g.ok ? yaw - g.yaw : 0;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  g.x = x;
  g.z = z;
  g.yaw = yaw;
  g.ok = Number.isFinite(x + z + yaw);
  gaitAdvance(g, dist, dy, dt, soft, maxSpeed);
}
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
  if (g.airT >= 0) return;
  const pivot = Math.max(0, Math.min(PIVOT_MAX, PIVOT_M * (Math.abs(g.turn) - PIVOT_FREE)) - g.speed);
  g.pivot += (pivot - g.pivot) * (1 - Math.exp(-12 * dt));
  const step = stridePhase(dist + g.pivot * dt, Math.max(0.3, g.speed + g.pivot), g.soft, g.steep);
  g.phase = (g.phase + lastStep(g, step, dt)) % (Math.PI * 200);
}
/** Somebody turning on the spot steps round as if walking at this many metres per radian. */
const PIVOT_M = 0.22;
const PIVOT_MAX = 0.6;
const PIVOT_FREE = 0.5;
const LAST_STEP_S = 0.2;
const STOPS_WITHIN_S = 0.25;
/** Somebody coming to a stop puts the foot that is in the air down at once and takes no new step. */
function lastStep(g: Gait, step: number, dt: number): number {
  if (g.lastStep < 0) {
    if (g.speed > 1.8 || g.speed < 0.02 || g.pivot > 0.1 || g.speed + g.acc * STOPS_WITHIN_S > 0.1) return step;
    g.lastStep = Math.PI - (g.phase % Math.PI);
  } else if (g.pivot > 0.1 || (g.speed > 0.1 && g.acc > -0.05)) {
    g.lastStep = -1;
    return step;
  }
  const part = Math.min(g.lastStep, Math.max(step, (Math.PI * dt) / LAST_STEP_S));
  g.lastStep -= part;
  return part;
}
const LOCO = newPose();
const LOCO_OPTS: GaitOpts = { accel: 0, turn: 0, soft: 0, steep: 0 };
export function locoWeight(speed: number): number {
  return smooth(clamp01((speed - 0.12) / 0.55));
}
export function locoPose(p: Pose, g: Gait, t: number, idleVariant: number, seed: number): Pose {
  const speed = g.speed + g.pivot;
  const w = locoWeight(speed);
  if (w <= 0) return idlePose(p, t, idleVariant, seed);
  LOCO_OPTS.accel = g.acc;
  LOCO_OPTS.turn = g.turn;
  LOCO_OPTS.soft = g.soft;
  LOCO_OPTS.steep = g.steep;
  if (w >= 1) return walkPose(p, g.phase, speed, LOCO_OPTS);
  walkPose(LOCO, g.phase, speed, LOCO_OPTS);
  idlePose(p, t, idleVariant, seed);
  return mixPose(p, LOCO, w);
}

export function gaitAir(g: Gait, grounded: boolean, vy: number, dt: number, wind = 0): void {
  if (!(dt > 0)) return;
  if (!Number.isFinite(vy)) vy = 0;
  if (!grounded) {
    if (g.airT < 0) {
      g.airT = 0;
      g.vy0 = Math.max(1.5, vy);
      const u = g.phase / (2 * Math.PI);
      g.lead = u - Math.floor(u) < 0.5 ? 1 : -1;
    } else g.airT += dt;
    g.vy = vy;
    g.air += (1 - g.air) * (1 - Math.exp(-24 * dt));
  } else {
    if (g.airT >= 0) {
      g.land = clamp01((-g.vy - 0.8) / 5.5);
      g.landT = 0;
      g.airT = -1;
    }
    g.landT += dt;
    g.air += (0 - g.air) * (1 - Math.exp(-20 * dt));
  }
  g.wind += (clamp01(wind) - g.wind) * (1 - Math.exp(-35 * dt));
}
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
export function jumpPose(p: Pose, g: Gait): void {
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
    const q = Math.max(-1.3, Math.min(1, g.vy / Math.max(1, g.vy0)));
    const up = Math.max(0, q),
      down = clamp01(-q);
    const tuck = smooth(clamp01(1 - Math.abs(q)));
    const r = smooth(clamp01((g.speed - 1) / 3));
    const s = smooth(clamp01((1 - q) / 2));
    const hS = 0.08 + 0.8 * tuck + 0.3 * down,
      kS = 0.1 + 1.25 * tuck + 0.35 * down;
    const fS = -0.45 * up + 0.08 * down;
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

export const IDLE_WARM_HANDS = 6;
export const IDLE_PHONE = 4;
export const IDLE_CALM = 5;
/** Stands and at times says something. */
export const IDLE_CHAT = 7;
/** Only a body to start from, with the right forearm up: for a pose that puts both arms somewhere itself. */
const IDLE_BODY = 0;

export function idlePose(p: Pose, t: number, variant: number, seed: number): Pose {
  resetPose(p);
  const b = Math.sin(t * 1.7 + seed) * 0.5 + 0.5;
  const breath = Math.sin(t * 1.25 + seed * 2.7);
  p.crouch = b * 0.008;
  p.torsoPitch = breath * 0.006;
  p.shL = p.shR = 0.018 + breath * 0.012;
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
    case 1: {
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
    case 2:
      setArms(p, CROSSED, 1);
      p.crouch += Math.sin(t * 9 + seed) * 0.004;
      break;
    case 3:
      handOnHip(p, true);
      handOnHip(p, false);
      break;
    case IDLE_WARM_HANDS: {
      const rub = Math.sin(t * 7.5 + seed * 4) * 0.15;
      p.torsoPitch = 0.07 + breath * 0.008;
      p.shL = 0.58 + rub;
      p.shR = 0.58 - rub;
      p.elbowL = 1.25 + rub * 0.45;
      p.elbowR = 1.25 - rub * 0.45;
      p.armOutL = p.armOutR = 0.12;
      p.twistL = 0.72 + rub;
      p.twistR = 0.72 - rub;
      p.headPitch = 0.16 + breath * 0.035;
      p.headYaw *= 0.45;
      break;
    }
    case IDLE_BODY:
      p.shR = 0.3;
      p.elbowR = 0.9;
      p.armOutR = 0.2;
      p.shL = 0.1;
      p.elbowL = 0.4;
      break;
    case IDLE_CHAT:
    case IDLE_CALM: {
      const br = Math.sin(t * 1.5 + seed * 2);
      p.torsoPitch = -0.012 * br;
      p.shL = 0.05 + 0.015 * br - shift * 0.03;
      p.shR = 0.04 + 0.015 * br + shift * 0.03;
      p.armOutL = 0.11 + 0.012 * (br + 1) + Math.max(0, shift) * 0.03;
      p.armOutR = 0.11 + 0.012 * (br + 1) + Math.max(0, -shift) * 0.03;
      p.elbowL = 0.32 + 0.03 * br;
      p.elbowR = 0.28 + 0.03 * br;
      p.twistL = p.twistR = 0.35;
      if (variant === IDLE_CHAT) {
        (p as RestPose).rest = 1;
        (p as RestPose).restArms = armsAt(p);
        chat(p, t, seed);
        break;
      }
      const g = Math.pow(Math.max(0, Math.sin(t * 0.31 + seed * 4)), 24);
      (p as RestPose).rest = clamp01(1 - g * 2.5);
      p.shR += g * 0.55;
      p.elbowR += g * 1.1;
      p.twistR += g * 0.4;
      p.headPitch += g * 0.35;
      p.headYaw *= 1 - g;
      break;
    }
    default:
      p.phone = true;
      p.shR = 0.32;
      p.elbowR = 1.95;
      p.armOutR = 0.08;
      p.twistR = 0.6;
      p.headPitch = 0.45;
      break;
  }
  (p as RestPose).restArms = armsAt(p);
  return p;
}

const finite = (x: number, lo: number, hi: number): number => (Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : 0);
const between = (a: number, b: number, k: number): number => a + (b - a) * k;

/** From the hand to the tip. */
const POLE = 1.08;
const SHOULDER = HIP_H + TORSO_Y;

/** The swing of a pole whose tip is `clear` over the snow behind a hand, for an arm with the given angles from straight down. */
function poleBehind(crouch: number, fold: number, upper: number, fore: number, clear: number): number {
  const hand = SHOULDER - crouch + SHOULDER_Y * Math.cos(fold) - UARM * Math.cos(upper) - (FARM + 0.02) * Math.cos(fore);
  return -Math.acos(Math.max(0.05, Math.min(0.98, (hand - clear) / POLE))) - fore;
}

/** `slopePitch` is the rise ahead and `across` the rise to the right; `speed` in m/s sets whether the skier stands or glides. */
export function skiPose(p: Pose, lean: number, tuck: number, plough: number, slopePitch: number, t: number, seed: number, speed = 7, across = 0): Pose {
  resetPose(p);
  lean = finite(lean, -0.65, 0.65);
  tuck = finite(tuck, 0, 1);
  plough = finite(plough, 0, 1) * (1 - tuck);
  const glide = smooth(clamp01(finite(speed, 0, 40) / 3.5));
  const load = smooth(clamp01(Math.abs(lean) / 0.55));
  p.skis = 1;
  p.poles = true;
  p.stand = 1;
  p.footPitch = slopePitch;
  p.footRoll = across;
  p.edge = lean;
  p.rootY = 0.03;
  p.rootRoll = lean;
  p.rootPitch = slopePitch * 0.55 * glide;
  p.crouch = between(0.045, 0.1, glide) + tuck * 0.24 + load * 0.06 + plough * 0.07 + Math.sin(t * 2.3 + seed) * 0.004;
  const fold = between(0.14, 0.42, glide) + tuck * 0.62 + load * 0.08 + plough * 0.02;
  p.torsoPitch = fold + p.rootPitch;
  p.torsoRoll = -lean * 0.8;
  p.torsoYaw = -lean * 0.5;
  p.headPitch = -0.05 - p.torsoPitch * 0.62;
  p.headYaw = lean * 0.9;
  p.legOutL = p.legOutR = 0.04 + plough * 0.2 + load * 0.05;
  const insideL = Math.max(0, lean) / 0.6,
    insideR = Math.max(0, -lean) / 0.6;
  p.hipL = 0.45 + tuck * 0.4 + insideL * 0.3;
  p.hipR = 0.45 + tuck * 0.4 + insideR * 0.3;
  p.kneeL = 0.85 + tuck * 0.75 + insideL * 0.5;
  p.kneeR = 0.85 + tuck * 0.75 + insideR * 0.5;
  p.skiYawL = -0.32 * plough;
  p.skiYawR = 0.32 * plough;
  const upper = between(0.22, 0.42, glide) + tuck * 0.15;
  const fore = between(0.95, 1.2, glide) + tuck * 0.5;
  p.shL = fold + upper + lean * 0.3;
  p.shR = fold + upper - lean * 0.3;
  p.elbowL = p.elbowR = fore - upper;
  p.armOutL = between(0.3, 0.46, glide) - tuck * 0.36 + plough * 0.1 - lean * 0.2;
  p.armOutR = between(0.3, 0.46, glide) - tuck * 0.36 + plough * 0.1 + lean * 0.2;
  p.poleL = p.poleR = between(poleBehind(p.crouch, fold, upper, fore, between(0.02, 0.3, glide)), -1.12 - fore, tuck);
  (p as RestPose).restArms = armsAt(p);
  return p;
}

/** The body of somebody riding sideways: they face to the right of the way they go, and `turned` is how far the board has swung from it. */
export function boardPose(p: Pose, edge: number, slopePitch: number, t: number, seed: number, tuck = 0, speed = 7, across = 0, turned = 0): Pose {
  resetPose(p);
  edge = finite(edge, -0.7, 0.7);
  tuck = finite(tuck, 0, 1);
  speed = finite(speed, 0, 40);
  const glide = smooth(clamp01(speed / 3.5));
  const fast = clamp01(speed / 18);
  const load = smooth(clamp01(Math.abs(edge) / 0.5));
  const heel = Math.max(0, -edge),
    toe = Math.max(0, edge);
  const nose = slopePitch * Math.cos(turned) - across * Math.sin(turned);
  p.board = true;
  p.stand = 1;
  p.footPitch = across * Math.cos(turned) + slopePitch * Math.sin(turned);
  p.footRoll = -nose;
  p.edge = -edge * 0.75;
  p.rootY = 0.01;
  p.rootPitch = -edge * 0.55;
  p.rootRoll = -nose * 0.6 * glide;
  p.crouch = 0.12 + fast * 0.05 + tuck * 0.16 + load * 0.08 + Math.sin(t * 2.1 + seed) * 0.005;
  p.legOutL = p.legOutR = 0.2;
  p.hipL = p.hipR = 0.4 + fast * 0.08 + tuck * 0.3 + load * 0.1;
  p.kneeL = p.kneeR = 0.8 + fast * 0.15 + tuck * 0.5 + load * 0.2;
  p.skiYawL = 0.3;
  p.skiYawR = -0.12;
  const fold = 0.24 + tuck * 0.4 + fast * 0.1 + heel * 0.75 + toe * 0.1;
  p.torsoPitch = fold;
  p.torsoRoll = -p.rootRoll * 0.35;
  p.torsoYaw = 0.42 + edge * 0.3;
  p.headYaw = 0.95 - edge * 0.2;
  p.headPitch = -0.04 - fold * 0.4;
  const sway = Math.sin(t * 1.3 + seed) * 0.04;
  p.shL = fold * 0.7 + 0.32 + tuck * 0.2;
  p.elbowL = 0.6 + tuck * 0.5;
  p.armOutL = 0.52 + sway + edge * 0.35 - tuck * 0.25;
  p.shR = fold * 0.7 + 0.02 + heel * 0.5 + tuck * 0.3;
  p.elbowR = 0.75 + tuck * 0.4;
  p.armOutR = 0.4 - sway - edge * 0.35 - tuck * 0.15;
  return p;
}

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

/** How far drink tilts the body, on top of its own lean. */
export interface Sway {
  root: number;
  roll: number;
  pitch: number;
}
const SWAY: Sway = { root: 0, roll: 0, pitch: 0 };

/** Returns the tilt it added, in one shared object that the next call overwrites. */
export function drunkOverlay(p: Pose, d: number, t: number, seed: number): Readonly<Sway> {
  SWAY.root = SWAY.roll = SWAY.pitch = 0;
  if (d <= 0) return SWAY;
  if (d > 0.35 && p.expr === 0) p.expr = Math.sin(t * 0.6 + seed) > 0.75 ? 1 : 2;
  const s1 = Math.sin(t * 1.3 + seed);
  const s2 = Math.sin(t * 0.71 + seed * 2.1);
  p.rootRoll += SWAY.root = (s1 * 0.12 + s2 * 0.07) * d;
  p.torsoRoll += SWAY.roll = s2 * 0.12 * d;
  p.torsoPitch += SWAY.pitch = (0.06 + Math.sin(t * 0.5 + seed) * 0.08) * d;
  p.headPitch += Math.sin(t * 0.9 + seed) * 0.25 * d;
  p.headYaw += s1 * 0.3 * d;
  p.armOutL += 0.35 * d * (0.5 + 0.5 * s2);
  p.armOutR += 0.35 * d * (0.5 - 0.5 * s2);
  p.kneeL += 0.1 * d;
  p.kneeR += 0.1 * d;
  return SWAY;
}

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
