// Permanent snow kickers along the downhill pistes.
import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { Pt, WorldFeatures } from "../types";
import { drawInCells } from "../render/cells";
import { at, distToPolyline, nearestDir, boxOf, inBox } from "./polyline";
import type { Heightfield } from "./terrain";
import { polylineLength } from "./util";
import { megaProfile, type MegaJump } from "./megaJumps";
import { featureAnchor } from "../place/anchors.ts";

interface Jump {
  x: number;
  z: number;
  dx: number;
  dz: number;
  L: number;
  H: number;
  W: number;
  K?: number;
  LD?: number;
  F?: number;
}

const CELL = 40;
const EVENT_PISTE = featureAnchor("piste.event");
const SPACING = 90; // metres between jump stations on one run
const SCAN = 15; // metres to slide along a run looking for the next spot that fits
const MAX_JUMPS = 450;
const RAMP_CLEAR_M = 0.8;
const SIZE = {
  s: { L: 5.5, H: 1, W: 3.6 },
  m: { L: 7, H: 1.55, W: 4 },
  l: { L: 8, H: 2.05, W: 4.6 },
  xl: { L: 10, H: 2.8, W: 5.2 },
} as const;
type SizeKey = keyof typeof SIZE;
const LANDING_RUN: Record<SizeKey, number> = { s: 0, m: 0, l: 110, xl: 135 };

export class SlopeJumps {
  readonly group = new THREE.Group();
  readonly jumps: Jump[] = [];
  private grid = new Map<number, Jump[]>();

