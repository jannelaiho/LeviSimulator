// Wind-blown snow heaped against buildings: soft, uneven drifts on the lee walls (prevailing wind
import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { WorldFeatures } from "../types";
import { drawInCells } from "../render/cells";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import type { DoorInfo } from "./town";
import { type GlowUniforms, applyGlow } from "./lights";
import { C, Chunked, Proto } from "./mesh";
import { type SnowFoot, snowFootMeshes } from "./wallFoot";
import { LOW_END, TOUCH } from "../ui/device";
import { pointInPolygon, rng } from "./util";

const CHUNK = 300;
const RANGE = 650;
const WIND = new THREE.Vector2(0.8, 0.6);
const SNOW = C("#eef3fa");
const PROF: [number, number][] = [
  [-0.03, 0.95],
  [0.08, 1],
  [0.22, 0.96],
  [0.38, 0.82],
  [0.55, 0.6],
  [0.72, 0.36],
  [0.87, 0.16],
  [0.96, 0.03],
  [1, -0.14],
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
    feet: SnowFoot[],
    occHit: (x: number, z: number, r: number) => boolean,
    glowU: GlowUniforms,
    snowy: boolean,
  ) {
    this.group.name = "wall-drifts";
    applyGlow(this.material, glowU, hf.half, { scale: 1 });
    artMaterial("snowPiles", this.material);
    const set = new Chunked(CHUNK, hf.half);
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
    for (const b of snowy ? f.buildings : []) {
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
        const lee = nx * wind.x + nz * wind.y;
        const amount = 0.3 + 0.8 * Math.max(0, lee);
        if (lee < -0.55) continue;
        const depth = 1.3 + 2.0 * Math.max(0, lee);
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
          const ends = Math.min(1, 0.45 + Math.min(s, len - s) / 2.5);
          const h = 0.95 * amount * noise * ends;
          const d = depth * (0.75 + 0.35 * noise) * (0.6 + 0.4 * ends);
          const fx = x + nx * d,
            fz = z + nz * d,
            mx = x + nx * d * 0.5,
            mz = z + nz * d * 0.5;
          const blocked =
            Math.abs(hf.heightAt(fx, fz) - hf.heightAt(x, z)) > d * 0.58 ||
            nearDoor(x + nx * 0.4, z + nz * 0.4, 2.0) ||
            q.isOnRoad(fx, fz) ||
            q.isOnRoad(mx, mz) ||
            occHit(mx, mz, d * 0.5) ||
            q.pisteAt(fx, fz) !== null;
          if (blocked) {
            flush();
            continue;
          }
          run.push({ x, z, h, d });
        }
        flush();
      }
    }
    const bank = new Map([...set.map].map(([k, bld]) => [k, bld.count]));
    if (snowy) this.feet(set, hf, q, feet);
    for (const [k, bld] of set.map) {
      if (bld.empty) continue;
      const geometry = bld.geometry();
      geometry.userData.bankVertices = bank.get(k) ?? 0;
      const mesh = drawInCells(new THREE.Mesh(geometry, this.material));
      mesh.name = "wall-drifts";
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      const [cx, cz] = set.centre(k);
      this.chunks.push({ mesh, cx, cz });
      this.group.add(mesh);
    }
  }

  private feet(set: Chunked, hf: Heightfield, q: WorldQueries, feet: SnowFoot[]): void {
    const ground = { heightAt: (x: number, z: number) => hf.heightAt(x, z), trodden: (x: number, z: number) => q.onCarriageway(x, z) };
    const here = new THREE.Matrix4();
    for (const foot of feet)
      for (const { positions, index } of snowFootMeshes(foot, ground, TOUCH || LOW_END)) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(index);
        geo.computeVertexNormals();
        const normal = geo.getAttribute("normal");
        // lit as the ground beside it, or it reads as a painted stripe
        for (let i = 0; i < normal.count; i++) normal.setY(i, normal.getY(i) + 2);
        geo.normalizeNormals();
        set.at(positions[0]!, positions[2]!).add(new Proto([{ geo, color: SNOW }]), here);
      }
  }

  private strip(set: Chunked, hf: Heightfield, run: { x: number; z: number; h: number; d: number }[], nx: number, nz: number): void {
    const cols = PROF.length;
    const pos: number[] = [];
    const idx: number[] = [];
    const TAPER = [0.12, 0.45, 0.8];
    for (let i = 0; i < Math.min(3, Math.floor(run.length / 2)); i++) {
      const t = Math.sqrt(TAPER[i]);
      for (const p of [run[i], run[run.length - 1 - i]]) {
        p.h *= TAPER[i];
        p.d *= t;
      }
    }
    for (let i = 0; i < run.length; i++) {
      const p = run[i];
      for (let j = 0; j < cols; j++) {
        const [fd, fh] = PROF[j];
        const wob = j > 0 && j < cols - 1 ? 1 + 0.12 * Math.sin(i * 0.9 + p.x * 0.7) : 1;
        const x = p.x + nx * p.d * fd * wob,
          z = p.z + nz * p.d * fd * wob;
        pos.push(x, hf.heightAt(x, z) + p.h * fh * (1 + 0.1 * Math.sin(i * 0.53 + j * 1.3)) - 0.04, z);
      }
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
