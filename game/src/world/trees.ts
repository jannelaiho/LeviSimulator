// Snow-laden Lapland forest: narrow spruces, crown-snow-loaded "tykky" spruces on the upper fell, pines and
// birches. Instanced per 225 m chunk with two mesh LODs (hi / mid) near the camera and camera-facing impostors
// for 675 m super-chunks further away (one draw call each).
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import { rng } from "./util";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const SMALL = 225;
const GROUP = 3;                 // 3 x 3 small chunks per super-chunk
const BIG = SMALL * GROUP;
const LOD_HI = 210;
const LOD_EXPAND = 760;          // super-chunks closer than this are drawn as small chunks with meshes

const GREEN = new THREE.Color("#0e2317");
const GREEN2 = new THREE.Color("#18301f");
const SNOW = new THREE.Color("#e8eef6");
const BARK = new THREE.Color("#3a2c22");
const PINE_BARK = new THREE.Color("#7a4a2c");
const BIRCH = new THREE.Color("#e4e2dc");
const TWIGS = new THREE.Color("#6e6266");

type TreeType = 0 | 1 | 2 | 3; // spruce, tykky, pine, birch
const TYPES = 4;

class G {
  pos: number[] = [];
  col: number[] = [];
  tri(a: number[], b: number[], c: number[], ca: THREE.Color, cb = ca, cc = ca): void {
    this.pos.push(...a, ...b, ...c);
    this.col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  }
  /** Open cylinder / frustum. */
  tube(r0: number, r1: number, y0: number, y1: number, segs: number, c0: THREE.Color, c1 = c0, ox = 0, oz = 0): void {
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2, a1 = ((s + 1) / segs) * Math.PI * 2;
      const p = (a: number, r: number, y: number) => [ox + Math.cos(a) * r, y, oz + Math.sin(a) * r];
      this.tri(p(a0, r0, y0), p(a0, r1, y1), p(a1, r0, y0), c0, c1, c0);
      this.tri(p(a1, r0, y0), p(a0, r1, y1), p(a1, r1, y1), c0, c1, c1);
    }
  }
  /** Drooping cone tier: base ring -> mid ring -> tip, colours from base to tip. */
  tier(radius: number, y0: number, h: number, segs: number, cBase: THREE.Color, cMid: THREE.Color, cTop: THREE.Color, simple: boolean, bulge = 0.5, rot = 0): void {
    const yTop = y0 + h;
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2 + rot, a1 = ((s + 1) / segs) * Math.PI * 2 + rot;
      const p0 = [Math.cos(a0) * radius, y0, Math.sin(a0) * radius];
      const p1 = [Math.cos(a1) * radius, y0, Math.sin(a1) * radius];
      const top = [0, yTop, 0];
      if (simple) { this.tri(p0, top, p1, cBase, cTop, cBase); continue; }
      const ym = y0 + h * 0.45;
      const m0 = [Math.cos(a0) * radius * bulge, ym, Math.sin(a0) * radius * bulge];
      const m1 = [Math.cos(a1) * radius * bulge, ym, Math.sin(a1) * radius * bulge];
      this.tri(p0, m0, p1, cBase, cMid, cBase);
      this.tri(p1, m0, m1, cBase, cMid, cMid);
      this.tri(m0, top, m1, cMid, cTop, cMid);
    }
  }
  geometry(): THREE.BufferGeometry {
    let g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    // weld shared corners so the crowns shade smoothly
    g = mergeVertices(g, 1e-5);
    g.computeVertexNormals();
    // soften normals so cones shade like fluffy blobs instead of facets
    const n = g.getAttribute("normal") as THREE.BufferAttribute;
    const p = g.getAttribute("position") as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < n.count; i++) {
      v.set(p.getX(i), 0.35, p.getZ(i)).normalize();
      n.setXYZ(i, n.getX(i) * 0.4 + v.x * 0.6, n.getY(i) * 0.4 + v.y * 0.6, n.getZ(i) * 0.4 + v.z * 0.6);
    }
    g.computeBoundingSphere();
    return g;
  }
}

const mix = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, t);

