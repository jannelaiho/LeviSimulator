// Mega big-air jumps: a few huge kickers with a table and a shaped landing hill, on the steep straight runs where
// the landing can be built to match the flight. Each spot is chosen by flying a skier off it at a range of speeds
// and keeping only those where every speed lands on the run without a crash.
import type { Pt, WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import { skiCrestPop } from "../sim/slopeLaunch";
import { at, distToPolyline, nearestDir } from "./slopeJumps";
import { polylineLength } from "./util";

export interface MegaShape {
  /** in-run ramp length and lip height (m) */
  L: number;
  H: number;
  /** flat table past the lip, then the landing hill down to the snow (m) */
  K: number;
  LD: number;
  /** height (m) the landing hill rises to past the lip, when taller than the lip: it meets a long, fast flight at its own angle */
  HH?: number;
}

export interface MegaJump extends MegaShape {
  x: number;
  z: number;
  dx: number;
  dz: number;
  W: number;
  /** metres past the lip that the longest flight reaches: kept clear of everything */
  F: number;
}

const EVENT_PISTE = "piste1378406771";
const MAX_MEGA = 6;
const MEGA_W = 10;
/** take-off speeds (m/s, before the ramp) every flight is tried at; the top is the ski speed cap */
// the speeds that fail most often come first, so a spot that cannot work is dropped after a flight or two
const SPEEDS = [30, 14, 20, 26, 10, 22, 16, 28, 18, 24, 12, 8];
/** the landing physics crashes below −17 m/s into the snow and wobbles below −8 */
const HARD_VN = -15;
const CLEAN_VN = -10;
const MIN_AIR = 2;
const SHAPES: readonly MegaShape[] = [
  { L: 16, H: 3, K: 4, LD: 22 },
  { L: 16, H: 3.5, K: 4, LD: 24 },
  { L: 18, H: 3.5, K: 6, LD: 28 },
  { L: 18, H: 4, K: 4, LD: 26 },
  { L: 18, H: 4, K: 6, LD: 30 },
  { L: 20, H: 4, K: 8, LD: 34 },
  { L: 20, H: 4.5, K: 6, LD: 30 },
];
const G = 9.81;
const DT = 1 / 30;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Height (m) a mega jump adds at `d` metres along its line from the lip (negative: the in-run ramp). */
export function megaProfile(m: MegaShape, d: number): number {
  if (d <= -m.L) return 0;
  if (d < 0) return m.H * Math.pow((d + m.L) / m.L, 1.35);
  const top = m.HH ?? m.H;
  if (d < m.K) return m.H + (top - m.H) * smooth(d / m.K);
  if (d < m.K + m.LD) return top * (1 - smooth((d - m.K) / m.LD));
  return 0;
}

export interface Flight {
  air: number;
  dist: number;
  /** speed into the snow along its normal at touchdown (m/s, negative) */
  vn: number;
  x: number;
  z: number;
}

/** A skier leaving the lip at speed v0, as physics.ts flies one. The in-run's fall roughly pays for the ramp's climb, so any speed up to the cap can reach the lip. */
export function flyMega(hf: Heightfield, m: MegaShape, x0: number, z0: number, dx: number, dz: number, v0: number): Flight {
  const ground = (d: number) => hf.heightAt(x0 + dx * d, z0 + dz * d) + megaProfile(m, d);
  const v = v0;
  // the ramp's angle at the lip over the terrain's own fall line
  const fall = (hf.heightAt(x0 - dx, z0 - dz) - hf.heightAt(x0 + dx, z0 + dz)) / 2;
  const k = -fall + (1.35 * m.H) / m.L;
  const n = Math.hypot(1, k);
  const vh = v / n;
  let vy = (v * k) / n + skiCrestPop(v, 1 / n);
  let d = 0,
    y = ground(0),
    t = 0;
  while (t < 8) {
    d += vh * DT;
    vy -= G * DT;
    y += vy * DT;
    t += DT;
    const g = ground(d);
    if (y <= g) {
      const sl = (g - ground(d + 0.5)) / 0.5;
      return { air: t, dist: d, vn: (vh * sl + vy) / Math.hypot(1, sl), x: x0 + dx * d, z: z0 + dz * d };
    }
  }
  return { air: t, dist: d, vn: -99, x: x0 + dx * d, z: z0 + dz * d };
}

/**
 * The mega jumps for this world. `clear(x, z)`: no obstacle, road or path there. Spots are kept apart from lifts,
 * buildings, run ends, lift bottoms and other runs over the whole ramp, flight and landing.
 */
export function findMegaJumps(hf: Heightfield, f: WorldFeatures, clear?: (x: number, z: number) => boolean): MegaJump[] {
  const lifts = f.lifts.map((l) => l.points);
  const allRuns = f.pistes.filter((p) => (p.type === "downhill" || p.type === "snow_park") && !p.area && p.points.length >= 2);
  const ends = allRuns.flatMap((p) => [p.points[0], p.points[p.points.length - 1]]);
  const liftBottoms = f.lifts.map((l) => {
    const a = l.points[0],
      b = l.points[l.points.length - 1];
    return hf.heightAt(a[0], a[1]) < hf.heightAt(b[0], b[1]) ? a : b;
  });
  const box = (pts: Pt[], pad: number) => {
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (const [x, z] of pts) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    return [x0 - pad, x1 + pad, z0 - pad, z1 + pad];
  };
  const runBoxes = allRuns.map((p) => box(p.points, 25));
  const liftBoxes = lifts.map((pts) => box(pts, 20));
  const buildingAt = f.buildings.map((b) => b.points[0]);
  const out: MegaJump[] = [];
  const corridorClear = (own: Pt[], x: number, z: number, dx: number, dz: number, from: number, to: number): boolean => {
    for (const [ex, ez] of ends) if (distToSeg(ex, ez, x + dx * from, z + dz * from, x + dx * to, z + dz * to) < 40) return false;
    for (const [bx, bz] of liftBottoms) if (distToSeg(bx, bz, x + dx * from, z + dz * from, x + dx * to, z + dz * to) < 80) return false;
    for (let d = from; d <= to; d += 5)
      for (const lat of [-MEGA_W / 2 - 3, 0, MEGA_W / 2 + 3]) {
        const px = x + dx * d - dz * lat,
          pz = z + dz * d + dx * lat;
        if (distToPolyline(own, px, pz) > 20) return false;
        if (clear && !clear(px, pz)) return false;
        for (let i = 0; i < lifts.length; i++) {
          const b = liftBoxes[i];
          if (px > b[0] && px < b[1] && pz > b[2] && pz < b[3] && distToPolyline(lifts[i], px, pz) < 16) return false;
        }
        for (const [bx, bz] of buildingAt) if (Math.abs(bx - px) < 40 && Math.abs(bz - pz) < 40) return false;
        for (let i = 0; i < allRuns.length; i++) {
          const b = runBoxes[i];
          if (allRuns[i].points === own || px < b[0] || px > b[1] || pz < b[2] || pz > b[3]) continue;
          if (nearestDir(allRuns[i].points, px, pz).d < 20) return false;
        }
      }
    return true;
  };
  const runs = f.pistes
    .filter((p) => p.type === "downhill" && !p.area && p.points.length >= 2 && p.id !== EVENT_PISTE && p.difficulty !== "novice")
    .map((p) => ({ p, len: polylineLength(p.points) }))
    .filter((r) => r.len > 220)
    .sort((a, b) => b.len - a.len);
  for (const { p, len } of runs) {
    if (out.length >= MAX_MEGA) break;
    let pts = p.points;
    if (hf.heightAt(pts[0][0], pts[0][1]) < hf.heightAt(pts[pts.length - 1][0], pts[pts.length - 1][1])) pts = [...pts].reverse();
    let best: { j: MegaJump; score: number } | null = null;
    for (let s = 80; s < len - 110; s += 10) {
      const a = at(pts, s - 40),
        b = at(pts, s),
        c = at(pts, s + 100);
      const ux = b[0] - a[0],
        uz = b[1] - a[1],
        ul = Math.hypot(ux, uz) || 1;
      const dx = ux / ul,
        dz = uz / ul;
      const ox = c[0] - b[0],
        oz = c[1] - b[1],
        ol = Math.hypot(ox, oz) || 1;
      if ((dx * ox + dz * oz) / ol < 0.97) continue;
      // the in-run has to bring the speed, and the snow past the lip has to fall away steeply for the landing
      const inrun = (hf.heightAt(a[0], a[1]) - hf.heightAt(b[0], b[1])) / 40;
      if (inrun < 0.2) continue;
      const l0 = at(pts, s + 15),
        l1 = at(pts, s + 55);
      if ((hf.heightAt(l0[0], l0[1]) - hf.heightAt(l1[0], l1[1])) / 40 < 0.27) continue;
      if (out.some((m) => Math.hypot(m.x - b[0], m.z - b[1]) < 300)) continue;
      for (const m of SHAPES) {
        let ok = true,
          far = 0,
          air = 0;
        for (const v of SPEEDS) {
          const fl = flyMega(hf, m, b[0], b[1], dx, dz, v);
          const clean = v >= 18 && v <= 22;
          if (fl.vn < (clean ? CLEAN_VN : HARD_VN) || distToPolyline(pts, fl.x, fl.z) > 15) {
            ok = false;
            break;
          }
          far = Math.max(far, fl.dist);
          if (v === 22) air = fl.air;
        }
        if (!ok || air < MIN_AIR) continue;
        const F = Math.max(far + 15, m.K + m.LD + 10);
        if (!corridorClear(p.points, b[0], b[1], dx, dz, -m.L - 25, F)) continue;
        if (!best || air > best.score) best = { j: { ...m, x: b[0], z: b[1], dx, dz, W: MEGA_W, F }, score: air };
      }
    }
    if (best) out.push(best.j);
  }
  return out;
}

function distToSeg(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax,
    vz = bz - az,
    l2 = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
  return Math.hypot(ax + vx * t - x, az + vz * t - z);
}
