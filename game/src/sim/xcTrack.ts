/**
 * (xc) Cross-country ski track network (latu): the OSM `type: "nordic"` pistes, smoothed and resampled, with a
 * spatial grid for "which track am I on" queries. Pure data, no three.js: the sim (sim/xc.ts), the track renderer
 * (world/xcTracks.ts), the NPC skiers (npc/xcSkiers.ts) and the maps all read the same layout, so the grooves you
 * see are the grooves that steer you.
 *
 * Cross-section (u = metres to the RIGHT of the trail's drawing direction, right = (-tz, tx)):
 *   wide trail:   |  skate lane  u -HW..UC-0.65  | classic pair centred on UC (two grooves at UC ± GAUGE) |
 *   narrow trail: classic pair centred on u = 0, no skate lane.
 */
import { Obstacles, routeTrail } from "./xcRoute"; // (xc) trail routing around the village
import type { Pt, WorldFeatures } from "../types";

/** (xc) feature flag: cross-country skiing (rental items, tracks, XC movement, NPCs, wire bits). ON (set false to hide it all). */
export const XC_ENABLED: boolean = true || (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_XC === "1"; // test builds: VITE_XC=1 npx vite build

/** half width of a wide (classic + skate) / narrow (classic only) trail, m */
export const HW_WIDE = 3.4;
export const HW_NARROW = 1.25;
/** centre of the classic track pair on a wide trail (u) */
export const UC_WIDE = 1.75;
/** half the distance between the two grooves of a classic track (ski centre lines), m */
export const GAUGE = 0.115;
/** half width of a single groove (rendered), m */
export const GROOVE_HW = 0.055;
/** a trail at least this long gets a skate lane */
const WIDE_MIN_LEN = 240;
/** resample step along the smoothed centre line, m */
const STEP = 4;
const CELL = 40;
/** lit trails: named "valaistu" (lit), or within this distance of the village */
const LIT_NEAR = 680;
/** (xc) playable area: the world's invisible wall is at meta.size / 2 - 25 = 2675 m (world/queries.ts); trails are clipped a bit inside it */
const XC_EDGE = 2660;
export const VILLAGE: Pt = [-1433, -1826];

export interface XcTrail {
  id: string;
  name: string;
  xs: Float32Array;
  zs: Float32Array;
  /** cumulative length at each station */
  cum: Float32Array;
  len: number;
  wide: boolean;
  lit: boolean;
  hw: number;
  /** classic pair centre (u) */
  uc: number;
}

export interface XcHit {
  trail: number;
  seg: number;
  /** lateral offset (m, + = right of the drawing direction) */
  u: number;
  /** distance along the trail (m) */
  s: number;
  /** unit tangent (drawing direction) */
  tx: number;
  tz: number;
  hw: number;
  uc: number;
  wide: boolean;
  lit: boolean;
  /** 0 off the groomed corridor, 1 in the classic tracks, 2 skate lane, 3 groomed but between lanes / edge */
  lane: number;
  /** signed curvature (1/m, + = bends left of the drawing direction) */
  curv: number;
}

/** The timed loop: out along a lit trail to the turn, and back (gates in order, then the finish). */
export interface XcCourse {
  trail: number;
  /** course direction along the trail: +1 = increasing s, -1 = decreasing */
  dir: number;
  /** trail s of the start / finish */
  s0: number;
  /** out-leg length (m); total course = 2 * out */
  out: number;
  /** gate distances along the course (0..2*out], last = finish */
  gates: number[];
  start: { x: number; z: number; yaw: number };
  turn: { x: number; z: number };
}

export interface XcNet {
  trails: XcTrail[];
  /** total groomed length (m) */
  total: number;
  /** nearest track whose corridor (+ margin) contains x,z; null if none. `out` is reused. */
  at(x: number, z: number, out: XcHit, margin?: number): XcHit | null;
  /** position + tangent at trail s (clamped) */
  pointAt(trail: number, s: number, out: { x: number; z: number; tx: number; tz: number }): { x: number; z: number; tx: number; tz: number };
  course: XcCourse | null;
  /** world position on the course at course distance d (0..2*out, wraps the turn) + travel direction */
  coursePoint(d: number, out: { x: number; z: number; tx: number; tz: number }): { x: number; z: number; tx: number; tz: number };
  /** trail kota (warming hut with a fire) beside the course start */
  kota: { x: number; z: number; yaw: number } | null;
  /** trail map boards: trailheads near the village */
  boards: { x: number; z: number; yaw: number }[];
}

const CACHE = new WeakMap<WorldFeatures, XcNet>();

/** The track network for these features (built once, cached). */
export function xcNet(f: WorldFeatures): XcNet {
  let n = CACHE.get(f);
  if (!n) CACHE.set(f, (n = build(f)));
  return n;
}

/** (xc) the trails exactly as OSM draws them (no rerouting): for the routing audit / tests */
export function xcNetRaw(f: WorldFeatures): XcNet {
  return build(f, false);
}
const OBS = new WeakMap<WorldFeatures, Obstacles>();
/** (xc) buildings / roads / pistes / lift stations the trails keep clear of (cached) */
export function xcObstacles(f: WorldFeatures): Obstacles {
  let o = OBS.get(f);
  if (!o) OBS.set(f, (o = new Obstacles(f)));
  return o;
}

/** chaikin output -> points every STEP m + cumulative length */
function resampleTrail(sm: Pt[]): { pts: Pt[]; xs: number[]; zs: number[]; cum: number[]; len: number } | null {
  const xs: number[] = [sm[0][0]], zs: number[] = [sm[0][1]], cum: number[] = [0];
  let acc = 0, carry = 0;
  for (let i = 1; i < sm.length; i++) {
    const [ax, az] = sm[i - 1], [bx, bz] = sm[i];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 1e-4) continue;
    let d = STEP - carry;
    while (d < l) {
      xs.push(ax + ((bx - ax) * d) / l);
      zs.push(az + ((bz - az) * d) / l);
      cum.push(acc + d);
      d += STEP;
    }
    carry = l - (d - STEP);
    acc += l;
  }
  if (acc - cum[cum.length - 1] > 0.3) {
    xs.push(sm[sm.length - 1][0]);
    zs.push(sm[sm.length - 1][1]);
    cum.push(acc);
  }
  if (xs.length < 2) return null;
  return { pts: xs.map((x, i) => [x, zs[i]] as Pt), xs, zs, cum, len: acc };
}

