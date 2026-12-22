import { Matrix4, type Vector3 } from "three";
import type { Animal } from "../forestLife";
import { BONE, BONES, type BeastData } from "./data";
import { solveBeast, type BeastPose } from "./pose";

/**
 * How a species' wing lies when it is folded. A body is sculpted with its wings open. Its front leg and ear bones carry
 * a wing: arm root, elbow, wrist with the inner hand feathers, and the outer hand feathers.
 */
export interface WingFit {
  /** How far the body is raised at the front in the sculpted pose: a flying bird levels out by it. */
  tilt: number;
  /** Roll down against the side at the arm root, elbow and wrist. */
  roll: readonly [number, number, number];
  /** Turn towards the tail, in the wing's own plane: of the arm, the inner and the outer hand feathers. */
  root: number;
  inner: number;
  outer: number;
  /** How far the feather tips come in over the rump: at the arm root and at the hand. */
  taper: readonly [number, number];
  /** What is left of the arm's length. */
  arm: number;
  /** Where the arm root goes: in, up, back. */
  shift: readonly [number, number, number];
}

/** A wing in a pose: `fold` 0 open to 1 closed, `lift` up at the shoulder, `hand` up at the wrist, `sweep` forward, `twist` front edge up. */
export function setWing(p: BeastPose, i: number, fold: number, lift = 0, hand = 0, sweep = 0, twist = 0): void {
  const w = p.legs[i];
  w.l = fold;
  w.out = lift;
  w.a = sweep;
  p.earOut[i] = hand;
  p.earBack[i] = twist;
}
export function setWings(p: BeastPose, fold: number, lift = 0, hand = 0, sweep = 0, twist = 0): void {
  setWing(p, 0, fold, lift, hand, sweep, twist);
  setWing(p, 1, fold, lift, hand, sweep, twist);
}
/** 1 is the whole fan, 0.2 a closed tail. */
export const setTail = (p: BeastPose, spread: number): void => void (p.legs[0].plant = spread);
/** Moves the whole bird sideways, for one that lies on the snow. */
export const setAside = (p: BeastPose, metres: number): void => void (p.legs[1].plant = 1 + metres);

const FROM = new Matrix4();
const INTO = new Matrix4();
const T = new Matrix4();
const WING = [0, 1].map((i) => [BONE.upper[i], BONE.lower[i], BONE.foot[i], BONE.ear[i]]);
const LOCAL = Array.from({ length: 4 }, () => new Matrix4());

/** Rotation by twist, then sweep, then lift, with the bone's pivot moved from rest (u, v, w) to (x, y, z). */
function place(m: Matrix4, lift: number, sweep: number, twist: number, x: number, y: number, z: number, u: number, v: number, w: number): void {
  const cz = Math.cos(lift),
    sz = Math.sin(lift),
    cy = Math.cos(sweep),
    sy = Math.sin(sweep),
    cx = Math.cos(twist),
    sx = Math.sin(twist);
  const a = cz * cy,
    b = cz * sy * sx - sz * cx,
    c = cz * sy * cx + sz * sx,
    d = sz * cy,
    e = sz * sy * sx + cz * cx,
    f = sz * sy * cx - cz * sx,
    g = -sy,
    h = cy * sx,
    i = cy * cx;
  m.set(a, b, c, x - (a * u + b * v + c * w), d, e, f, y - (d * u + e * v + f * w), g, h, i, z - (g * u + h * v + i * w), 0, 0, 0, 1);
}

