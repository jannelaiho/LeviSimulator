import { Matrix4, type Vector3 } from "three";
import { BONE, BONES, type BeastData } from "./data";

export interface LegPose {
  /** Swing of the whole leg, forward positive. */
  a: number;
  /** How far the foot is lifted, 0..1. */
  l: number;
  /** Outwards from the body. */
  out: number;
  /** 1 keeps the foot on the ground whatever the body does, 0 lets the leg hang from the body. */
  plant: number;
}
export interface BeastPose {
  lower: number;
  hips: number;
  chest: number;
  chestYaw: number;
  neck: number;
  neckYaw: number;
  head: number;
  headYaw: number;
  headRoll: number;
  jaw: number;
  earBack: [number, number];
  earOut: [number, number];
  tail: number;
  tailYaw: number;
  /** Front left, front right, hind left, hind right. */
  legs: [LegPose, LegPose, LegPose, LegPose];
}

const leg = (): LegPose => ({ a: 0, l: 0, out: 0, plant: 1 });
export const newBeastPose = (): BeastPose => ({
  lower: 0,
  hips: 0,
  chest: 0,
  chestYaw: 0,
  neck: 0,
  neckYaw: 0,
  head: 0,
  headYaw: 0,
  headRoll: 0,
  jaw: 0,
  earBack: [0, 0],
  earOut: [0, 0],
  tail: 0,
  tailYaw: 0,
  legs: [leg(), leg(), leg(), leg()],
});

export function resetBeastPose(p: BeastPose): BeastPose {
  p.lower = p.hips = p.chest = p.chestYaw = p.neck = p.neckYaw = p.head = p.headYaw = p.headRoll = p.jaw = p.tail = p.tailYaw = 0;
  p.earBack[0] = p.earBack[1] = p.earOut[0] = p.earOut[1] = 0;
  for (const l of p.legs) {
    l.a = l.l = l.out = 0;
    l.plant = 1;
  }
  return p;
}

const R = new Matrix4();
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

/** Turns `parent` about `pivot` of a child bone: yaw, then outward roll, then pitch. */
function joint(out: Matrix4, parent: Matrix4, from: Vector3, to: Vector3, pitch: number, yaw: number, roll: number, dy = 0, dz = 0): void {
  const cx = Math.cos(pitch),
    sx = Math.sin(pitch),
    cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    cz = Math.cos(roll),
    sz = Math.sin(roll);
  const e = R.elements;
  e[0] = cy * cz;
  e[1] = sz;
  e[2] = -sy * cz;
  e[4] = -cy * sz * cx + sy * sx;
  e[5] = cz * cx;
  e[6] = sy * sz * cx + cy * sx;
  e[8] = cy * sz * sx + sy * cx;
  e[9] = -cz * sx;
  e[10] = -sy * sz * sx + cy * cx;
  e[12] = to.x - from.x;
  e[13] = to.y - from.y + dy;
  e[14] = to.z - from.z + dz;
  out.multiplyMatrices(parent, R);
}

const ORIGIN = { x: 0, y: 0, z: 0 } as Vector3;
const IDENTITY = new Matrix4();
/** Angle of a leg segment from straight down, forward positive. */
const lean = (from: Vector3, to: Vector3): number => Math.atan2(from.z - to.z, from.y - to.y);
const span = (a: Vector3, b: Vector3): number => Math.hypot(a.y - b.y, a.z - b.z);
const corner = (near: number, d: number, far: number): number => Math.acos(clamp((near * near + d * d - far * far) / (2 * near * d), -1, 1));
/** The middle joint of a front leg sculpted well behind the line from shoulder to foot is an elbow, and folds backwards. */
const elbowed = (top: Vector3, mid: Vector3, foot: Vector3): boolean =>
  mid.z - top.z - ((foot.z - top.z) * (top.y - mid.y)) / (top.y - foot.y) > 0.05 * (top.y - foot.y);
const LIFT = 0.32;
const SLIDE = 0.12;

