// (organic) Wind-blown snow heaped against buildings: soft, uneven drifts on the lee walls (prevailing wind
// towards +x/+z, as on the fell) and smaller ones on the side walls, so houses sit *in* the snow instead of on
// a flat plane. Built on top of town.ts's thin uniform skirt; doorways, roads and yard props are left clear.
// Merged per 300 m chunk, hidden by distance.
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import type { DoorInfo } from "./town";
import { type GlowUniforms, applyGlow } from "./lights";
import { C, Chunked, Proto } from "./mesh";
import { pointInPolygon, rng } from "./util";

const CHUNK = 300;
const RANGE = 650;
const WIND = new THREE.Vector2(0.8, 0.6);
const SNOW = C("#eef3fa");
// across the drift: [fraction of depth, fraction of height]
const PROF: [number, number][] = [
  [-0.03, 1],
  [0.22, 0.93],
  [0.5, 0.6],
  [0.78, 0.22],
  [1, -0.04],
];

export class WallDrifts {
  readonly group = new THREE.Group();
  readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });
  count = 0;
  private chunks: { mesh: THREE.Mesh; cx: number; cz: number }[] = [];

  constructor(
    hf: Heightfield,
    f: WorldFeatures,
    q: WorldQueries,
    doors: DoorInfo[],
    occHit: (x: number, z: number, r: number) => boolean,
    glowU: GlowUniforms,
  ) {
    this.group.name = "wall-drifts";
    applyGlow(this.material, glowU, hf.half, { scale: 1 });
    const set = new Chunked(CHUNK, hf.half);
    // doors in a coarse grid
    const dg = new Map<number, DoorInfo[]>();
    const dk = (x: number, z: number) => Math.floor(z / 16) * 100003 + Math.floor(x / 16);
    for (const d of doors) {
      const k = dk(d.x, d.z);
      const l = dg.get(k);
      if (l) l.push(d);
      else dg.set(k, [d]);
    }
    const nearDoor = (x: number, z: number, r: number) => {
      for (let cz = Math.floor((z - r) / 16); cz <= Math.floor((z + r) / 16); cz++)
        for (let cx = Math.floor((x - r) / 16); cx <= Math.floor((x + r) / 16); cx++) {
          const l = dg.get(cz * 100003 + cx);
          if (l) for (const d of l) if ((d.x - x) ** 2 + (d.z - z) ** 2 < r * r) return true;
        }
      return false;
    };
    const wind = WIND.clone().normalize();
    const r = rng(733);
    for (const b of f.buildings) {
      const pts = b.points;
      if (pts.length < 3) continue;
      const seed = r() * 100;
      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i],
          [bx, bz] = pts[(i + 1) % pts.length];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1.5) continue;
        const ux = (bx - ax) / len,
          uz = (bz - az) / len;
        let nx = -uz,
          nz = ux;
        if (pointInPolygon((ax + bx) / 2 + nx * 0.3, (az + bz) / 2 + nz * 0.3, pts)) {
          nx = -nx;
          nz = -nz;
        }
        const lee = nx * wind.x + nz * wind.y; // > 0: wall faces downwind, snow piles up here
        const amount = 0.3 + 0.8 * Math.max(0, lee);
        if (lee < -0.55) continue; // windward walls are scoured bare
        const depth = 1.3 + 2.0 * Math.max(0, lee);
        // walk the wall, splitting into runs around doors / roads / props
        const step = 0.8;
        const n = Math.max(2, Math.ceil(len / step) + 1);
        let run: { x: number; z: number; h: number; d: number }[] = [];
        const flush = () => {
          if (run.length >= 3) this.strip(set, hf, run, nx, nz);
          run = [];
        };
        for (let k = 0; k < n; k++) {
          const s = (k / (n - 1)) * len;
          const x = ax + ux * s,
            z = az + uz * s;
          const s2 = s + i * 13.7 + seed;
          const noise = 0.6 + 0.25 * Math.sin(s2 * 0.9) + 0.15 * Math.sin(s2 * 2.3 + 1.3);
          // corners: the drift wraps round and thins out
          const ends = Math.min(1, 0.45 + Math.min(s, len - s) / 2.5);
          const h = 0.95 * amount * noise * ends;
          const d = depth * (0.75 + 0.35 * noise) * (0.6 + 0.4 * ends);
          const fx = x + nx * d,
            fz = z + nz * d,
            mx = x + nx * d * 0.5,
            mz = z + nz * d * 0.5;
          const blocked =
            nearDoor(x + nx * 0.4, z + nz * 0.4, 2.0) || q.isOnRoad(fx, fz) || q.isOnRoad(mx, mz) || occHit(mx, mz, d * 0.5) || q.pisteAt(fx, fz) !== null;
          if (blocked) {
            flush();
            continue;
          }
          run.push({ x, z, h, d });
        }
        flush();
      }
    }
    for (const [k, bld] of set.map) {
      if (bld.empty) continue;
      const mesh = new THREE.Mesh(bld.geometry(), this.material);
      mesh.name = "wall-drifts";
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      const [cx, cz] = set.centre(k);
      this.chunks.push({ mesh, cx, cz });
      this.group.add(mesh);
    }
  }

  /** One smooth drift along a wall run: rows across the drift (PROF), vertices draped on the terrain. */
  private strip(set: Chunked, hf: Heightfield, run: { x: number; z: number; h: number; d: number }[], nx: number, nz: number): void {
    const cols = PROF.length;
    const pos: number[] = [];
    const idx: number[] = [];
    // taper the first / last sample to nothing so runs end softly
    run[0].h *= 0.2;
    run[run.length - 1].h *= 0.2;
    run[0].d *= 0.5;
    run[run.length - 1].d *= 0.5;
    for (const p of run)
      for (const [fd, fh] of PROF) {
        const x = p.x + nx * p.d * fd,
          z = p.z + nz * p.d * fd;
        pos.push(x, hf.heightAt(x, z) + p.h * fh - 0.04, z);
      }
    for (let i = 0; i < run.length - 1; i++)
      for (let j = 0; j < cols - 1; j++) {
        const a = i * cols + j,
          b = a + 1,
          c = a + cols,
          d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // winding depends on the wall direction: make the normals point up
    const na = g.getAttribute("normal") as THREE.BufferAttribute;
    let up = 0;
    for (let i = 0; i < na.count; i++) up += na.getY(i);
    if (up < 0) {
      for (let i = 0; i < idx.length; i += 3) {
        const t = idx[i + 1];
        idx[i + 1] = idx[i + 2];
        idx[i + 2] = t;
      }
      g.setIndex(idx);
      g.computeVertexNormals();
    }
    const mid = run[Math.floor(run.length / 2)];
    set.at(mid.x, mid.z).add(new Proto([{ geo: g, color: SNOW }]), new THREE.Matrix4());
    this.count++;
  }

  setNight(n: number): void {
    this.material.color.setScalar(1 + 0.8 * n);
  }

  update(camera: THREE.Camera): void {
    const p = camera.position;
    for (const c of this.chunks) c.mesh.visible = Math.hypot(c.cx - p.x, c.cz - p.z) < RANGE;
  }
}