function solveWing(at: Vector3[], p: BeastPose, i: number, fit: WingFit, bones: Matrix4[]): void {
  const leg = p.legs[i];
  const f = Math.min(1, Math.max(0, leg.l));
  const hand = p.earOut[i];
  const S = at[BONE.upper[1]],
    E = at[BONE.lower[1]],
    W = at[BONE.foot[1]];
  const c = Math.cos(fit.tilt),
    s = Math.sin(fit.tilt);
  const eu = E.x - S.x,
    ev = (E.y - S.y) * c + (E.z - S.z) * s,
    ew = (E.z - S.z) * c - (E.y - S.y) * s;
  const wu = W.x - S.x,
    wv = (W.y - S.y) * c + (W.z - S.z) * s,
    ww = (W.z - S.z) * c - (W.y - S.y) * s;
  const k = 1 + (fit.arm - 1) * f;
  const twist = p.earBack[i] + fit.taper[0] * f,
    tuck = p.earBack[i] + fit.taper[1] * f;
  const sweep = leg.a * (1 - f);
  const a = leg.out - fit.roll[0] * f,
    b = leg.out + hand * 0.4 - fit.roll[1] * f,
    d = leg.out + hand - fit.roll[2] * f;
  const [x, y, z] = fit.shift;
  place(LOCAL[0], a, sweep - fit.root * f, twist, x * f, y * f, z * f, 0, 0, 0);
  // where the elbow and the wrist end up: each hangs from the bone before it, shortened as the arm closes
  const e0 = LOCAL[0].elements;
  const ex = x * f + k * (e0[0] * eu + e0[4] * ev + e0[8] * ew),
    ey = y * f + k * (e0[1] * eu + e0[5] * ev + e0[9] * ew),
    ez = z * f + k * (e0[2] * eu + e0[6] * ev + e0[10] * ew);
  place(LOCAL[1], b, sweep - (fit.root + fit.inner) * 0.5 * f, (twist + tuck) / 2, ex, ey, ez, eu, ev, ew);
  const e1 = LOCAL[1].elements;
  const du = wu - eu,
    dv = wv - ev,
    dw = ww - ew;
  const hx = ex + k * (e1[0] * du + e1[4] * dv + e1[8] * dw),
    hy = ey + k * (e1[1] * du + e1[5] * dv + e1[9] * dw),
    hz = ez + k * (e1[2] * du + e1[6] * dv + e1[10] * dw);
  place(LOCAL[2], d, sweep - fit.inner * f, tuck, hx, hy, hz, wu, wv, ww);
  place(LOCAL[3], d, sweep * 1.4 - fit.outer * f, tuck, hx, hy, hz, wu, wv, ww);
  INTO.set(1, 0, 0, S.x, 0, c, -s, S.y, 0, s, c, S.z, 0, 0, 0, 1);
  FROM.copy(INTO).invert();
  for (let n = 0; n < 4; n++) {
    T.multiplyMatrices(INTO, LOCAL[n]).multiply(FROM);
    if (!i) {
      const m = T.elements;
      m[1] = -m[1];
      m[2] = -m[2];
      m[4] = -m[4];
      m[8] = -m[8];
      m[12] = -m[12];
    }
    bones[WING[i][n]].multiplyMatrices(bones[BONE.chest], T);
  }
}

/** Pose to bones for a bird: `solveBeast` for the body, head and legs, then the wings and the tail's fan. */
export const birdSolver =
  (fit: WingFit): typeof solveBeast =>
  (body: BeastData, p: BeastPose, bones: Matrix4[]): void => {
    solveBeast(body, p, bones);
    const at = body.pivots;
    solveWing(at, p, 0, fit, bones);
    solveWing(at, p, 1, fit, bones);
    const spread = p.legs[0].plant;
    for (let r = 0; r < 3; r++) {
      bones[BONE.tail].elements[r] *= spread;
      bones[BONE.tailTip].elements[r] *= spread;
    }
    const aside = p.legs[1].plant - 1;
    if (aside) for (let b = 0; b < BONES; b++) bones[b].elements[12] += aside;
  };

/** What `birdPose` reads from an animal. */
export type BirdState = Pick<
  Animal,
  "state" | "st" | "v" | "vy" | "alt" | "phase" | "seed" | "flap" | "pitch" | "roll" | "tx" | "tz" | "x" | "z" | "wings" | "beat"
>;

export interface BirdHabit {
  fit: WingFit;
  /** Wing beats, radians per second. */
  rate: number;
  /** How far the wings swing up and down, and around which height. */
  swing: number;
  middle: number;
  /** Lift of the wings when gliding. */
  glide: number;
  /** Rise and fall of the body with each beat, metres. */
  heave: number;
  /** Neck and head in flight. */
  neck: number;
  head: number;
  /** Tail spread at rest and in flight. */
  tailRest: number;
  tailFly: number;
  /** Turn of the tail in flight, down positive. */
  tailTurn: number;
  /** Swing of the legs when walking, 0 for a bird that hops. */
  step: number;
  hop: number;
  /** Half its width, metres: how deep it lies when dead. */
  half: number;
}

const TAU = Math.PI * 2;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const ease = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const roll = (n: number): number => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};
/** A bird looks around in jerks: it holds still and then turns its head at once. -1..1 */
export function glance(t: number, seed: number, pace = 0.9): number {
  const k = t * pace + seed * 17;
  const n = Math.floor(k);
  return mix(roll(n), roll(n + 1), ease(0.86, 1, k - n));
}
export const airborne = (a: Pick<Animal, "kind" | "state" | "alt" | "flap">): boolean =>
  a.state !== "dead" && (a.kind === "owl" ? a.state === "fly" || a.state === "glide" : a.alt > 0.03 || a.flap > 0.3);

