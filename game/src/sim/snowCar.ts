import type { VehicleKind, VehicleState } from "./driveTypes";
import type { SimInput, SimState, SimWorld, Vec3 } from "./types";
import { clamp, pick, toast } from "./state";
import { lakeAt } from "./iceField";
import { MASS } from "./carPhysics";
import { driveOf } from "./vehicleBase";

const G = 9.81;
const BRAKE_MUL = 2.2;
/** m/s² lost with the foot off the gas. */
const ENGINE_DRAG = 0.6;

export interface CarTraits {
  drive: 0 | 1 | 2;
  clr: number;
  assist: number;
  front: number;
  plough: number;
  label: string;
  tag: string;
}

const T = (drive: 0 | 1 | 2, clr: number, assist: number, front: number, plough: number, label: string): CarTraits => ({
  drive,
  clr,
  assist,
  front,
  plough,
  label,
  tag: label.split(" ")[0],
});

export const CAR_TRAITS = {
  hatch: T(0, 0.15, 0.55, 0.61, 1.0, "FWD hatchback"),
  saloon: T(0, 0.14, 0.55, 0.59, 1.0, "FWD saloon"),
  estate: T(1, 0.17, 0.45, 0.5, 0.95, "RWD estate"),
  crossover: T(2, 0.2, 0.7, 0.58, 0.85, "AWD crossover"),
  suv: T(2, 0.26, 0.7, 0.55, 0.75, "4x4"),
  minivan: T(0, 0.16, 0.55, 0.6, 0.95, "FWD minivan"),
  oldSaloon: T(1, 0.15, 0.2, 0.53, 1.0, "RWD old saloon"),
  coupe: T(1, 0.12, 0.3, 0.52, 1.1, "RWD coupe"),
  taxi: T(2, 0.15, 0.7, 0.55, 0.95, "AWD taxi"),
  van: T(1, 0.18, 0.45, 0.48, 0.9, "RWD van"),
  van4x4: T(2, 0.21, 0.65, 0.5, 0.85, "4x4 van"),
  pickup: T(2, 0.27, 0.6, 0.56, 0.75, "4x4 pickup"),
  police: T(2, 0.21, 0.75, 0.52, 0.85, "AWD poliisi van"),
};
const STYLE_TRAITS: CarTraits[] = [
  CAR_TRAITS.hatch,
  CAR_TRAITS.saloon,
  CAR_TRAITS.estate,
  CAR_TRAITS.crossover,
  CAR_TRAITS.suv,
  CAR_TRAITS.minivan,
  CAR_TRAITS.oldSaloon,
  CAR_TRAITS.coupe,
];
const STYLE_TRAITS_4X4: CarTraits[] = STYLE_TRAITS.map((t) =>
  t.drive === 2
    ? t
    : { ...t, drive: 2 as const, assist: Math.max(t.assist, 0.65), plough: t.plough * 0.9, label: "4x4 " + t.label.split(" ").slice(1).join(" "), tag: "4x4" },
);

export function carStyle(color: string): number {
  let h = 7;
  const c = color || "";
  for (let i = 0; i < c.length; i++) {
    let ch = c.charCodeAt(i);
    if (ch >= 65 && ch <= 90) ch += 32;
    h = (h * 31 + ch) >>> 0;
  }
  return (h % 1000) % 8;
}

let cV: VehicleState | null = null,
  cColor = "",
  cName = "",
  cT: CarTraits = CAR_TRAITS.saloon;
export function carTraits(v: { kind: VehicleKind; color: string; name: string }): CarTraits | null {
  switch (v.kind) {
    case "taxi":
      return CAR_TRAITS.taxi;
    case "pickup":
      return CAR_TRAITS.pickup;
    case "police":
      return CAR_TRAITS.police;
    case "van":
      return v.name.includes("Kuljettaja") ? CAR_TRAITS.van4x4 : CAR_TRAITS.van;
    case "car":
      if (v === cV && v.color === cColor && v.name === cName) return cT;
      cV = v as VehicleState;
      cColor = v.color;
      cName = v.name;
      cT = (v.name.includes("4x4") ? STYLE_TRAITS_4X4 : STYLE_TRAITS)[carStyle(v.color)];
      return cT;
    default:
      return null;
  }
}

export type CarSurface = "road" | "packed" | "powder" | "ice";
const MU: Record<CarSurface, number> = { road: 0.9, packed: 0.47, powder: 0.45, ice: 0.2 };

