// Permanent snow kickers along the downhill pistes.
// They are part of the ground: World.heightAt / normalAt add the kicker shape, so the ski physics
// rides up the ramp and flies off the lip on its own (sim/physics.ts "fly off lips"), and
// walkers, vehicles and NPC skiers follow it too. The mesh sits on the terrain to show them.
import * as THREE from "three";
import type { Pt, WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import { polylineLength } from "./util";

interface Jump {
  /** lip position */
  x: number;
  z: number;
  /** unit downhill direction (riders travel along it) */
  dx: number;
  dz: number;
  /** ramp length before the lip, lip height, width (m) */
  L: number;
  H: number;
  W: number;
}

const CELL = 40;
/** the big-air event's kicker lives on this run (src/events/places.ts): leave it alone */
const EVENT_PISTE = "piste1378406771";
const SPACING = 210; // metres between jumps on one run
const MAX_JUMPS = 40;

export class SlopeJumps {
  readonly group = new THREE.Group();
  readonly jumps: Jump[] = [];
  private grid = new Map<number, Jump[]>();

  constructor(private hf: Heightfield, f: WorldFeatures) {
    this.group.name = "slope-jumps";
    const lifts = f.lifts.map((l) => l.points);
    const ok = (x: number, z: number) => {
      for (const j of this.jumps) if (Math.hypot(j.x - x, j.z - z) < 110) return false;
      for (const pts of lifts) if (distToPolyline(pts, x, z) < 30) return false;
      for (const b of f.buildings) {
        const [bx, bz] = b.points[0];
        if (Math.abs(bx - x) < 45 && Math.abs(bz - z) < 45) return false;
      }
      return true;
    };
    const runs = f.pistes
      .filter((p) => (p.type === "downhill" || p.type === "snow_park") && !p.area && p.points.length >= 2 && p.id !== EVENT_PISTE && p.difficulty !== "novice")
      .map((p) => ({ p, len: polylineLength(p.points) }))
      .filter((r) => r.len > 260)
      .sort((a, b) => b.len - a.len);
    for (const { p, len } of runs) {
      // walk the run downhill
      let pts = p.points;
      if (hf.heightAt(pts[0][0], pts[0][1]) < hf.heightAt(pts[pts.length - 1][0], pts[pts.length - 1][1])) pts = [...pts].reverse();
      const park = p.type === "snow_park";
      const step = park ? 90 : SPACING;
      for (let s = park ? 60 : 130; s < len - 90 && this.jumps.length < MAX_JUMPS; s += step) {
        const a = at(pts, s - 30), b = at(pts, s), c = at(pts, s + 35);
        const ux = b[0] - a[0], uz = b[1] - a[1], ul = Math.hypot(ux, uz) || 1;
        const dx = ux / ul, dz = uz / ul;
        // straight-ish run, in-run steep enough to carry speed, landing at least as steep, not a cliff
        const ox = c[0] - b[0], oz = c[1] - b[1], ol = Math.hypot(ox, oz) || 1;
        if ((dx * ox + dz * oz) / ol < 0.94) continue;
        const inrun = (hf.heightAt(a[0], a[1]) - hf.heightAt(b[0], b[1])) / 30;
        const land = (hf.heightAt(b[0], b[1]) - hf.heightAt(c[0], c[1])) / 35;
        if (inrun < 0.1 || inrun > 0.45 || land < inrun * 0.8 || land > 0.6) continue;
        // off to one side of the centre line, so you can ride past it
        const side = (this.jumps.length % 2 ? 1 : -1) * (park ? 0 : 7);
        const x = b[0] - dz * side, z = b[1] + dx * side;
        if (!ok(x, z)) continue;
        const big = park || p.difficulty === "advanced" || p.difficulty === "expert";
        this.jumps.push({ x, z, dx, dz, L: big ? 7 : 6, H: big ? 1.7 : 1.25, W: big ? 4.6 : 4 });
      }
    }
    for (const j of this.jumps) {
      const r = j.L + j.W;
      for (let cx = Math.floor((j.x - r) / CELL); cx <= Math.floor((j.x + r) / CELL); cx++)
        for (let cz = Math.floor((j.z - r) / CELL); cz <= Math.floor((j.z + r) / CELL); cz++) {
          const k = key(cx, cz);
          const l = this.grid.get(k);
          if (l) l.push(j);
          else this.grid.set(k, [j]);
        }
    }
    this.buildMesh();
    this.group.userData.jumps = this.jumps; // debug / tests
    console.info(`[world] ${this.jumps.length} slope jumps`);
  }

  /** Extra height (m) of any kicker at (x, z). `smooth`: the ramp carries on 0.6 m past the lip (for normals, so the
   *  sheer drop never reads as a wall in front of the skis: the skier keeps the ramp angle and flies off). */
  bump(x: number, z: number, smooth = false): number {
    const l = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return 0;
    let h = 0;
    for (const j of l) h = Math.max(h, shape(j, x, z, smooth));
    return h;
  }

  /** Is (x, z) on or right next to a kicker (normals need the bumped height)? */
  near(x: number, z: number): boolean {
    const l = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return false;
    for (const j of l) if (Math.abs(x - j.x) < j.L + j.W && Math.abs(z - j.z) < j.L + j.W) return true;
    return false;
  }

  private buildMesh(): void {
    const NA = 14, NL = 8; // segments along / across
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const snow = new THREE.Color("#f4f8ff"), side = new THREE.Color("#dfe8f5"), dye = new THREE.Color("#ff6a1a");
    for (const j of this.jumps) {
      const base = pos.length / 3;
      const hw = j.W / 2 + 0.6;
      for (let i = 0; i <= NA; i++) {
        const d = -j.L + (j.L + 0.25) * (i / NA); // to just past the lip (vertical-ish face)
        for (let k = 0; k <= NL; k++) {
          const lat = -hw + (2 * hw * k) / NL;
          const x = j.x + j.dx * d - j.dz * lat, z = j.z + j.dz * d + j.dx * lat;
          const lipFace = d > 0;
          const h = lipFace ? 0 : shape(j, x, z);
          pos.push(x, this.hf.heightAt(x, z) + h + 0.02, z);
          const c = (d > -0.45 && d <= 0 && Math.abs(lat) < j.W / 2) ? dye : Math.abs(lat) > j.W / 2 - 0.3 ? side : snow;
          col.push(c.r, c.g, c.b);
        }
      }
      for (let i = 0; i < NA; i++)
        for (let k = 0; k < NL; k++) {
          const a = base + i * (NL + 1) + k, b = a + NL + 1;
          idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
    m.name = "slope-jumps";
    m.receiveShadow = true;
    m.castShadow = true;
    this.group.add(m);
  }
}

/** Kicker height at (x, z): ramp rising to the lip, sloped side walls, sheer drop past the lip. */
function shape(j: Jump, x: number, z: number, smooth = false): number {
  const rx = x - j.x, rz = z - j.z;
  let d = rx * j.dx + rz * j.dz; // + = past the lip
  if (smooth && d >= 0 && d < 0.6) d = -1e-3;
  if (d >= 0 || d <= -j.L) return 0;
  const lat = Math.abs(-rx * j.dz + rz * j.dx);
  const hw = j.W / 2;
  if (lat >= hw + 0.6) return 0;
  const ramp = j.H * Math.pow((d + j.L) / j.L, 1.6);
  const edge = lat <= hw - 0.4 ? 1 : 1 - (lat - (hw - 0.4)) / 1.0;
  return ramp * Math.max(0, edge);
}

const key = (cx: number, cz: number) => (cx + 1000) * 4096 + (cz + 1000);

/** Point at distance s along a polyline, clamped to its ends. */
function at(pts: Pt[], s: number): Pt {
  if (s <= 0) return pts[0];
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (s <= l) {
      const t = s / (l || 1);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
    }
    s -= l;
  }
  return pts[pts.length - 1];
}

function distToPolyline(pts: Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    best = Math.min(best, Math.hypot(ax + vx * t - x, az + vz * t - z));
  }
  return best;
}