function step(p: BeastPose, a: BirdState, h: BirdHabit): void {
  const going = Math.min(1, a.v / 0.25);
  if (going < 0.05 || !(h.step || h.hop)) return;
  if (!h.step) {
    const k = Math.abs(Math.sin(a.phase / 2));
    hop(p, h, k * going);
    return;
  }
  const at = a.phase / TAU;
  for (let i = 0; i < 2; i++) {
    const f = (((at + i * 0.5) % 1) + 1) % 1;
    const L = p.legs[2 + i];
    L.a = h.step * going * (f < 0.6 ? 1 - f / 0.3 : -Math.cos(((f - 0.6) / 0.4) * Math.PI));
    L.l = f < 0.6 ? 0 : Math.sin(((f - 0.6) / 0.4) * Math.PI) * 0.5 * going;
  }
  // the head is thrown forward and then waits for the body
  const b = (at * 2) % 1;
  p.neck -= going * 0.16 * (b < 0.3 ? b / 0.3 : 1 - (b - 0.3) / 0.7);
  p.head += going * 0.12 * (b < 0.3 ? b / 0.3 : 1 - (b - 0.3) / 0.7);
}
export function hop(p: BeastPose, h: BirdHabit, k: number): void {
  p.lower -= h.hop * k;
  p.hips -= 0.12 * k;
  for (let i = 2; i < 4; i++) {
    p.legs[i].plant = 1 - Math.min(1, k * 3);
    p.legs[i].a = 0.25 * k;
    p.legs[i].l = 0.25 * k;
  }
}

/** Shot: on its side with the upper wing fallen open behind it, neck and feet slack. `a.roll` turns it over. */
function limp(p: BeastPose, a: BirdState, h: BirdHabit): void {
  const down = Math.min(1, Math.abs(a.roll) / 1.45);
  const under = a.roll > 0 ? 0 : 1;
  const shut = 1 - 0.6 * a.wings;
  setWing(p, under, mix(shut, 0.94, down));
  setWing(p, 1 - under, mix(shut, 0.3, down), 1.5 * down, 0.45 * down, -0.25 * down);
  setTail(p, mix(h.tailRest, 0.4, down));
  setAside(p, Math.sign(a.roll) * h.half * down);
  p.hips = -h.fit.tilt * 0.7 * down;
  p.neck = -0.75 * down;
  p.neckYaw = 0.5 * down * (under ? -1 : 1);
  p.head = -0.3 * down;
  p.jaw = 0.18 * down;
  for (let i = 2; i < 4; i++) {
    p.legs[i].plant = 1 - down;
    p.legs[i].a = (-0.5 - i * 0.16) * down;
    p.legs[i].l = (0.5 + (i - 2) * 0.3) * down;
  }
}

/** Beating, gliding, taking off and landing over whatever the bird did on the ground. `a.wings` says how far they are open. */
function fly(p: BeastPose, a: BirdState, t: number, h: BirdHabit): void {
  const open = a.wings;
  if (open < 0.004) return;
  const beat = a.beat;
  const at = t * h.rate + a.seed * 10;
  const c = Math.cos(at),
    s = Math.sin(at);
  const swing = h.swing * beat * open;
  const lift = (h.glide * (1 - beat) + h.middle * beat) * open + swing * c;
  const flex = Math.max(0, -s) * 0.42 * beat;
  const near = a.state === "glide" ? 1 - ease(0.4, 3.5, Math.hypot(a.tx - a.x, a.tz - a.z)) : a.vy < 0 ? 1 - ease(0.1, 1.4, a.alt) : 0;
  const landing = near * open;
  setWings(
    p,
    1 - ease(0, 0.9, open) * (1 - flex),
    lift + landing * 0.25,
    (0.06 * (1 - beat) + 0.75 * h.swing * s * beat) * open,
    (0.1 * beat * -c + 0.06) * open,
    (-0.3 * s * beat + landing * 0.25) * open,
  );
  p.lower = mix(p.lower, h.heave * s * beat, open);
  p.hips = mix(p.hips, -h.fit.tilt + 0.1 * beat + landing * 0.45, open);
  p.chest *= 1 - open;
  p.neck = mix(p.neck, h.neck - landing * 0.2, open);
  p.head = mix(p.head, h.head - landing * 0.2, open);
  p.neckYaw *= 1 - open * 0.8;
  p.headYaw *= 1 - open * 0.8;
  p.headRoll *= 1 - open;
  p.tail = mix(p.tail, h.tailTurn - 0.05 * s * beat + landing * 0.35, open);
  setTail(p, mix(p.legs[0].plant, mix(h.tailFly, 1, landing), open));
  for (let i = 2; i < 4; i++) {
    const L = p.legs[i];
    L.plant = mix(L.plant, 0, ease(0, 0.5, open));
    L.a = mix(L.a, mix(-1.25, 0.75, landing), open);
    L.l = mix(L.l, mix(1, 0.15, landing), open);
  }
}

/** Everything the birds have in common. `ground` adds what this one does with its feet on something. */
export function birdPose(p: BeastPose, a: BirdState, t: number, h: BirdHabit, ground: (p: BeastPose, a: BirdState, t: number) => void): void {
  if (a.state === "dead") {
    limp(p, a, h);
    return;
  }
  setWings(p, 1);
  setTail(p, h.tailRest);
  const u = t + a.seed * 40;
  p.chest = 0.012 * Math.sin(u * 2.1);
  if (a.wings < 0.99) {
    step(p, a, h);
    ground(p, a, t);
  }
  fly(p, a, t, h);
}
