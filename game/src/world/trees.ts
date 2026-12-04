// Snow-covered spruce forest: instanced cone stacks, chunked for culling + 2 LODs.
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import { rng } from "./util";

const CHUNK = 800;
const LOD_NEAR = 700;

const GREEN = new THREE.Color("#0f2418");
const SNOW = new THREE.Color("#e6edf5");

/** A spruce of unit height: stacked open cones, dark green at the base fading to snow at each tip. */
function spruceGeometry(tiers: number, segs: number, simple = false): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  const c = new THREE.Color();
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const radius = 0.3 * (1 - f * 0.7);
    const y0 = 0.08 + f * 0.75;
    const h = 0.42 - f * 0.12;
    const yTop = Math.min(y0 + h, 1);
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2, a1 = ((s + 1) / segs) * Math.PI * 2;
      // base ring droops a bit
      const p0 = [Math.cos(a0) * radius, y0, Math.sin(a0) * radius];
      const p1 = [Math.cos(a1) * radius, y0, Math.sin(a1) * radius];
      const mid0 = [Math.cos(a0) * radius * 0.5, (y0 + yTop) / 2 + 0.01, Math.sin(a0) * radius * 0.5];
      const mid1 = [Math.cos(a1) * radius * 0.5, (y0 + yTop) / 2 + 0.01, Math.sin(a1) * radius * 0.5];
      const top = [0, yTop, 0];
      const cBase = GREEN, cMid = c.copy(GREEN).lerp(SNOW, 0.65).clone(), cTop = SNOW;
      // lower quad (2 tris) then upper tri; winding gives outward normals
      const tris: [number[], THREE.Color][][] = simple
        ? [[[p0, cBase], [top, cTop], [p1, cBase]]]
        : [
            [[p0, cBase], [mid0, cMid], [p1, cBase]],
            [[p1, cBase], [mid0, cMid], [mid1, cMid]],
            [[mid0, cMid], [top, cTop], [mid1, cMid]],
          ];
      for (const tri of tris)
        for (const [p, cc] of tri) {
          pos.push(p[0], p[1], p[2]);
          col.push(cc.r, cc.g, cc.b);
        }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // soften normals so the cones shade like fluffy blobs instead of facets
  const n = g.getAttribute("normal") as THREE.BufferAttribute;
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.set(p.getX(i), 0.35, p.getZ(i)).normalize();
    n.setXYZ(i, n.getX(i) * 0.4 + v.x * 0.6, n.getY(i) * 0.4 + v.y * 0.6, n.getZ(i) * 0.4 + v.z * 0.6);
  }
  return g;
}

/** Rasterise everything trees must avoid (pistes, roads, buildings, lifts) into a mask. */
function avoidMask(f: WorldFeatures, half: number, res: number): Uint8ClampedArray {
  const c = document.createElement("canvas");
  c.width = c.height = res;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const s = res / (half * 2);
  const X = (x: number) => (x + half) * s;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, res, res);
  ctx.strokeStyle = ctx.fillStyle = "#fff";
  ctx.lineCap = ctx.lineJoin = "round";
  const line = (pts: [number, number][], w: number) => {
    if (pts.length < 2) return;
    ctx.lineWidth = Math.max(1, w * s);
    ctx.beginPath();
    pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), X(z)) : ctx.moveTo(X(x), X(z))));
    ctx.stroke();
  };
  const poly = (pts: [number, number][], margin: number) => {
    ctx.beginPath();
    pts.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), X(z)) : ctx.moveTo(X(x), X(z))));
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = margin * 2 * s;
    ctx.stroke();
  };
  for (const p of f.pistes) {
    if (p.area) poly(p.points, 4);
    else line(p.points, p.type === "nordic" ? 8 : p.type === "downhill" ? 45 : 14);
  }
  for (const r of f.roads) line(r.points, r.width + (r.kind === "path" || r.kind === "track" ? 3 : 8));
  for (const b of f.buildings) poly(b.points, 4);
  for (const l of f.lifts) line(l.points, l.type === "gondola" || l.type === "chair_lift" ? 24 : 12);
  return ctx.getImageData(0, 0, res, res).data;
}

interface Chunk {
  hi: THREE.InstancedMesh;
  lo: THREE.InstancedMesh;
  cx: number;
  cz: number;
}

export class Forest {
  readonly group = new THREE.Group();
  private chunks: Chunk[] = [];
  count = 0;
  readonly material: THREE.MeshLambertMaterial;