  constructor(
    private hf: Heightfield,
    f: WorldFeatures,
    obstacleNear?: (x: number, z: number, r: number) => boolean,
    megas: readonly MegaJump[] = [],
  ) {
    this.group.name = "slope-jumps";
    const lifts = f.lifts.map((l) => ({ pts: l.points, box: boxOf(l.points, 30) }));
    for (const m of megas) this.jumps.push({ ...m });
    const inMega = (x: number, z: number, pad: number) => {
      for (const m of megas) {
        const rx = x - m.x,
          rz = z - m.z;
        const d = rx * m.dx + rz * m.dz;
        if (d > -m.L - pad && d < m.F + pad && Math.abs(-rx * m.dz + rz * m.dx) < m.W / 2 + pad) return true;
      }
      return false;
    };
    const ok = (x: number, z: number, minD: number) => {
      if (inMega(x, z, 12)) return false;
      for (const j of this.jumps) if (Math.hypot(j.x - x, j.z - z) < minD) return false;
      for (const { pts, box } of lifts) if (inBox(box, x, z) && distToPolyline(pts, x, z) < 30) return false;
      for (const b of f.buildings) {
        const [bx, bz] = b.points[0];
        if (Math.abs(bx - x) < 45 && Math.abs(bz - z) < 45) return false;
      }
      return true;
    };
    const allRuns = f.pistes.filter((p) => (p.type === "downhill" || p.type === "snow_park") && !p.area && p.points.length >= 2);
    // the take-off and the whole landing must stay clear of where people stand or cross: run ends (run-outs
    const ends = allRuns.flatMap((p) => [p.points[0], p.points[p.points.length - 1]]);
    const liftBottoms = f.lifts.map((l) => {
      const a = l.points[0],
        b = l.points[l.points.length - 1];
      return hf.heightAt(a[0], a[1]) < hf.heightAt(b[0], b[1]) ? a : b;
    });
    const boxes = f.buildings.map((b) => boxOf(b.points, 0));
    const runBoxes = allRuns.map((p) => boxOf(p.points, 12));
    const clearLine = (own: Pt[], jx: number, jz: number, dx: number, dz: number, hw: number) => {
      for (const [ex, ez] of ends) if (Math.hypot(ex - jx - dx * 20, ez - jz - dz * 20) < 45 || Math.hypot(ex - jx, ez - jz) < 45) return false;
      for (const [bx, bz] of liftBottoms) if (Math.hypot(bx - jx - dx * 20, bz - jz - dz * 20) < 80) return false;
      const path = boxOf(
        [
          [jx - dx * 8, jz - dz * 8],
          [jx + dx * 50, jz + dz * 50],
        ],
        hw + 4,
      );
      const near = boxes.filter(([x0, x1, z0, z1]) => x1 >= path[0] && x0 <= path[1] && z1 >= path[2] && z0 <= path[3]);
      for (let d = -8; d <= 50; d += 5) {
        const x = jx + dx * d,
          z = jz + dz * d;
        for (const { pts, box } of lifts) if (inBox(box, x, z) && distToPolyline(pts, x, z) < 14) return false;
        for (const [x0, x1, z0, z1] of near) if (x > x0 - hw - 4 && x < x1 + hw + 4 && z > z0 - hw - 4 && z < z1 + hw + 4) return false;
        if (d >= -2 && obstacleNear) for (let lat = -hw; lat <= hw; lat += hw) if (obstacleNear(x - dz * lat, z + dx * lat, 1.5)) return false;
        if (d >= 0)
          for (let i = 0; i < allRuns.length; i++) {
            const p = allRuns[i],
              [x0, x1, z0, z1] = runBoxes[i];
            if (p.points === own || x < x0 || x > x1 || z < z0 || z > z1) continue;
            const q = nearestDir(p.points, x, z);
            if (q.d < 12 && Math.abs(q.dx * dx + q.dz * dz) < 0.85) return false;
          }
      }
      return true;
    };
    const rampClear = (x: number, z: number, dx: number, dz: number, { L, W }: { L: number; W: number }) => {
      if (!obstacleNear) return true;
      const hw = W / 2 + 0.6;
      for (let d = -L; d <= 0; d++)
        for (let lat = -hw; lat <= hw + 1e-6; lat += hw / 2) if (obstacleNear(x + dx * d - dz * lat, z + dz * d + dx * lat, RAMP_CLEAR_M)) return false;
      return true;
    };
    const runs = allRuns
      .filter((p) => p.id !== EVENT_PISTE)
      .map((p) => ({ p, len: polylineLength(p.points), steep: p.difficulty === "advanced" || p.difficulty === "expert" }))
      .filter((r) => r.len > 160)
      // steep runs first, so the cap doesn't run out before they get their large / extra-large kickers
      .sort((a, b) => Number(b.steep) - Number(a.steep) || b.len - a.len);
    for (const { p, len } of runs) {
      let pts = p.points;
      if (hf.heightAt(pts[0][0], pts[0][1]) < hf.heightAt(pts[pts.length - 1][0], pts[pts.length - 1][1])) pts = [...pts].reverse();
      const park = p.type === "snow_park";
      const novice = p.difficulty === "novice";
      const steep = p.difficulty === "advanced" || p.difficulty === "expert";
      const step = park ? 60 : novice ? 130 : SPACING;
      let station = 0;
      let last = -Infinity;
      // the next kicker has to lie beyond where a fast skier off the last one comes down
      let need = step;
      // a spot that doesn't fit only moves the search on a little, so a bend or a flat patch doesn't cost the whole station
      for (let s = park || !novice ? 60 : 110; s < len - 70 && this.jumps.length < MAX_JUMPS; s += SCAN) {
        if (s - last < need) continue;
        const a = at(pts, s - 30),
          b = at(pts, s),
          c = at(pts, s + 35);
        const ux = b[0] - a[0],
          uz = b[1] - a[1],
          ul = Math.hypot(ux, uz) || 1;
        const dx = ux / ul,
          dz = uz / ul;
        const ox = c[0] - b[0],
          oz = c[1] - b[1],
          ol = Math.hypot(ox, oz) || 1;
        if ((dx * ox + dz * oz) / ol < 0.94) continue;
        const inrun = (hf.heightAt(a[0], a[1]) - hf.heightAt(b[0], b[1])) / 30;
        const land = (hf.heightAt(b[0], b[1]) - hf.heightAt(c[0], c[1])) / 35;
        if (inrun < (novice ? 0.06 : 0.09) || inrun > 0.45 || land < inrun * 0.8 || land > 0.6) continue;
        const n = station++;
        const sideSign = n % 2 ? 1 : -1;
        const off = park ? 6 : novice ? 6 : 7;
        const bigHill = p.difficulty === "intermediate" && inrun >= 0.22 && land >= 0.25;
        const main: SizeKey = novice ? "s" : steep ? (n % 2 === 1 ? "xl" : "l") : park ? "l" : n % 3 === 2 ? (bigHill ? "xl" : "l") : "m";
        const x = b[0] - dz * sideSign * off,
          z = b[1] + dx * sideSign * off;
        // the flight line must stay on the run: a bend would send you into the trees
        const lands = (jx: number, jz: number) =>
          !inMega(jx + dx * 25, jz + dz * 25, 8) &&
          !inMega(jx + dx * 45, jz + dz * 45, 8) &&
          distToPolyline(pts, jx + dx * 25, jz + dz * 25) < 11 &&
          distToPolyline(pts, jx + dx * 45, jz + dz * 45) < 13 &&
          clearLine(p.points, jx, jz, dx, dz, 3);
        if (!ok(x, z, 45) || !lands(x, z) || !rampClear(x, z, dx, dz, SIZE[main])) continue;
        last = s;
        need = Math.max(step, LANDING_RUN[main]);
        this.jumps.push({ x, z, dx, dz, ...SIZE[main] });
        if (!novice && this.jumps.length < MAX_JUMPS) {
          const second: SizeKey = main === "xl" ? "l" : main === "l" ? "m" : "s";
          const x2 = b[0] + dz * sideSign * off,
            z2 = b[1] - dx * sideSign * off;
          if (ok(x2, z2, 12) && lands(x2, z2) && rampClear(x2, z2, dx, dz, SIZE[second])) this.jumps.push({ x: x2, z: z2, dx, dz, ...SIZE[second] });
        }
      }
    }
    for (const j of this.jumps) {
      const r = reach(j);
      for (let cx = Math.floor((j.x - r) / CELL); cx <= Math.floor((j.x + r) / CELL); cx++)
        for (let cz = Math.floor((j.z - r) / CELL); cz <= Math.floor((j.z + r) / CELL); cz++) {
          const k = key(cx, cz);
          const l = this.grid.get(k);
          if (l) l.push(j);
          else this.grid.set(k, [j]);
        }
    }
    this.buildMesh();
    this.group.userData.jumps = this.jumps;
    console.info(`[world] ${this.jumps.length} slope jumps`);
  }