export function onLakeIce(w: SimWorld, x: number, z: number): boolean {
  return !!(w.features.lakes?.length && lakeAt(w.features, x, z));
}

export const CAR_IN = {
  steer: 0,
  surface: "road" as CarSurface,
  depth: 0,
  uphill: 0,
  extraResist: 0,
  maxV: 36,
  handbrake: false,
  N: { x: 0, y: 1, z: 0 } as Vec3,
};

export interface CarSpecLike {
  len: number;
  wid: number;
  maxV: number;
  accel: number;
  brake: number;
  maxRev: number;
  steer: number;
  wheelbase: number;
  grip: number;
}

const SUB = 3;

const sat = (f: number, cap: number): number => {
  const a = Math.abs(f);
  if (a <= cap) return f;
  const k = Math.min(1, (a / cap - 1) / 2);
  return Math.sign(f) * cap * (1 - 0.15 * k);
};

interface CarStep {
  m: number;
  Iz: number;
  L: number;
  a: number;
  b: number;
  cgH: number;
  depth: number;
  belly: number;
  bog: number;
  mu: number;
  thr: number;
  drive: number;
  brakeDec: number;
  hb: boolean;
  gx: number;
  gz: number;
  h: number;
  maxV: number;
  r: number;
  spinSum: number;
  vl0: number;
}

const ST: CarStep = {
  m: 0,
  Iz: 0,
  L: 0,
  a: 0,
  b: 0,
  cgH: 0,
  depth: 0,
  belly: 0,
  bog: 0,
  mu: 0,
  thr: 0,
  drive: 0,
  brakeDec: 0,
  hb: false,
  gx: 0,
  gz: 0,
  h: 0,
  maxV: 0,
  r: 0,
  spinSum: 0,
  vl0: 0,
};