/** Where every bone is, in the animal's own space. `bones[b]` maps the sculpted body to the posed one. */
export function solveBeast(body: BeastData, p: BeastPose, bones: Matrix4[]): void {
  const at = body.pivots;
  joint(bones[BONE.hips], IDENTITY, ORIGIN, at[BONE.hips], p.hips, 0, 0, -p.lower);
  joint(bones[BONE.chest], bones[BONE.hips], at[BONE.hips], at[BONE.chest], p.chest, p.chestYaw, 0);
  joint(bones[BONE.neck], bones[BONE.chest], at[BONE.chest], at[BONE.neck], p.neck * 0.6, p.neckYaw * 0.5, 0);
  joint(bones[BONE.nape], bones[BONE.neck], at[BONE.neck], at[BONE.nape], p.neck * 0.4, p.neckYaw * 0.5, 0);
  joint(bones[BONE.head], bones[BONE.nape], at[BONE.nape], at[BONE.head], p.head, p.headYaw, p.headRoll);
  joint(bones[BONE.jaw], bones[BONE.head], at[BONE.head], at[BONE.jaw], -p.jaw, 0, 0);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    joint(bones[BONE.ear[i]], bones[BONE.head], at[BONE.head], at[BONE.ear[i]], p.earBack[i] * 0.5, p.earBack[i] * -side, p.earOut[i] * side);
  }
  joint(bones[BONE.tail], bones[BONE.hips], at[BONE.hips], at[BONE.tail], p.tail, p.tailYaw, 0);
  joint(bones[BONE.tailTip], bones[BONE.tail], at[BONE.tail], at[BONE.tailTip], p.tail * 0.6, p.tailYaw * 0.6, 0);
  for (let k = 0; k < 4; k++) limb(at, p, k, bones);
  for (let b = 0; b < BONES; b++) {
    const e = bones[b].elements;
    const v = at[b];
    for (let r = 0; r < 3; r++) e[12 + r] -= e[r] * v.x + e[4 + r] * v.y + e[8 + r] * v.z;
  }
}

function limb(at: Vector3[], p: BeastPose, k: number, bones: Matrix4[]): void {
  const front = k < 2;
  const u = BONE.upper[k],
    w = BONE.lower[k],
    f = BONE.foot[k];
  const from = front ? BONE.chest : BONE.hips;
  const parent = bones[from].elements;
  const pitch = front ? p.hips + p.chest : p.hips;
  const L = p.legs[k];
  const top = at[u],
    knee = at[w],
    foot = at[f],
    base = at[from];
  const rest = span(top, foot);
  const upper = span(top, knee),
    lower = span(knee, foot);
  const y = parent[1] * (top.x - base.x) + parent[5] * (top.y - base.y) + parent[9] * (top.z - base.z) + parent[13];
  const hang = lean(top, foot) + L.a;
  const angle = hang + pitch * (1 - L.plant);
  const drop = (y - foot.y - L.l * LIFT * rest) / Math.max(0.35, Math.cos(angle));
  const loose = rest * (1 - 0.55 * L.l);
  const want = Math.max(rest * 0.35, loose + (drop - loose) * L.plant);
  const reach = Math.min(want, (upper + lower) * 0.999);
  const slide = Math.min(want - reach, SLIDE * rest);
  const bend = front && !elbowed(top, knee, foot) ? 1 : -1;
  const turnUpper = angle + bend * corner(upper, reach, lower) - lean(top, knee);
  const turnLower = angle - bend * corner(lower, reach, upper) - lean(knee, foot);
  const roll = L.out * (k % 2 ? 1 : -1);
  const trail = Math.min(0, L.a + 0.22) * 0.9 - L.l * 0.75;
  const turnFoot = turnLower * (1 - L.plant) * 0.8 + trail;
  joint(bones[u], bones[from], base, top, turnUpper - pitch, 0, roll, -Math.cos(angle - pitch) * slide, -Math.sin(angle - pitch) * slide);
  joint(bones[w], bones[u], top, knee, turnLower - turnUpper, 0, 0);
  joint(bones[f], bones[w], knee, foot, turnFoot - turnLower, 0, 0);
}
