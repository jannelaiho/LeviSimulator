/**
 * (tours) Polyline paths for the tour trails: resampled every STEP metres, with distance lookups. Pure data, no three.js.
 * A closed path wraps: s is taken modulo its length.
 */
import type { Pt } from "../types";

export const STEP = 2;

export interface TPath {
  xs: Float32Array;
  zs: Float32Array;
  /** cumulative length at each station (closed paths: the closing segment adds len - cum[n - 1]) */
  cum: Float32Array;
  len: number;
  closed: boolean;
}

export interface PathPt {
  x: number;
  z: number;
  /** unit tangent */
  tx: number;
  tz: number;
}
export interface PathHit {
  /** distance along the path */
  s: number;
  /** distance from the centre line */
  d: number;
  /** signed lateral offset, + = right of the direction of travel (right = (-tz, tx)) */
  u: number;
}

/** Catmull-Rom through the control points, sampled roughly every `step` m. */
export function spline(ctrl: Pt[], closed: boolean, step = STEP): Pt[] {
  const n = ctrl.length;
  const out: Pt[] = [];
  const P = (i: number): Pt => (closed ? ctrl[((i % n) + n) % n] : ctrl[Math.max(0, Math.min(n - 1, i))]);
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = P(i - 1),
      p1 = P(i),
      p2 = P(i + 1),
      p3 = P(i + 2);
    const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const k = Math.max(2, Math.ceil(L / step));
    for (let j = 0; j < k; j++) {
      const t = j / k,
        t2 = t * t,
        t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  if (!closed) out.push(ctrl[n - 1]);
  return out;
}

/** Resample a polyline at a fixed step (closed: the last point does not repeat the first). */
export function resample(pts: Pt[], closed: boolean, step = STEP): Pt[] {
  const src = closed ? [...pts, pts[0]] : pts;
  let total = 0;
  for (let i = 1; i < src.length; i++) total += Math.hypot(src[i][0] - src[i - 1][0], src[i][1] - src[i - 1][1]);
  const n = Math.max(2, Math.round(total / step));
  const ds = total / n;
  const out: Pt[] = [];
  let i = 1,
    acc = 0;
  for (let k = 0; k < (closed ? n : n + 1); k++) {
    const want = k * ds;
    while (i < src.length - 1 && acc + Math.hypot(src[i][0] - src[i - 1][0], src[i][1] - src[i - 1][1]) < want) {
      acc += Math.hypot(src[i][0] - src[i - 1][0], src[i][1] - src[i - 1][1]);
      i++;
    }
    const a = src[i - 1],
      b = src[i];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t = Math.max(0, Math.min(1, (want - acc) / L));
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

export function makePath(pts: Pt[], closed: boolean): TPath {
  const n = pts.length;
  const xs = new Float32Array(n),
    zs = new Float32Array(n),
    cum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    xs[i] = pts[i][0];
    zs[i] = pts[i][1];
    if (i) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  }
  const len = cum[n - 1] + (closed ? Math.hypot(xs[0] - xs[n - 1], zs[0] - zs[n - 1]) : 0);
  return { xs, zs, cum, len, closed };
}

/** s wrapped (closed) or clamped (open) into the path */
export function wrapS(p: TPath, s: number): number {
  if (p.closed) return ((s % p.len) + p.len) % p.len;
  return s < 0 ? 0 : s > p.len ? p.len : s;
}

/** Point + tangent at distance s. */
export function pathAt(p: TPath, s: number, o: PathPt): PathPt {
  s = wrapS(p, s);
  const n = p.xs.length;
  // stations are (nearly) evenly spaced: guess, then walk
  let i = Math.min(n - 1, Math.max(0, Math.floor((s / p.len) * (p.closed ? n : n - 1))));
  while (i > 0 && p.cum[i] > s) i--;
  while (i < n - 1 && p.cum[i + 1] <= s) i++;
  const j = i + 1 < n ? i + 1 : p.closed ? 0 : i;
  const ax = p.xs[i],
    az = p.zs[i],
    bx = p.xs[j],
    bz = p.zs[j];
  const L = Math.hypot(bx - ax, bz - az);
  if (L < 1e-6) {
    const k = Math.max(0, i - 1);
    const l2 = Math.hypot(ax - p.xs[k], az - p.zs[k]) || 1;
    o.x = ax;
    o.z = az;
    o.tx = (ax - p.xs[k]) / l2;
    o.tz = (az - p.zs[k]) / l2;
    return o;
  }
  const t = Math.min(1, (s - p.cum[i]) / L);
  o.x = ax + (bx - ax) * t;
  o.z = az + (bz - az) * t;
  // smoothed tangent: blend the neighbouring segment directions so headings don't step at stations
  const h = i > 0 ? i - 1 : p.closed ? n - 1 : i;
  const k = j + 1 < n ? j + 1 : p.closed ? (j + 1) % n : j;
  const t0x = bx - p.xs[h],
    t0z = bz - p.zs[h],
    t1x = p.xs[k] - ax,
    t1z = p.zs[k] - az;
  let tx = t0x + (t1x - t0x) * t,
    tz = t0z + (t1z - t0z) * t;
  const tl = Math.hypot(tx, tz);
  if (tl < 1e-6) (tx = bx - ax), (tz = bz - az);
  const l = Math.hypot(tx, tz) || 1;
  o.tx = tx / l;
  o.tz = tz / l;
  return o;
}

/**
 * Nearest point of the path to (x, z). With `near` (a distance along the path) only stations within ±win m of it
 * are searched (cheap per-tick tracking that cannot jump to another part of a loop).
 */
export function pathNear(p: TPath, x: number, z: number, o: PathHit, near = -1, win = 40): PathHit {
  const n = p.xs.length;
  const segs = p.closed ? n : n - 1;
  let i0 = 0,
    cnt = segs;
  if (near >= 0) {
    const per = p.len / segs;
    const c = Math.floor(wrapS(p, near) / per);
    const w = Math.ceil(win / per);
    i0 = c - w;
    cnt = Math.min(segs, 2 * w + 1);
  }
  let best = Infinity;
  o.s = 0;
  o.d = Infinity;
  o.u = 0;
  for (let q = 0; q < cnt; q++) {
    let i = i0 + q;
    if (p.closed) i = ((i % segs) + segs) % segs;
    else if (i < 0 || i >= segs) continue;
    const j = (i + 1) % n;
    const ax = p.xs[i],
      az = p.zs[i],
      dx = p.xs[j] - ax,
      dz = p.zs[j] - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const ex = x - ax - dx * t,
      ez = z - az - dz * t;
    const d2 = ex * ex + ez * ez;
    if (d2 < best) {
      best = d2;
      const l = Math.sqrt(l2);
      o.s = p.cum[i] + t * l;
      o.d = Math.sqrt(d2);
      o.u = (-dz * ex + dx * ez) / l; // right = (-tz, tx)
    }
  }
  return o;
}

/** signed curvature (1/m, + = turning right) around distance s, over a ±span m chord */
export function curvatureAt(p: TPath, s: number, span = 5): number {
  pathAt(p, s - span, A);
  pathAt(p, s + span, B);
  const cr = A.tx * B.tz - A.tz * B.tx; // sin of the heading change; + = turning right (x east, z south)
  return Math.asin(Math.max(-1, Math.min(1, cr))) / (2 * span);
}
const A: PathPt = { x: 0, z: 0, tx: 1, tz: 0 },
  B: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