  bump(x: number, z: number, smooth = false): number {
    const l = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return 0;
    let h = 0;
    for (const j of l) h = Math.max(h, shape(j, x, z, smooth));
    return h;
  }

  near(x: number, z: number): boolean {
    const l = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return false;
    for (const j of l) {
      const r = reach(j);
      if (Math.abs(x - j.x) < r && Math.abs(z - j.z) < r) return true;
    }
    return false;
  }

  private buildMesh(): void {
    const NA0 = 14,
      NL = 8;
    const pos: number[] = [],
      col: number[] = [],
      idx: number[] = [];
    const snow = new THREE.Color("#f4f8ff"),
      side = new THREE.Color("#dfe8f5"),
      dye = new THREE.Color("#ff6a1a");
    for (const j of this.jumps) {
      const base = pos.length / 3;
      const mega = j.K !== undefined;
      const hw = j.W / 2 + (mega ? 1.5 : 0.6);
      const span = mega ? j.L + j.K! + j.LD! + 0.5 : j.L + 0.25;
      const NA = mega ? 48 : NA0;
      const ds: number[] = [];
      for (let i = 0; i <= NA; i++) ds.push(-j.L + span * (i / NA));
      const lats: number[] = [];
      for (let k = 0; k <= NL; k++) lats.push(-hw + (2 * hw * k) / NL);
      if (mega) {
        // the coarse rows can miss the lip's dye band and the bend where the sides fall away, leaving no lip line and a skier floating over the drawn edge
        ds.push(-0.3, 0);
        lats.push(-(j.W / 2 - 1), j.W / 2 - 1);
        ds.sort((a, b) => a - b);
        lats.sort((a, b) => a - b);
      }
      for (const d of ds) {
        for (const lat of lats) {
          const x = j.x + j.dx * d - j.dz * lat,
            z = j.z + j.dz * d + j.dx * lat;
          const lipFace = d > 0 && !mega;
          const h = lipFace ? 0 : shape(j, x, z);
          pos.push(x, this.hf.heightAt(x, z) + h + 0.02, z);
          const c = d > -0.45 && d <= 0 && Math.abs(lat) < j.W / 2 ? dye : Math.abs(lat) > j.W / 2 - 0.3 ? side : snow;
          col.push(c.r, c.g, c.b);
        }
      }
      const nd = ds.length - 1,
        nl = lats.length - 1;
      for (let i = 0; i < nd; i++)
        for (let k = 0; k < nl; k++) {
          const a = base + i * (nl + 1) + k,
            b = a + nl + 1;
          idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = drawInCells(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })));
    artMaterial("snowPiles", m.material);
    m.name = "slope-jumps";
    m.receiveShadow = true;
    m.castShadow = true;
    this.group.add(m);
  }
}

function reach(j: Jump): number {
  return Math.max(j.L, (j.K ?? 0) + (j.LD ?? 0)) + j.W;
}

function shape(j: Jump, x: number, z: number, smooth = false): number {
  const rx = x - j.x,
    rz = z - j.z;
  if (j.K !== undefined) {
    const lat = Math.abs(-rx * j.dz + rz * j.dx);
    const hw = j.W / 2;
    if (lat >= hw + 1.5) return 0;
    const edge = lat <= hw - 1 ? 1 : 1 - (lat - (hw - 1)) / 2.5;
    const d = rx * j.dx + rz * j.dz;
    // for normals the ramp carries on just past the lip, as on a plain kicker, so the skier leaves at the ramp's angle
    const h = smooth && d >= 0 && d < 0.6 ? j.H + ((1.35 * j.H) / j.L) * d : megaProfile(j as Required<Jump>, d);
    return h * Math.max(0, edge);
  }
  let d = rx * j.dx + rz * j.dz;
  if (smooth && d >= 0 && d < 0.6) d = -1e-3;
  if (d >= 0 || d <= -j.L) return 0;
  const lat = Math.abs(-rx * j.dz + rz * j.dx);
  const hw = j.W / 2;
  if (lat >= hw + 0.6) return 0;
  const ramp = j.H * Math.pow((d + j.L) / j.L, 1.35);
  const edge = lat <= hw - 0.4 ? 1 : 1 - (lat - (hw - 0.4)) / 1.0;
  return ramp * Math.max(0, edge);
}

const key = (cx: number, cz: number) => (cx + 1000) * 4096 + (cz + 1000);
