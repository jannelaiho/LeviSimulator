/**
 * Which interaction points get a mark this moment, and how strongly: within range and in view, nearest and
 * most in front first, capped, faded out as the player comes within reach (where the E prompt takes over) and
 * dropped where a quest giver already shows its own mark. Pure: no three.js, no DOM, nothing allocated.
 */
import { spotGap, type InteractionSpot } from "../world/spots";
import type { InteractionKind } from "./points";

/** Tunables (metres unless said otherwise). */
export const MARKS = {
  /** marks on screen at once */
  max: 4,
  /** nothing beyond this from the player */
  far: 26,
  /** venue doors only within this (a street of doors would otherwise fill the cap) */
  doorFar: 16,
  /** fully faded in this far inside `far` */
  fadeFar: 6,
  /** full strength this far beyond the point's own E reach (gone at the reach, where the prompt takes over) */
  fadeIn: 3,
  /** cos of the half-angle of the view cone (≈ 65°); outside it a point is out of view */
  coneCos: 0.42,
  /** strength of a point that can be used but is no help right now */
  dim: 0.45,
  /** a quest mark within this of a point stands in for it */
  questR: 3,
  /** the kind glyph fades in between these */
  glyphFar: 9,
  glyphNear: 6,
} as const;

export interface SelectablePoint {
  x: number;
  z: number;
  kind: InteractionKind;
  /** where its E action measures from, and its reach (m) */
  ax: number;
  az: number;
  reach: number;
  /** used from in front: E is offered in this zone instead of within `reach` of (ax, az) */
  zone?: InteractionSpot;
}

/** How far (x, z) is from where the point's E prompt can show: 0 or below is in reach. */
export function reachGap(p: SelectablePoint, x: number, z: number): number {
  return p.zone ? spotGap(p.zone, x, z) : Math.hypot(p.ax - x, p.az - z) - p.reach;
}

/** Where the player is and where the camera looks (horizontal, unit length). */
export interface MarkView {
  px: number;
  pz: number;
  cx: number;
  cz: number;
  fx: number;
  fz: number;
}

/** One chosen mark; `out` entries are reused objects. */
export interface MarkPick {
  i: number;
  alpha: number;
  /** 0..1: how much of the kind glyph shows instead of the plain dot */
  glyph: number;
  dist: number;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Whether the player is being carried along a set path, where nothing can be used: a chairlift, a crash, or a
 * tour (husky, reindeer or aurora sled), which pins the player and reports no speed of its own.
 */
export function riding(mode: string, onTour: boolean): boolean {
  return onTour || mode === "lift" || mode === "crashed";
}

/** carried (skis, a sled, a reindeer) faster than this, m/s, the marks would be noise */
const FAST = 5.5;
/** at the wheel faster than this, m/s, nothing outside is usable */
const FAST_CAR = 3;

/**
 * Whether the player moves too fast for marks. On foot never, a sprint included: the player chose to run past.
 * `carried` is a ride that keeps mode "walk" and sets the speed (a ridden reindeer, a sled hill sled).
 */
export function tooFast(mode: string, speed: number, carried: boolean): boolean {
  const v = Math.abs(speed);
  if (mode === "drive") return v > FAST_CAR;
  return (carried || mode === "ski") && v > FAST;
}

/**
 * Strength by distance: 0 within E reach (`fromReach` = metres from where the action measures, less its reach,
 * so 0 or below is in reach), 1 from `fadeIn` beyond it, back to 0 at `far` metres from the mark.
 */
export function markStrength(d: number, fromReach: number, far: number = MARKS.far): number {
  return smooth(0, MARKS.fadeIn, fromReach) * (1 - smooth(far - MARKS.fadeFar, far, d));
}

const _score = new Float64Array(MARKS.max);

/**
 * Fill `out[0..n)` with the marks to show, best first; returns n. `levelOf(i)` is 1 for usable, between 0 and 1
 * for usable but no help now (drawn dimmer), 0 for not usable (no mark); it is only asked for points in range
 * and in view. `quest` holds x, z pairs of the quest marks showing now.
 */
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
    // nearer and more in front ranks first; doors and dim points give way to the rest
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