/** Unit-height geometries per tree type and LOD. Width ~0.4 at the base (instances scale x/z for variety). */
function treeGeometry(type: TreeType, lod: 0 | 1): THREE.BufferGeometry {
  const g = new G();
  const simple = lod === 1;
  if (type === 0) {
    // narrow Lapland spruce, snow on every tier
    if (!simple) g.tube(0.018, 0.012, 0, 0.12, 4, BARK);
    const tiers = simple ? 3 : 6;
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers;
      const c = t % 2 ? GREEN : GREEN2;
      g.tier(0.2 * (1 - f * 0.82), 0.07 + f * 0.8, 0.3 - f * 0.1, simple ? 6 : 9, c, mix(c, SNOW, 0.75), SNOW, simple, 0.5, t * 0.6);
    }
  } else if (type === 1) {
    // tykky: crown snow load turns the spruce into an irregular, lumpy white pillar
    const rings = simple ? 5 : 10, segs = simple ? 6 : 10;
    const rr = rng(4);
    const ph = Array.from({ length: 6 }, () => rr() * 6.28);
    const ring: { p: number[]; c: THREE.Color }[][] = [];
    let lx = 0, lz = 0;
    for (let k = 0; k <= rings; k++) {
      const y = (k / rings) * 0.94;
      lx += (rr() - 0.5) * 0.03; lz += (rr() - 0.5) * 0.03;
      const base = 0.25 * (1 - Math.pow(y, 1.6) * 0.78);
      const row: { p: number[]; c: THREE.Color }[] = [];
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2 + k * 0.4;
        const n = Math.sin(a * 2 + ph[0] + y * 9) * 0.5 + Math.sin(a * 3 + ph[1] - y * 13) * 0.35 + Math.sin(y * 21 + ph[2]) * 0.3;
        const rad = base * (1 + 0.22 * n);
        const c = n < -0.35 && k > 0 && k < rings ? mix(GREEN, SNOW, 0.45) : n < 0 ? SNOW.clone().multiplyScalar(0.9) : SNOW;
        row.push({ p: [lx + Math.cos(a) * rad, y, lz + Math.sin(a) * rad], c });
      }
      ring.push(row);
    }
    for (let k = 0; k < rings; k++)
      for (let s = 0; s < segs; s++) {
        const a0 = ring[k][s], a1 = ring[k][(s + 1) % segs], b0 = ring[k + 1][s], b1 = ring[k + 1][(s + 1) % segs];
        g.tri(a0.p, b0.p, a1.p, a0.c, b0.c, a1.c);
        g.tri(a1.p, b0.p, b1.p, a1.c, b0.c, b1.c);
      }
    const top = [lx, 1, lz];
    for (let s = 0; s < segs; s++) {
      const a0 = ring[rings][s], a1 = ring[rings][(s + 1) % segs];
      g.tri(a0.p, top, a1.p, a0.c, SNOW, a1.c);
    }
  } else if (type === 2) {
    // Scots pine: tall bare trunk, flat crown blobs
    g.tube(0.022, 0.014, 0, 0.72, simple ? 3 : 5, PINE_BARK, mix(PINE_BARK, BARK, 0.3));
    const blobs = simple ? 1 : 3;
    for (let b = 0; b < blobs; b++) {
      const y = 0.5 + b * 0.15;
      g.tier(0.15 - b * 0.03, y, 0.2, simple ? 6 : 9, GREEN2, mix(GREEN2, SNOW, 0.7), SNOW, simple, 0.95, b);
    }
  } else {
    // birch: white trunk with dark marks, purple-grey haze of bare twigs
    const segs = simple ? 3 : 5;
    for (let k = 0; k < (simple ? 1 : 5); k++) {
      const y0 = simple ? 0 : k * 0.16, y1 = simple ? 0.8 : (k + 1) * 0.16;
      g.tube(0.02 - y0 * 0.012, 0.02 - y1 * 0.012, y0, y1, segs, k % 2 ? BIRCH : mix(BIRCH, BARK, 0.25), BIRCH);
    }
    const tw = TWIGS;
    g.tier(0.14, 0.34, 0.34, simple ? 5 : 7, tw, mix(tw, SNOW, 0.35), tw, simple, 1.1, 0);
    if (!simple) g.tier(0.11, 0.56, 0.42, 7, tw, mix(tw, SNOW, 0.4), mix(tw, SNOW, 0.15), false, 1.15, 0.5);
  }
  return g.geometry();
}

