import { spotGap, type InteractionSpot } from "../world/spots";
import type { InteractionKind } from "./points";

export const MARKS = {
  max: 4,
  far: 26,
  doorFar: 16,
  fadeFar: 6,
  fadeIn: 3,
  coneCos: 0.42,
  dim: 0.45,
  questR: 3,
  glyphFar: 9,
  glyphNear: 6,
} as const;

export interface SelectablePoint {
  x: number;
  z: number;
  kind: InteractionKind;
  ax: number;
  az: number;
  reach: number;
  zone?: InteractionSpot;
}

export function reachGap(p: SelectablePoint, x: number, z: number): number {
  return p.zone ? spotGap(p.zone, x, z) : Math.hypot(p.ax - x, p.az - z) - p.reach;
}

export interface MarkView {
  px: number;
  pz: number;
  cx: number;
  cz: number;
  fx: number;
  fz: number;
}

export interface MarkPick {
  i: number;
  alpha: number;
  glyph: number;
  dist: number;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function riding(mode: string, onTour: boolean): boolean {
  return onTour || mode === "lift" || mode === "crashed";
}

const FAST = 5.5;
const FAST_CAR = 3;

export function tooFast(mode: string, speed: number, carried: boolean): boolean {
  const v = Math.abs(speed);
  if (mode === "drive") return v > FAST_CAR;
  return (carried || mode === "ski") && v > FAST;
}

export function markStrength(d: number, fromReach: number, far: number = MARKS.far): number {
  return smooth(0, MARKS.fadeIn, fromReach) * (1 - smooth(far - MARKS.fadeFar, far, d));
}

const _score = new Float64Array(MARKS.max);

export function selectMarks(
  pts: readonly SelectablePoint[],
  v: MarkView,
  levelOf: (i: number) => number,
  quest: Float32Array,
  questN: number,
  out: MarkPick[],
): number {
  let n = 0;
  const cap = Math.min(MARKS.max, out.length);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const far = p.kind === "door" ? MARKS.doorFar : MARKS.far;
    const dx = p.x - v.px,
      dz = p.z - v.pz;
    if (Math.abs(dx) > far || Math.abs(dz) > far) continue;
    const d = Math.hypot(dx, dz);
    const strength = markStrength(d, reachGap(p, v.px, v.pz), far);
    if (strength < 0.01) continue;
    const ex = p.x - v.cx,
      ez = p.z - v.cz;
    const ed = Math.hypot(ex, ez);
    const facing = ed < 0.5 ? 1 : (ex * v.fx + ez * v.fz) / ed;
    if (facing < MARKS.coneCos) continue;
    let byQuest = false;
    for (let q = 0; q < questN; q++)
      if (Math.hypot(quest[q * 2] - p.x, quest[q * 2 + 1] - p.z) < MARKS.questR) {
        byQuest = true;
        break;
      }
    if (byQuest) continue;
    const level = levelOf(i);
    if (level <= 0) continue;
    const score = (d / (0.35 + 0.65 * facing)) * (p.kind === "door" ? 1.6 : 1) * (level < 1 ? 1.4 : 1);
    if (n === cap && score >= _score[n - 1]) continue;
    let k = n < cap ? n++ : n - 1;
    while (k > 0 && _score[k - 1] > score) {
      _score[k] = _score[k - 1];
      const o = out[k];
      out[k] = out[k - 1];
      out[k - 1] = o;
      k--;
    }
    _score[k] = score;
    const o = out[k];
    o.i = i;
    o.alpha = strength * Math.min(1, level < 1 ? MARKS.dim : 1);
    o.glyph = 1 - smooth(MARKS.glyphNear, MARKS.glyphFar, d);
    o.dist = d;
  }
  return n;
}