function carSubstep(v: VehicleState, sp: CarSpecLike, tr: CarTraits, carAx: { id: number; ax: number }): void {
  const I = CAR_IN;
  const N = I.N;
  const { m, Iz, L, a, b, cgH, depth, belly, bog, mu, thr, drive, brakeDec, hb, gx, gz, h, maxV } = ST;
  let r = ST.r;
  let vl0 = ST.vl0;
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  const rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  let vl = v.vx * fx + v.vz * fz;
  let vs = v.vx * rx + v.vz * rz;
  const spd = Math.hypot(vl, vs);
  const gl = gx * fx + gz * fz;
  const Wt = m * G * N.y;
  let Nf = Wt * tr.front - (m * (carAx.ax - gl) * cgH) / L;
  Nf = clamp(Nf, Wt * 0.2, Wt * 0.8);
  const Nr = Wt - Nf;
  const capF0 = mu * Nf,
    capR0 = mu * Nr;
  const beta = Math.abs(vl) > 3 ? Math.atan2(vs, Math.abs(vl)) : 0;
  const over = Math.abs(beta) - 0.1;
  const cut = !hb && over > 0 ? 1 - tr.assist * Math.min(1, over * 3) : 1;
  const shF = tr.drive === 0 ? 1 : tr.drive === 1 ? 0 : 0.45;
  const tcs = 1 + 0.9 * (1 - tr.assist);
  let reqF = drive * cut * shF,
    reqR = drive * cut * (1 - shF);
  if (hb && tr.drive !== 0) reqR = 0;
  let spinF = 0,
    spinR = 0;
  reqF = clamp(reqF, -capF0 * tcs, capF0 * tcs);
  reqR = clamp(reqR, -capR0 * tcs, capR0 * tcs);
  let Fxf = reqF,
    Fxr = reqR;
  if (Math.abs(reqF) > capF0) {
    spinF = Math.abs(reqF) / capF0 - 1;
    Fxf = Math.sign(reqF) * capF0 * (1 - 0.1 * Math.min(1, spinF * 2));
  }
  if (Math.abs(reqR) > capR0) {
    spinR = Math.abs(reqR) / capR0 - 1;
    Fxr = Math.sign(reqR) * capR0 * (1 - 0.1 * Math.min(1, spinR * 2));
  }
  ST.spinSum += spinF + spinR;
  let latF = spinF > 0 ? capF0 * Math.max(0.3, 0.75 - spinF) : Math.sqrt(Math.max(0, capF0 * capF0 - Fxf * Fxf));
  let latR = spinR > 0 ? capR0 * Math.max(0.25, 0.7 - spinR) : Math.sqrt(Math.max(0, capR0 * capR0 - Fxr * Fxr));
  let bDec = 0;
  if (brakeDec > 0) {
    bDec = Math.min(brakeDec, mu * G * N.y * 0.95);
    const u = bDec / Math.max(0.01, mu * G * N.y);
    const keep = Math.max(0.55, Math.sqrt(Math.max(0, 1 - u * u)));
    latF *= keep;
    latR *= keep;
  }
  if (hb) {
    bDec += (mu * 0.8 * Nr) / m;
    latR = capR0 * 0.22;
  }
  const delta = (I.steer * sp.steer) / (1 + Math.abs(vl) / 20);
  const cd = Math.cos(delta),
    sd = Math.sin(delta);
  const vden = Math.max(spd, 4);
  const cs = 9 * (sp.grip / 3.2);
  const vyf = (vs + r * a) * cd - vl * sd;
  const vyr = vs - r * b;
  const Fyf = sat((-cs * Nf * vyf) / vden, latF);
  const Fyr = sat((-cs * Nr * vyr) / vden, latR);
  const Ffwd = Fxf * cd - Fyf * sd + Fxr;
  let Frt = Fxf * sd + Fyf * cd + Fyr;
  if (depth > 0) Frt -= m * (1.2 + 3 * belly) * depth * vs;
  let Mz = a * (Fxf * sd + Fyf * cd) - b * Fyr;
  if (!hb && tr.assist > 0 && over > 0) {
    const rLim = (mu * G * 1.1) / Math.abs(vl);
    const rT = clamp((vl * Math.tan(delta)) / L, -rLim, rLim);
    Mz -= tr.assist * Math.min(1, over * 4) * 4 * Iz * (r - rT);
  }
  const ax = Ffwd / m,
    ay = Frt / m;
  let nvx = v.vx + (ax * fx + ay * rx) * h;
  let nvz = v.vz + (ax * fz + ay * rz) * h;
  const idle = spd < 0.3 && Math.abs(thr) < 0.1;
  if (!(idle && Math.hypot(gx, gz) < mu * G * 0.8)) {
    nvx += gx * h;
    nvz += gz * h;
  }
  vl = nvx * fx + nvz * fz;
  vs = nvx * rx + nvz * rz;
  let res = 0.12 + 0.0009 * vl * vl + I.extraResist + (Math.abs(thr) < 0.1 ? ENGINE_DRAG : 0);
  if (depth > 0) {
    res += Math.sqrt(depth) * tr.plough * (0.65 + 0.04 * Math.abs(vl) + belly * (1.2 + 0.35 * Math.abs(vl))) + 0.9 * bog * depth;
    if (thr < -0.1 && vl < 0) res *= 0.6;
  }
  const dec = (res + bDec) * h;
  const vl1 = vl - Math.sign(vl) * Math.min(Math.abs(vl), dec);
  carAx.ax = (vl1 - vl0) / h;
  vl0 = vl1;
  vl = vl1;
  if (vl > maxV + 0.5) vl -= (vl - maxV) * Math.min(1, 2 * h);
  r += (Mz / Iz) * h;
  r = clamp(r, -5, 5);
  if (spd < 0.05 && Math.abs(drive) < 1) r *= 0.5;
  v.yaw -= r * h;
  v.vx = fx * vl + rx * vs;
  v.vz = fz * vl + rz * vs;
  v.x += v.vx * h;
  v.z += v.vz * h;
  ST.r = r;
  ST.vl0 = vl0;
}

function carStuck(
  s: SimState,
  v: VehicleState,
  tr: CarTraits,
  carAx: { id: number; ax: number },
  braking: boolean,
  wantSpin: number,
  vl: number,
  dt: number,
): void {
  const I = CAR_IN;
  const { thr, depth } = ST;
  const awd = tr.drive === 2;
  if (depth > 0 && Math.abs(thr) > 0.1 && !braking) {
    const rev = thr < 0;
    const load = depth * (awd ? 0.35 : 1) * (1.2 - 2.5 * tr.clr) + I.uphill * (awd ? 1.2 : 2.4) - 0.6;
    if (load > 0 && wantSpin > 0.2 && Math.abs(vl) < 2.5 && carAx.ax < 0.15) v.stuckT += dt * load * (rev ? 0.35 : 1.2);
    else v.stuckT = Math.max(0, v.stuckT - dt * (rev ? 0.8 : 0.3));
    v.stuckT = Math.min(v.stuckT, 3.5);
    const d = driveOf(s);
    if (v.stuckT > 2.5 && d.msgCd <= 0) {
      d.msgCd = 25;
      toast(
        s,
        pick(
          s,
          awd
            ? [
                "Even four-wheel drive has limits. Rock it: W, S, W, S… or back out along your tracks.",
                "All four wheels spinning, snow to the doors. Rock it free (W, S, W, S) or reverse out.",
              ]
            : [
                "Wheels spinning. You're dug in. Rock it free: W, S, W, S… or reverse out along your tracks.",
                "The car is beached on a metre of powder. Even the reindeer are laughing.",
                "Vroom vroom… nothing. Two-wheel drive doesn't do deep snow. Snowmobiles do.",
              ],
        ),
        "bad",
      );
    }
  } else if (depth <= 0) v.stuckT = Math.max(0, v.stuckT - dt);
  if (depth > 0 && Math.abs(thr) > 0.1) {
    const dir = thr < 0 ? -1 : 1,
      rk = v.rock ?? 0;
    if (Math.sign(rk) !== dir) {
      if (Math.abs(rk) > 0.3 && v.stuckT > 0.1) v.stuckT = Math.max(0, v.stuckT - 0.6);
      v.rock = dir * dt;
    } else v.rock = rk + dir * dt;
  }
}