/** Impostor atlas: one 128 x 256 column per tree type. */
function impostorTexture(): THREE.CanvasTexture {
  const W = 128, H = 256;
  const c = document.createElement("canvas");
  c.width = W * TYPES;
  c.height = H;
  const x = c.getContext("2d")!;
  const r = rng(8);
  const hex = (col: THREE.Color) => "#" + col.getHexString();
  const tierTri = (cx: number, yb: number, w: number, h: number, base: string, snow: string) => {
    x.fillStyle = base;
    x.beginPath();
    x.moveTo(cx - w / 2, yb);
    x.quadraticCurveTo(cx, yb - h * 0.2, cx + w / 2, yb);
    x.lineTo(cx, yb - h);
    x.closePath();
    x.fill();
    x.fillStyle = snow;
    x.beginPath();
    x.moveTo(cx - w * 0.36, yb - h * 0.18);
    x.quadraticCurveTo(cx, yb - h * 0.42, cx + w * 0.36, yb - h * 0.18);
    x.lineTo(cx, yb - h);
    x.closePath();
    x.fill();
  };
  // spruce
  {
    const cx = W / 2;
    x.fillStyle = hex(BARK);
    x.fillRect(cx - 3, H - 30, 6, 30);
    for (let t = 0; t < 7; t++) {
      const f = t / 7;
      tierTri(cx, H - 14 - f * 200, W * 0.92 * (1 - f * 0.8), 70 - f * 20, hex(t % 2 ? GREEN : GREEN2), "#dfe6ef");
    }
  }
  // tykky
  {
    const cx = W + W / 2;
    for (let t = 0; t < 9; t++) {
      const f = t / 9;
      const w = W * 0.95 * (1 - f * 0.55);
      x.fillStyle = t % 3 === 0 ? "#9aa6a8" : "#e8eef6";
      x.beginPath();
      x.ellipse(cx + (r() - 0.5) * 8, H - 22 - f * 215, w / 2, 26, 0, 0, Math.PI * 2);
      x.fill();
    }
  }
  // pine
  {
    const cx = 2 * W + W / 2;
    x.fillStyle = hex(PINE_BARK);
    x.fillRect(cx - 4, H - 190, 8, 190);
    for (let b = 0; b < 3; b++) {
      x.fillStyle = hex(GREEN2);
      x.beginPath();
      x.ellipse(cx, H - 120 - b * 40, 52 - b * 10, 26, 0, 0, Math.PI * 2);
      x.fill();
      x.fillStyle = "#dfe6ef";
      x.beginPath();
      x.ellipse(cx, H - 132 - b * 40, 44 - b * 10, 13, 0, Math.PI, Math.PI * 2);
      x.fill();
    }
  }
  // birch
  {
    const cx = 3 * W + W / 2;
    x.fillStyle = "rgba(74,61,63,0.9)";
    x.beginPath();
    x.ellipse(cx, H - 150, 42, 95, 0, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = hex(BIRCH);
    x.fillRect(cx - 4, H - 200, 8, 200);
    x.fillStyle = "#222";
    for (let k = 0; k < 10; k++) x.fillRect(cx - 4, H - 20 - k * 18, 5, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  // no mipmaps: averaged alpha would make distant alpha-tested trees vanish
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

/** Rasterise everything trees must avoid (pistes, roads, buildings, lifts, props) into a mask. */
function avoidMask(f: WorldFeatures, half: number, res: number, circles: number[]): Uint8ClampedArray {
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
  for (const r of f.roads) line(r.points, r.width + (r.kind === "path" || r.kind === "track" ? 3 : r.kind === "service" ? 6 : 9));
  for (const b of f.buildings) poly(b.points, 3.5);
  for (const l of f.lifts) line(l.points, l.type === "gondola" || l.type === "chair_lift" ? 24 : 12);
  for (let i = 0; i < circles.length; i += 3) {
    ctx.beginPath();
    ctx.arc(X(circles[i]), X(circles[i + 1]), Math.max(1, circles[i + 2] * s), 0, Math.PI * 2);
    ctx.fill();
  }
  return ctx.getImageData(0, 0, res, res).data;
}

interface SmallChunk {
  hi: THREE.InstancedMesh[];
  mid: THREE.InstancedMesh[];
  x0: number; z0: number;
}
interface BigChunk {
  imp: THREE.InstancedMesh | null;
  small: SmallChunk[];
  x0: number; z0: number;
}

const boxDist = (px: number, pz: number, x0: number, z0: number, size: number) => {
  const dx = Math.max(x0 - px, 0, px - (x0 + size));
  const dz = Math.max(z0 - pz, 0, pz - (z0 + size));
  return Math.hypot(dx, dz);
};

/** The live Forest (set by its constructor) so gameplay code can bump into trunks. */
export const forestRegistry: { current: Forest | null } = { current: null };

export class Forest {
  readonly group = new THREE.Group();
  /** per small chunk: flat [x, z, trunkR, height] for collisions */
  private trunks: Float32Array[] = [];
  private tdim = 0;
  private thalf = 0;
  private big: BigChunk[] = [];
  count = 0;
  readonly counts = [0, 0, 0, 0];
  readonly material: THREE.MeshLambertMaterial;
  readonly impostorMat: THREE.MeshLambertMaterial;
  /** forest.png normalisation (so the 97th percentile = 1). */
  maskGain = 1;
  private wind = { value: 0 };
  /** Normalised forest density 0..1 at a point. */
  densityAt: (x: number, z: number) => number = () => 0;
  /** Is the point kept clear (piste, road, building, lift, prop)? */
  isBlocked: (x: number, z: number) => boolean = () => false;

  /** Trunks overlapping the circle (x, z, r): calls fn(tx, tz, trunkR, height) for each. */
  eachTrunk(x: number, z: number, r: number, fn: (tx: number, tz: number, tr: number, h: number) => void): void {
    const d = this.tdim;
    if (!d) return;
    const c0x = Math.max(0, Math.floor((x - r - 1 + this.thalf) / SMALL)), c1x = Math.min(d - 1, Math.floor((x + r + 1 + this.thalf) / SMALL));
    const c0z = Math.max(0, Math.floor((z - r - 1 + this.thalf) / SMALL)), c1z = Math.min(d - 1, Math.floor((z + r + 1 + this.thalf) / SMALL));
    for (let cz = c0z; cz <= c1z; cz++)
      for (let cx = c0x; cx <= c1x; cx++) {
        const a = this.trunks[cz * d + cx];
        if (!a) continue;
        for (let i = 0; i < a.length; i += 4) {
          const dx = a[i] - x, dz = a[i + 1] - z, m = r + a[i + 2];
          if (dx * dx + dz * dz < m * m) fn(a[i], a[i + 1], a[i + 2], a[i + 3]);
        }
      }
  }

  constructor(hf: Heightfield, f: WorldFeatures, forestImg: HTMLImageElement, avoidCircles: number[] = [], target = 240000) {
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
    this.maskGain = 255 / p97;
    this.densityAt = density;
    const MRES = 2048;
    const mask = avoidMask(f, half, MRES, avoidCircles);
    const blocked = (x: number, z: number) => {
      const u = Math.min(MRES - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * MRES)));
      const v = Math.min(MRES - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * MRES)));
      return mask[(v * MRES + u) * 4] > 100;
    };
    this.isBlocked = blocked;

    // candidate positions on a jittered grid, then keep a fraction to hit `target`
    const r = rng(1234);
    const STEP = 4.5;
    const cand: number[] = [];
    let sum = 0;
    for (let z = -half + STEP / 2; z < half; z += STEP)
      for (let x = -half + STEP / 2; x < half; x += STEP) {
        const jx = x + (r() - 0.5) * STEP, jz = z + (r() - 0.5) * STEP;
        let d = density(jx, jz);
        if (d < 0.06) continue;
        const e = hf.heightAt(jx, jz);
        d *= 1 - THREE.MathUtils.smoothstep(e, 488, 526) * 0.92; // thinning at the open fell top
        if (d < 0.06 || blocked(jx, jz)) continue;
        const p = Math.pow(d, 1.3);
        cand.push(jx, jz, p, e);
        sum += p;
      }
    const k = Math.min(1, target / Math.max(1, sum));

    const sdim = Math.ceil((half * 2) / SMALL);
    const bdim = Math.ceil(sdim / GROUP);
    // per small chunk, per type: [x, z, y, yaw, w, h, l]
    const buckets: number[][][] = Array.from({ length: sdim * sdim }, () => Array.from({ length: TYPES }, () => []));
    for (let i = 0; i < cand.length; i += 4) {
      if (r() > cand[i + 2] * k) continue;
      const x = cand[i], z = cand[i + 1], e = cand[i + 3];
      const up = THREE.MathUtils.smoothstep(e, 300, 415);
      const roll = r();
      let type: TreeType;
      if (roll < up * 0.82) type = 1;
      else if (roll < up * 0.82 + 0.13) type = 3;
      else if (roll < up * 0.82 + 0.13 + 0.14 * (1 - up)) type = 2;
      else type = 0;
      let h: number;
      if (type === 1) h = 3 + r() * 4.5 * (1 - up * 0.4);
      else if (type === 2) h = 9 + r() * 8;
      else if (type === 3) h = 5 + r() * 7 * (1 - up * 0.6);
      else h = (5 + r() * r() * 12) * (1 - up * 0.45);
      const w = h * (type === 1 ? 0.7 + r() * 0.35 : 0.8 + r() * 0.4);
      const cx = Math.min(sdim - 1, Math.floor((x + half) / SMALL));
      const cz = Math.min(sdim - 1, Math.floor((z + half) / SMALL));
      buckets[cz * sdim + cx][type].push(x, z, hf.heightAt(x, z) - 0.35, r() * Math.PI * 2, w, h, 0.82 + r() * 0.3);
    }

    // trunk circles for collisions (birches and pines are slim, spruces have skirts of branches)
    this.tdim = sdim;
    this.thalf = half;
    this.trunks = buckets.map((types) => {
      const out: number[] = [];
      types.forEach((b, t) => {
        for (let o = 0; o < b.length; o += 7) out.push(b[o], b[o + 1], (t === 2 || t === 3 ? 0.16 : 0.22) + b[o + 4] * 0.035, b[o + 5]);
      });
      return new Float32Array(out);
    });
    forestRegistry.current = this;

    const geos = ([0, 1, 2, 3] as TreeType[]).map((t) => [treeGeometry(t, 0), treeGeometry(t, 1)]);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    // gentle wind sway, growing towards the crown (per-tree phase from its position)
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = this.wind;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uWind;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  vec2 ip = instanceMatrix[3].xz;
  float ph = uWind * 1.1 + ip.x * 0.071 + ip.y * 0.053;
  float sway = (sin(ph) + 0.4 * sin(ph * 2.3 + 1.7)) * 0.018 * position.y * position.y;
  transformed.x += sway;
  transformed.z += sway * 0.6 * cos(ph * 0.7);
}
#endif`,
        );
    };
    mat.customProgramCacheKey = () => "tree-wind";
    this.material = mat;
    this.impostorMat = this.makeImpostorMaterial();
    const impGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);

    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    const upV = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    for (let bz = 0; bz < bdim; bz++)
      for (let bx = 0; bx < bdim; bx++) {
        const bc: BigChunk = { imp: null, small: [], x0: -half + bx * BIG, z0: -half + bz * BIG };
        const impMats: number[] = [];
        for (let sz = bz * GROUP; sz < Math.min(sdim, bz * GROUP + GROUP); sz++)
          for (let sx = bx * GROUP; sx < Math.min(sdim, bx * GROUP + GROUP); sx++) {
            const types = buckets[sz * sdim + sx];
            const sc0: SmallChunk = { hi: [], mid: [], x0: -half + sx * SMALL, z0: -half + sz * SMALL };
            types.forEach((b, t) => {
              const n = b.length / 7;
              if (!n) return;
              const hi = new THREE.InstancedMesh(geos[t][0], mat, n);
              for (let i = 0; i < n; i++) {
                const o = i * 7;
                p.set(b[o], b[o + 2], b[o + 1]);
                q.setFromAxisAngle(upV, b[o + 3]);
                sc.set(b[o + 4], b[o + 5], b[o + 4]);
                m.compose(p, q, sc);
                hi.setMatrixAt(i, m);
                const l = b[o + 6];
                hi.setColorAt(i, col.setRGB(l, l, l * 1.02));
                impMats.push(b[o], b[o + 2], b[o + 1], b[o + 4], b[o + 5], l, t);
              }
              hi.computeBoundingSphere();
              const mid = new THREE.InstancedMesh(geos[t][1], mat, n);
              mid.instanceMatrix = hi.instanceMatrix;
              mid.instanceColor = hi.instanceColor;
              mid.boundingSphere = hi.boundingSphere;
              hi.visible = mid.visible = false;
              hi.name = "trees-hi";
              mid.name = "trees-mid";
              this.group.add(hi, mid);
              sc0.hi.push(hi);
              sc0.mid.push(mid);
              this.count += n;
              this.counts[t] += n;
            });
            bc.small.push(sc0);
          }
        const n = impMats.length / 7;
        if (n) {
          const imp = new THREE.InstancedMesh(impGeo, this.impostorMat, n);
          for (let i = 0; i < n; i++) {
            const o = i * 7;
            // the impostor quad is as wide as the crown (~0.45 x unit width)
            m.makeScale(impMats[o + 3] * 0.46, impMats[o + 4], 1).setPosition(impMats[o], impMats[o + 1], impMats[o + 2]);
            imp.setMatrixAt(i, m);
            imp.setColorAt(i, col.setRGB(impMats[o + 5], impMats[o + 6] / 3, 0));
          }
          imp.computeBoundingSphere();
          if (imp.boundingSphere) imp.boundingSphere.radius += 10;
          imp.name = "trees-impostor";
          this.group.add(imp);
          bc.imp = imp;
        }
        this.big.push(bc);
      }
  }

  private makeImpostorMaterial(): THREE.MeshLambertMaterial {
    const mat = new THREE.MeshLambertMaterial({ map: impostorTexture(), alphaTest: 0.45, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace(
          "#include <defaultnormal_vertex>",
          `vec3 impP = vec3(instanceMatrix[3]);
vec3 toCam = cameraPosition - impP; toCam.y = 0.0; toCam = normalize(toCam + vec3(1e-4, 0.0, 0.0));
vec3 transformedNormal = normalize((viewMatrix * vec4(normalize(toCam * 0.45 + vec3(0.0, 0.9, 0.0)), 0.0)).xyz);`,
        )
        .replace(
          "#include <uv_vertex>",
          `vMapUv = vec2((floor(instanceColor.g * 3.0 + 0.5) + uv.x) / 4.0, uv.y);`,
        )
        .replace("#include <color_vertex>", "vColor.rgb = vec3(instanceColor.r);")
        .replace(
          "#include <project_vertex>",
          `vec3 impR = vec3(toCam.z, 0.0, -toCam.x);
float impW = length(instanceMatrix[0].xyz), impH = length(instanceMatrix[1].xyz);
// lean the card back towards a camera that looks down, so trees keep their silhouette from above
vec3 toCam3 = normalize(cameraPosition - impP);
float lean = clamp(toCam3.y * 1.1, 0.0, 0.85);
vec3 back = -toCam; // away from the camera, horizontally
vec3 impU = normalize(vec3(0.0, 1.0, 0.0) * (1.0 - lean) + back * lean);
vec3 impWP = impP + impR * position.x * impW + impU * position.y * impH;
vec4 mvPosition = viewMatrix * vec4(impWP, 1.0);
gl_Position = projectionMatrix * mvPosition;`,
        );
    };
    mat.customProgramCacheKey = () => "tree-impostor";
    return mat;
  }

  update(camera: THREE.Camera, maxDist: number): void {
    this.wind.value = performance.now() / 1000;
    const px = camera.position.x, pz = camera.position.z;
    for (const b of this.big) {
      const d = boxDist(px, pz, b.x0, b.z0, BIG);
      const expand = d < LOD_EXPAND;
      if (b.imp) b.imp.visible = !expand && d < maxDist;
      for (const s of b.small) {
        const sd = boxDist(px, pz, s.x0, s.z0, SMALL);
        const hi = expand && sd < LOD_HI;
        const mid = expand && !hi;
        for (const m of s.hi) m.visible = hi;
        for (const m of s.mid) m.visible = mid;
      }
    }
  }
}

/** Brighten foliage a little at night (readability over realism). */
export function setForestNight(f: Forest, n: number): void {
  f.material.color.setScalar(1 + 1.2 * n);
  f.impostorMat.color.setScalar(1 + 1.2 * n);
}