function chaikin(pts: Pt[], iters: number): Pt[] {
  let a = pts;
  for (let k = 0; k < iters && a.length > 2; k++) {
    const b: Pt[] = [a[0]];
    for (let i = 0; i < a.length - 1; i++) {
      const [x0, z0] = a[i], [x1, z1] = a[i + 1];
      b.push([x0 * 0.75 + x1 * 0.25, z0 * 0.75 + z1 * 0.25], [x0 * 0.25 + x1 * 0.75, z0 * 0.25 + z1 * 0.75]);
    }
    b.push(a[a.length - 1]);
    a = b;
  }
  return a;
}

function build(f: WorldFeatures, route = true): XcNet {
  const trails: XcTrail[] = [];
  let total = 0;
  const raw = f.pistes.filter((p) => p.type === "nordic" && !p.area && p.points.length >= 2);
  // lit: the named lit trail ("Valaistu kuntorata") and trails close to the village
  // split each way into its runs inside the playable area (some OSM ski trails run far beyond the map)
  const runs: { id: string; name: string; points: Pt[] }[] = [];
  for (const p of raw) {
    let cur: Pt[] = [];
    let k = 0;
    const flush = () => {
      if (cur.length >= 2) runs.push({ id: k++ ? `${p.id}#${k}` : p.id, name: p.name, points: cur });
      cur = [];
    };
    for (const q of p.points) {
      if (Math.abs(q[0]) < XC_EDGE && Math.abs(q[1]) < XC_EDGE) cur.push(q as Pt);
      else flush();
    }
    flush();
  }
  const obs = route ? xcObstacles(f) : null;
  for (const p of runs) {
    const sm = chaikin(p.points, 3);
    const r0 = resampleTrail(sm);
    if (!r0 || r0.len < 30) continue;
    const wide0 = r0.len >= WIDE_MIN_LEN;
    // (xc) keep the corridor clear of buildings / roads / pistes / lifts (src/sim/xcRoute.ts): reroute or cut
    const pieces: Pt[][] = obs ? routeTrail(obs, r0.pts, wide0 ? HW_WIDE : HW_NARROW, STEP) : [r0.pts];
    pieces.forEach((pc, k) => {
      const r = resampleTrail(pc);
      if (!r || r.len < 30) return;
      const { xs, zs, cum, len: acc } = r;
      let near = Infinity;
      for (let i = 0; i < xs.length; i += 3) near = Math.min(near, Math.hypot(xs[i] - VILLAGE[0], zs[i] - VILLAGE[1]));
      const wide = wide0 && acc >= 120;
      trails.push({
        id: pieces.length > 1 ? `${p.id}~${k}` : p.id,
        name: p.name,
        xs: Float32Array.from(xs),
        zs: Float32Array.from(zs),
        cum: Float32Array.from(cum),
        len: acc,
        wide,
        lit: /valaist/i.test(p.name) || near < LIT_NEAR,
        hw: wide ? HW_WIDE : HW_NARROW,
        uc: wide ? UC_WIDE : 0,
      });
      total += acc;
    });
  }

  // ---- grid of segments
  const half = 6000;
  const dim = Math.ceil((half * 2) / CELL);
  const cells = new Map<number, number[]>(); // cell -> packed (trail << 16 | seg)
  const ci = (v: number) => Math.max(0, Math.min(dim - 1, Math.floor((v + half) / CELL)));
  trails.forEach((t, ti) => {
    const m = t.hw + 3;
    for (let i = 0; i < t.xs.length - 1; i++) {
      const x0 = Math.min(t.xs[i], t.xs[i + 1]) - m, x1 = Math.max(t.xs[i], t.xs[i + 1]) + m;
      const z0 = Math.min(t.zs[i], t.zs[i + 1]) - m, z1 = Math.max(t.zs[i], t.zs[i + 1]) + m;
      for (let cz = ci(z0); cz <= ci(z1); cz++)
        for (let cx = ci(x0); cx <= ci(x1); cx++) {
          const k = cz * dim + cx;
          let l = cells.get(k);
          if (!l) cells.set(k, (l = []));
          l.push(ti * 65536 + i);
        }
    }
  });

  const at = (x: number, z: number, out: XcHit, margin = 1.5): XcHit | null => {
    const l = cells.get(ci(z) * dim + ci(x));
    if (!l) return null;
    let best = -1, bd = Infinity, bu = 0, bf = 0;
    for (let k = 0; k < l.length; k++) {
      const ti = (l[k] / 65536) | 0, i = l[k] & 65535;
      const t = trails[ti];
      const ax = t.xs[i], az = t.zs[i], dx = t.xs[i + 1] - ax, dz = t.zs[i + 1] - az;
      const L2 = dx * dx + dz * dz || 1;
      let fr = ((x - ax) * dx + (z - az) * dz) / L2;
      fr = fr < 0 ? 0 : fr > 1 ? 1 : fr;
      const px = ax + dx * fr - x, pz = az + dz * fr - z;
      const d2 = px * px + pz * pz;
      const lim = t.hw + margin;
      if (d2 < lim * lim && d2 < bd) {
        bd = d2;
        best = l[k];
        const L = Math.sqrt(L2);
        bu = ((x - ax) * -dz + (z - az) * dx) / L; // + = right of (dx, dz): right = (-dz, dx)
        bf = fr;
      }
    }
    if (best < 0) return null;
    const ti = (best / 65536) | 0, i = best & 65535;
    const t = trails[ti];
    const dx = t.xs[i + 1] - t.xs[i], dz = t.zs[i + 1] - t.zs[i];
    const L = Math.hypot(dx, dz) || 1;
    // smooth tangent: blend towards the neighbouring segment near the ends of this one
    let tx = dx / L, tz = dz / L;
    const j = bf < 0.5 ? i - 1 : i + 1;
    if (j >= 0 && j < t.xs.length - 1) {
      const ex = t.xs[j + 1] - t.xs[j], ez = t.zs[j + 1] - t.zs[j];
      const el = Math.hypot(ex, ez) || 1;
      const w = 0.5 - Math.abs(bf - 0.5); // 0 mid-segment .. 0.5 at the joint
      tx = tx * (1 - w) + (ex / el) * w;
      tz = tz * (1 - w) + (ez / el) * w;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
    }
    // curvature from the turn between this segment and the next one
    let curv = 0;
    const a = Math.min(i + 1, t.xs.length - 2);
    if (a > i || i > 0) {
      const p = a > i ? i : i - 1, q = p + 1;
      const ux = t.xs[p + 1] - t.xs[p], uz = t.zs[p + 1] - t.zs[p];
      const vx = t.xs[q + 1] - t.xs[q], vz = t.zs[q + 1] - t.zs[q];
      const lu = Math.hypot(ux, uz) || 1, lv = Math.hypot(vx, vz) || 1;
      const cr = (ux * vz - uz * vx) / (lu * lv); // sin of the turn (+ = right-handed in x/z = turning right on screen?)
      curv = -cr / ((lu + lv) / 2); // + = bends left of the travel direction (towards -right)
    }
    out.trail = ti;
    out.seg = i;
    out.u = bu;
    out.s = t.cum[i] + (t.cum[i + 1] - t.cum[i]) * bf;
    out.tx = tx;
    out.tz = tz;
    out.hw = t.hw;
    out.uc = t.uc;
    out.wide = t.wide;
    out.lit = t.lit;
    out.curv = curv;
    const au = Math.abs(bu);
    if (au > t.hw) out.lane = 0;
    else if (Math.abs(bu - t.uc) < 0.42) out.lane = 1;
    else if (t.wide && bu < t.uc - 0.6) out.lane = 2;
    else out.lane = 3;
    return out;
  };

  const pointAt = (ti: number, s: number, o: { x: number; z: number; tx: number; tz: number }) => {
    const t = trails[ti];
    const c = t.cum;
    s = s < 0 ? 0 : s > t.len ? t.len : s;
    let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (c[m] <= s) lo = m;
      else hi = m;
    }
    const L = c[hi] - c[lo] || 1;
    const fr = (s - c[lo]) / L;
    const dx = t.xs[hi] - t.xs[lo], dz = t.zs[hi] - t.zs[lo];
    const dl = Math.hypot(dx, dz) || 1;
    o.x = t.xs[lo] + dx * fr;
    o.z = t.zs[lo] + dz * fr;
    o.tx = dx / dl;
    o.tz = dz / dl;
    return o;
  };

  // ---- the timed course: out and back on the lit "kuntorata" (or the longest lit trail)
  let course: XcCourse | null = null;
  let ci0 = trails.findIndex((t) => /kuntorata|valaist/i.test(t.name));
  if (ci0 < 0) {
    let bl = 0;
    trails.forEach((t, i) => {
      if (t.lit && t.len > bl) (bl = t.len), (ci0 = i);
    });
  }
  if (ci0 >= 0 && trails[ci0].len > 400) {
    const t = trails[ci0];
    // start at the end nearer the village
    const n = t.xs.length - 1;
    const d0 = Math.hypot(t.xs[0] - VILLAGE[0], t.zs[0] - VILLAGE[1]);
    const d1 = Math.hypot(t.xs[n] - VILLAGE[0], t.zs[n] - VILLAGE[1]);
    const dir = d0 <= d1 ? 1 : -1;
    // (xc) start in the open: off the end, clear of roads / car parks (the start area wants room round it)
    const P0 = { x: 0, z: 0, tx: 0, tz: 0 };
    let inset = 6;
    if (obs)
      for (; inset < Math.min(200, t.len / 3); inset += 2) {
        pointAt(ci0, dir > 0 ? inset : t.len - inset, P0);
        if (obs.roadSurfaceD(P0.x, P0.z) > 14 && obs.spotClear(P0.x, P0.z, t.hw + 4)) break;
      }
    const s0 = dir > 0 ? inset : t.len - inset;
    const out = Math.min(1250, Math.floor((t.len - inset - 14) / 50) * 50);
    const gates: number[] = [];
    for (let d = 250; d < 2 * out; d += 250) gates.push(d);
    gates.push(2 * out);
    const P = { x: 0, z: 0, tx: 0, tz: 0 };
    pointAt(ci0, s0, P);
    const sx = P.x, sz = P.z, stx = P.tx * dir, stz = P.tz * dir;
    pointAt(ci0, s0 + dir * out, P);
    course = { trail: ci0, dir, s0, out, gates, start: { x: sx, z: sz, yaw: Math.atan2(-stx, -stz) }, turn: { x: P.x, z: P.z } };
  }
  const coursePoint = (d: number, o: { x: number; z: number; tx: number; tz: number }) => {
    if (!course) {
      o.x = o.z = o.tx = 0;
      o.tz = 1;
      return o;
    }
    const back = d > course.out;
    const along = back ? 2 * course.out - d : d;
    pointAt(course.trail, course.s0 + course.dir * along, o);
    const k = back ? -course.dir : course.dir;
    o.tx *= k;
    o.tz *= k;
    return o;
  };

  // ---- kota: 14 m to the side of the course start (left of the travel direction)
  let kota: XcNet["kota"] = null;
  if (course) {
    const { x, z, yaw } = course.start;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const lx = fz, lz = -fx; // left = -(right) = -(-fz, fx)
    kota = { x: x + lx * 14 - fx * 6, z: z + lz * 14 - fz * 6, yaw };
    // (xc) an open spot: off every trail corridor, clear of buildings / roads / pistes (try left, then right, nearer
    // or further and a little along)
    if (obs) {
      const H = {} as XcHit;
      search: for (const side of [1, -1])
        for (const d of [14, 18, 11, 22, 26])
          for (const al of [-6, 0, -12, 6]) {
            const kx = x + lx * d * side + fx * al, kz = z + lz * d * side + fz * al;
            if (obs.spotClear(kx, kz, 6) && !at(kx, kz, H, 4)) {
              kota = { x: kx, z: kz, yaw };
              break search;
            }
          }
    }
  }
  // ---- trail map boards: course start + the two trailheads nearest the village
  const boards: XcNet["boards"] = [];
  if (course) {
    const { x, z, yaw } = course.start;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    // on the right of the start, facing the skier coming in (back towards -forward)
    boards.push({ x: x - fz * (trails[course.trail].hw + 1.6) - fx * 3, z: z + fx * (trails[course.trail].hw + 1.6) - fz * 3, yaw: yaw + Math.PI });
  }
  const heads: { x: number; z: number; tx: number; tz: number; hw: number; d: number }[] = [];
  for (const t of trails) {
    if (t.len < 300) continue;
    for (const end of [0, 1]) {
      const i = end ? t.xs.length - 1 : 0, j = end ? i - 1 : 1;
      const d = Math.hypot(t.xs[i] - VILLAGE[0], t.zs[i] - VILLAGE[1]);
      const tx = t.xs[j] - t.xs[i], tz = t.zs[j] - t.zs[i], l = Math.hypot(tx, tz) || 1;
      heads.push({ x: t.xs[i], z: t.zs[i], tx: tx / l, tz: tz / l, hw: t.hw, d });
    }
  }
  heads.sort((a, b) => a.d - b.d);
  for (const h of heads) {
    if (boards.length >= 3) break;
    if (boards.some((b) => Math.hypot(b.x - h.x, b.z - h.z) < 150)) continue;
    // beside the trail, 8 m in, facing back out along it
    const bx = h.x + h.tx * 8 - h.tz * (h.hw + 1.6), bz = h.z + h.tz * 8 + h.tx * (h.hw + 1.6);
    if (obs && !obs.spotClear(bx, bz, 1)) continue; // (xc) not on a road / in a car park
    boards.push({ x: bx, z: bz, yaw: Math.atan2(h.tx, h.tz) });
  }

  return { trails, total, at, pointAt, course, coursePoint, kota, boards };
}

/** Course distance (m) -> a "1.25 km" style label */
export const km = (m: number): string => `${(m / 1000).toFixed(m % 1000 === 0 ? 0 : m % 100 === 0 ? 1 : 2)} km`;