export function stepSnowCar(s: SimState, v: VehicleState, sp: CarSpecLike, tr: CarTraits, inp: SimInput, w: SimWorld, dt: number): void {
  const I = CAR_IN;
  const N = I.N;
  let carAx = s.snowAx;
  if (!carAx || carAx.id !== v.id) carAx = s.snowAx = { id: v.id, ax: 0 };
  const m = MASS[v.kind] ?? 1500;
  const L = sp.wheelbase;
  const depth = I.depth;
  const thr = inp.forward;
  const bog = Math.min(1, v.stuckT / 3);
  const snowM = 0.1 + 0.45 * depth;
  ST.m = m;
  ST.Iz = (m * (sp.len * sp.len + sp.wid * sp.wid)) / 12;
  ST.L = L;
  ST.a = L * (1 - tr.front);
  ST.b = L * tr.front;
  ST.cgH = 0.45 + tr.clr;
  ST.depth = depth;
  ST.belly = depth > 0 ? Math.max(0, snowM - tr.clr) : 0;
  ST.bog = bog;
  ST.mu = MU[I.surface] * (1 - 0.5 * bog);
  ST.thr = thr;
  ST.maxV = I.maxV;
  ST.hb = I.handbrake;
  ST.gx = G * N.y * N.x;
  ST.gz = G * N.y * N.z;
  ST.h = dt / SUB;
  ST.r = -(v.yawV ?? 0);
  ST.spinSum = 0;
  ST.vl0 = v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw);
  const braking = driveDemand(sp, I.maxV, thr) || I.handbrake;
  v.braking = braking;
  for (let k = 0; k < SUB; k++) carSubstep(v, sp, tr, carAx);
  v.yawV = -ST.r;
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  const rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  const vl = v.vx * fx + v.vz * fz,
    vs = v.vx * rx + v.vz * rz;
  v.drift = Math.abs(vs);
  v.slip = Math.hypot(vl, vs) > 2 ? Math.atan2(vs, Math.abs(vl)) : 0;
  const wantSpin = ST.spinSum / SUB;
  const spinTarget = wantSpin > 0.02 ? Math.min(14, 2.5 + 9 * wantSpin) : 0;
  v.wspin = (v.wspin ?? 0) + (spinTarget - (v.wspin ?? 0)) * Math.min(1, dt * (spinTarget > (v.wspin ?? 0) ? 10 : 4));
  if (v.wspin < 0.05) v.wspin = 0;
  carStuck(s, v, tr, carAx, braking, wantSpin, vl, dt);
}

function driveDemand(sp: CarSpecLike, maxV: number, thr: number): boolean {
  const m = ST.m;
  const vl0 = ST.vl0;
  let braking = false;
  ST.drive = 0;
  ST.brakeDec = 0;
  if (thr > 0.1) {
    if (vl0 < -0.4) {
      ST.brakeDec = sp.brake * BRAKE_MUL;
      braking = true;
    } else ST.drive = m * sp.accel * thr * clamp(1 - vl0 / maxV, -1, 1);
  } else if (thr < -0.1) {
    if (vl0 > 0.4) {
      ST.brakeDec = sp.brake * BRAKE_MUL;
      braking = true;
    } else ST.drive = -m * sp.accel * 0.7 * -thr * clamp(1 + vl0 / sp.maxRev, -1, 1);
  }
  return braking;
}