  constructor(hf: Heightfield, f: WorldFeatures, forestImg: HTMLImageElement, target = 85000) {
    this.group.name = "forest";
    const half = hf.half;
    // forest density from forest.png (grayscale)
    const fw = forestImg.width, fh = forestImg.height;
    const fc = document.createElement("canvas");
    fc.width = fw;
    fc.height = fh;
    const fctx = fc.getContext("2d", { willReadFrequently: true })!;
    fctx.drawImage(forestImg, 0, 0);
    const fpx = fctx.getImageData(0, 0, fw, fh).data;
    // the mask is often dim: normalise so the 97th percentile counts as full forest
    const hist = new Uint32Array(256);
    for (let i = 0; i < fpx.length; i += 4) hist[fpx[i]]++;
    let acc = 0, p97 = 255;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= 0.97 * fw * fh) { p97 = Math.max(v, 1); break; }
    }
    const density = (x: number, z: number) => {
      const u = Math.min(fw - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * fw)));
      const v = Math.min(fh - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * fh)));
      return Math.min(1, fpx[(v * fw + u) * 4] / p97);
    };
    const MRES = 1600;
    const mask = avoidMask(f, half, MRES);
    const blocked = (x: number, z: number) => {
      const u = Math.min(MRES - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * MRES)));
      const v = Math.min(MRES - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * MRES)));
      return mask[(v * MRES + u) * 4] > 100;
    };

    // candidate positions on a jittered grid, then keep a fraction to hit `target`
    const r = rng(1234);
    const STEP = 7;
    const cand: number[] = [];
    let sum = 0;
    for (let z = -half + STEP / 2; z < half; z += STEP)
      for (let x = -half + STEP / 2; x < half; x += STEP) {
        const jx = x + (r() - 0.5) * STEP, jz = z + (r() - 0.5) * STEP;
        const d = density(jx, jz);
        if (d < 0.08 || blocked(jx, jz)) continue;
        const p = Math.pow(d, 1.5);
        cand.push(jx, jz, p);
        sum += p;
      }
    const k = Math.min(4, target / Math.max(1, sum));

    const dim = Math.ceil((half * 2) / CHUNK);
    const buckets: number[][] = Array.from({ length: dim * dim }, () => []);
    for (let i = 0; i < cand.length; i += 3) {
      if (r() > cand[i + 2] * k) continue;
      const x = cand[i], z = cand[i + 1];
      const cx = Math.min(dim - 1, Math.floor((x + half) / CHUNK));
      const cz = Math.min(dim - 1, Math.floor((z + half) / CHUNK));
      buckets[cz * dim + cx].push(x, z);
    }

    const hiGeo = spruceGeometry(3, 6);
    const loGeo = spruceGeometry(2, 5, true);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.material = mat;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    buckets.forEach((b, bi) => {
      const n = b.length / 2;
      if (!n) return;
      const hi = new THREE.InstancedMesh(hiGeo, mat, n);
      for (let i = 0; i < n; i++) {
        const x = b[i * 2], z = b[i * 2 + 1];
        const h = 5 + r() * r() * 11;
        const w = h * (0.75 + r() * 0.5);
        p.set(x, hf.heightAt(x, z) - 0.4, z);
        q.setFromAxisAngle(up, r() * Math.PI * 2);
        sc.set(w, h, w);
        m.compose(p, q, sc);
        hi.setMatrixAt(i, m);
        const l = 0.8 + r() * 0.35;
        hi.setColorAt(i, col.setRGB(l, l, l * (0.97 + r() * 0.06)));
      }
      hi.computeBoundingSphere();
      const lo = new THREE.InstancedMesh(loGeo, mat, n);
      lo.instanceMatrix = hi.instanceMatrix;
      lo.instanceColor = hi.instanceColor;
      lo.boundingSphere = hi.boundingSphere;
      lo.visible = false;
      this.group.add(hi, lo);
      this.chunks.push({
        hi, lo,
        cx: -half + ((bi % dim) + 0.5) * CHUNK,
        cz: -half + (Math.floor(bi / dim) + 0.5) * CHUNK,
      });
      this.count += n;
    });
  }

  update(camera: THREE.Camera, maxDist: number): void {
    const px = camera.position.x, pz = camera.position.z;
    for (const c of this.chunks) {
      const d = Math.max(0, Math.hypot(c.cx - px, c.cz - pz) - CHUNK * 0.71);
      c.hi.visible = d < LOD_NEAR;
      c.lo.visible = d >= LOD_NEAR && d < maxDist;
    }
  }
}

/** Brighten foliage a little at night (readability over realism). */
export function setForestNight(f: Forest, n: number): void {
  f.material.color.setScalar(1 + 1.2 * n);
}
