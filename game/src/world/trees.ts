import * as THREE from "three";
import { artMaterial, artModel } from "../art/hooks";
import { season } from "../season";
import { alpineModel, loadAlpine } from "./alpine";
import { surveyM } from "./fell";
import type { WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import { softEdges } from "./softEdges";
import { reseedableRng, rng } from "./util";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BUDGET } from "../render/budget";
import { hiDetail, quality } from "../render/quality";
import { ParkingGroup } from "../render/parking";
import type { DrawnViews } from "../render/drawnViews";
import { SeenInstances, seesInstance, shapeSphere } from "../render/seenInstances";
import { ViewGate } from "../render/viewGate";
import { TOUCH } from "../ui/device";
import { CloseTrees } from "./closeTrees";
import { SPRUCE_HD, SPRUCE_LOW, SPRUCE_LOW_FAR, SPRUCE_MID, spruceCrown, type SpruceShape, type SprucePalette } from "./spruce";

const SMALL = 225;
const GROUP = 3;
const BIG = SMALL * GROUP;
const CELLS = 2;
const CELL = SMALL / CELLS;
const LODS = {
  lite: { hi: 90, expand: 520 },
  medium: { hi: 150, expand: 640 },
  high: { hi: 210, expand: 760 },
};
const lodRange = () => (quality.tier === "low" || (TOUCH && quality.tier !== "high") ? LODS.lite : quality.tier === "medium" ? LODS.medium : LODS.high);

const GREEN = new THREE.Color("#0e2317");
const GREEN2 = new THREE.Color("#18301f");
const SNOW = new THREE.Color("#e8eef6");
const BARK = new THREE.Color("#3a2c22");
const PINE_BARK = new THREE.Color("#7a4a2c");
const BIRCH = new THREE.Color("#e4e2dc");
const TWIGS = new THREE.Color("#6e6266");

type TreeType = 0 | 1 | 2 | 3;
const TYPES = 4;

class G {
  pos: number[] = [];
  col: number[] = [];
  tri(a: number[], b: number[], c: number[], ca: THREE.Color, cb = ca, cc = ca): void {
    this.pos.push(...a, ...b, ...c);
    this.col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  }
  tube(r0: number, r1: number, y0: number, y1: number, segs: number, c0: THREE.Color, c1 = c0, ox = 0, oz = 0): void {
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2,
        a1 = ((s + 1) / segs) * Math.PI * 2;
      const p = (a: number, r: number, y: number) => [ox + Math.cos(a) * r, y, oz + Math.sin(a) * r];
      this.tri(p(a0, r0, y0), p(a0, r1, y1), p(a1, r0, y0), c0, c1, c0);
      this.tri(p(a1, r0, y0), p(a0, r1, y1), p(a1, r1, y1), c0, c1, c1);
    }
  }
  tier(
    radius: number,
    y0: number,
    h: number,
    segs: number,
    cBase: THREE.Color,
    cMid: THREE.Color,
    cTop: THREE.Color,
    simple: boolean,
    bulge = 0.5,
    rot = 0,
    jitter = 0,
    ox = 0,
    oz = 0,
  ): void {
    const yTop = y0 + h;
    const rf = (a: number) => radius * (1 + jitter * (0.6 * Math.sin(3 * a + rot * 3.1) + 0.4 * Math.sin(5 * a + rot * 7.3)));
    const yd = (a: number) => y0 - jitter * h * 0.35 * (0.6 * Math.sin(3 * a + rot * 3.1) + 0.4 * Math.sin(5 * a + rot * 7.3));
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2 + rot,
        a1 = ((s + 1) / segs) * Math.PI * 2 + rot;
      const p0 = [ox + Math.cos(a0) * rf(a0), yd(a0), oz + Math.sin(a0) * rf(a0)];
      const p1 = [ox + Math.cos(a1) * rf(a1), yd(a1), oz + Math.sin(a1) * rf(a1)];
      const top = [ox, yTop, oz];
      if (simple) {
        this.tri(p0, top, p1, cBase, cTop, cBase);
        continue;
      }
      const ym = y0 + h * 0.45;
      const m0 = [ox + Math.cos(a0) * rf(a0) * bulge, ym, oz + Math.sin(a0) * rf(a0) * bulge];
      const m1 = [ox + Math.cos(a1) * rf(a1) * bulge, ym, oz + Math.sin(a1) * rf(a1) * bulge];
      this.tri(p0, m0, p1, cBase, cMid, cBase);
      this.tri(p1, m0, m1, cBase, cMid, cMid);
      this.tri(m0, top, m1, cMid, cTop, cMid);
    }
  }
  rod(a: number[], b: number[], r0: number, r1: number, c0: THREE.Color, c1 = c0, segs = 3): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const u = new THREE.Vector3(0, 1, 0).cross(d);
    if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
    u.normalize();
    const v = d.clone().cross(u).normalize();
    const ring = (p: number[], r: number, s: number) => {
      const t = (s / segs) * Math.PI * 2;
      return [
        p[0] + (u.x * Math.cos(t) + v.x * Math.sin(t)) * r,
        p[1] + (u.y * Math.cos(t) + v.y * Math.sin(t)) * r,
        p[2] + (u.z * Math.cos(t) + v.z * Math.sin(t)) * r,
      ];
    };
    for (let s = 0; s < segs; s++) {
      const a0 = ring(a, r0, s),
        a1 = ring(a, r0, s + 1),
        b0 = ring(b, r1, s),
        b1 = ring(b, r1, s + 1);
      this.tri(a0, b0, a1, c0, c1, c0);
      this.tri(a1, b0, b1, c0, c1, c1);
    }
  }
  geometry(): THREE.BufferGeometry {
    let g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g = mergeVertices(g, 1e-5);
    g.computeVertexNormals();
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

function treeGeometry(type: TreeType, lod: 0 | 1, extra?: (g: G) => void, crown: SpruceShape = SPRUCE_LOW): THREE.BufferGeometry {
  const g = new G();
  const simple = lod === 1;
  if (type === 0) {
    if (!simple) g.tube(0.018, 0.012, 0, 0.14, 4, BARK);
    spruceCrown((x, y, z, ca, cb, cc) => g.tri(x, y, z, ca, cb, cc), simple ? SPRUCE_MID : crown, SPRUCE_PALETTE, simple);
  } else if (type === 1) {
    const rings = simple ? 5 : 10,
      segs = simple ? 6 : 10;
    const rr = rng(4);
    const ph = Array.from({ length: 6 }, () => rr() * 6.28);
    const ring: { p: number[]; c: THREE.Color }[][] = [];
    let lx = 0,
      lz = 0;
    for (let k = 0; k <= rings; k++) {
      const y = (k / rings) * 0.94;
      lx += (rr() - 0.5) * 0.03;
      lz += (rr() - 0.5) * 0.03;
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
        const a0 = ring[k][s],
          a1 = ring[k][(s + 1) % segs],
          b0 = ring[k + 1][s],
          b1 = ring[k + 1][(s + 1) % segs];
        g.tri(a0.p, b0.p, a1.p, a0.c, b0.c, a1.c);
        g.tri(a1.p, b0.p, b1.p, a1.c, b0.c, b1.c);
      }
    const top = [lx, 1, lz];
    for (let s = 0; s < segs; s++) {
      const a0 = ring[rings][s],
        a1 = ring[rings][(s + 1) % segs];
      g.tri(a0.p, top, a1.p, a0.c, SNOW, a1.c);
    }
  } else if (type === 2) {
    const DARK_BARK = mix(BARK, PINE_BARK, 0.35);
    g.tube(0.024, 0.019, 0, 0.35, simple ? 3 : 5, DARK_BARK, mix(DARK_BARK, PINE_BARK, 0.6));
    g.tube(0.019, 0.01, 0.35, 0.9, simple ? 3 : 5, mix(DARK_BARK, PINE_BARK, 0.6), PINE_BARK);
    const rr = rng(29);
    const clumps = simple ? 4 : 7;
    for (let b = 0; b < clumps; b++) {
      const f = b / clumps;
      const a = b * 2.4 + rr() * 0.8;
      const off = (1 - f) * (0.03 + rr() * 0.05);
      const y = 0.42 + f * 0.46 + rr() * 0.03;
      const ox = Math.cos(a) * off,
        oz = Math.sin(a) * off;
      if (!simple) g.rod([0, y - 0.04, 0], [ox, y + 0.01, oz], 0.007, 0.004, PINE_BARK);
      const c = mix(GREEN2, GREEN, rr() * 0.6);
      g.tier(
        (0.06 + (1 - f) * 0.06) * (0.85 + rr() * 0.3) * (simple ? 1.2 : 1),
        y - (simple ? 0.03 : 0),
        (0.12 + rr() * 0.05) * (simple ? 1.5 : 1),
        simple ? 6 : 8,
        c,
        mix(c, SNOW, 0.6),
        SNOW,
        simple,
        0.8,
        a,
        0.18,
        ox,
        oz,
      );
    }
  } else {
    const segs = simple ? 3 : 5;
    const bend = (y: number) => 0.015 * Math.sin(y * 4.1);
    for (let k = 0; k < (simple ? 1 : 6); k++) {
      const y0 = simple ? 0 : k * 0.15,
        y1 = simple ? 0.85 : (k + 1) * 0.15;
      g.tube(0.02 - y0 * 0.014, 0.02 - y1 * 0.014, y0, y1, segs, k % 2 ? BIRCH : mix(BIRCH, BARK, k === 0 ? 0.55 : 0.25), BIRCH, simple ? 0 : bend(y0));
    }
    const tw = TWIGS,
      twTip = mix(TWIGS, new THREE.Color("#8a6f6a"), 0.5);
    if (simple) {
      g.tier(0.12, 0.38, 0.6, 5, tw, mix(tw, SNOW, 0.25), tw, true, 1.1, 0, 0.15);
    } else {
      const rr = rng(41);
      const prim = 9;
      for (let i = 0; i < prim; i++) {
        const y = 0.3 + (i / prim) * 0.55 + rr() * 0.04;
        const a = i * 2.39996 + rr() * 0.5;
        const L = (0.13 + rr() * 0.07) * (1 - (i / prim) * 0.55);
        const up = 0.55 + rr() * 0.35 + (i / prim) * 0.4;
        const base = [bend(y), y, 0];
        const tip = [base[0] + Math.cos(a) * L, y + L * up, Math.sin(a) * L];
        g.rod(base, tip, 0.006, 0.003, tw, twTip);
        for (let j = 0; j < 3; j++) {
          const t = 0.35 + j * 0.25;
          const p = [base[0] + (tip[0] - base[0]) * t, base[1] + (tip[1] - base[1]) * t, base[2] + (tip[2] - base[2]) * t];
          const a2 = a + (j % 2 ? 0.7 : -0.7) + (rr() - 0.5) * 0.4,
            L2 = L * (0.45 + rr() * 0.25);
          g.rod(p, [p[0] + Math.cos(a2) * L2, p[1] + L2 * (0.15 + rr() * 0.5), p[2] + Math.sin(a2) * L2], 0.0035, 0.0015, tw, twTip);
        }
      }
      g.rod([bend(0.9), 0.9, 0], [bend(1), 1.0, 0.01], 0.006, 0.002, tw, twTip);
    }
  }
  extra?.(g);
  return g.geometry();
}

const UNDER = new THREE.Color("#0a1a10");
const SNOW_SHADE = new THREE.Color("#b9c6d8");
const CLUMP = new THREE.Color("#f4f4f6");

function hdTier(g: G, R: number, y0: number, h: number, segs: number, c: THREE.Color, rot: number, rr: () => number, snow = 1, ox = 0, oz = 0): void {
  const A: number[][] = [],
    B: number[][] = [];
  for (let s = 0; s < segs; s++) {
    const a = rot + (s / segs) * Math.PI * 2;
    const jag = (s % 2 ? 0.8 : 1.0) * (0.88 + rr() * 0.24);
    A.push([ox + Math.cos(a) * R * jag, y0 - h * 0.3 * (jag - 0.6), oz + Math.sin(a) * R * jag]);
    const ab = a + (rr() - 0.5) * 0.25;
    const rb = R * jag * (0.78 + rr() * 0.06);
    B.push([ox + Math.cos(ab) * rb, y0 + h * (0.03 + rr() * 0.05), oz + Math.sin(ab) * rb]);
  }
  const U = [ox + 0.002, y0 + h * 0.45, oz],
    top = [ox + 0.002, y0 + h, oz + 0.001];
  const tip = mix(c, UNDER, 0.3),
    fringe = mix(c, GREEN2, 0.6);
  const edge = mix(fringe, SNOW_SHADE, 0.2 * snow),
    cap = mix(c, SNOW, snow);
  const lips = B.map((_, s) => mix(c, mix(SNOW_SHADE, SNOW, 0.5), snow * (s % 2 ? 0.35 + rr() * 0.25 : 1)));
  for (let s = 0; s < segs; s++) {
    const n = (s + 1) % segs,
      lip = lips[s],
      lipN = lips[n];
    g.tri(A[n], U, A[s], UNDER, UNDER, UNDER);
    g.tri(A[s], B[s], A[n], tip, edge, tip);
    g.tri(A[n], B[s], B[n], tip, edge, edge);
    g.tri(B[s], top, B[n], lip, cap, lipN);
  }
}

function hdClump(g: G, x: number, y: number, z: number, w: number, ht: number, rot: number): void {
  const ring: number[][] = [];
  for (let i = 0; i < 5; i++) {
    const a = rot + (i / 5) * Math.PI * 2;
    const r = w * (0.8 + (0.25 * ((i * 7) % 3)) / 2);
    ring.push([x + Math.cos(a) * r, y - ht * 0.35, z + Math.sin(a) * r]);
  }
  const apex = [x + Math.cos(rot) * w * 0.15, y + ht, z + Math.sin(rot) * w * 0.15];
  for (let i = 0; i < 5; i++) g.tri(ring[i], apex, ring[(i + 1) % 5], SNOW_SHADE, CLUMP, SNOW_SHADE);
}

const SPRUCE_PALETTE: SprucePalette = { mix, green: GREEN, green2: GREEN2, under: UNDER, snow: SNOW, shade: SNOW_SHADE, clump: CLUMP };

function treeGeometryHd(type: TreeType, lod: 0 | 1): THREE.BufferGeometry {
  const g = new G();
  if (type === 0 && lod === 0) {
    g.tube(0.018, 0.012, 0, 0.14, 4, BARK);
    spruceCrown((x, y, z, ca, cb, cc) => g.tri(x, y, z, ca, cb, cc), SPRUCE_HD, SPRUCE_PALETTE, false);
  } else if (type === 0) {
    spruceCrown((x, y, z, ca, cb, cc) => g.tri(x, y, z, ca, cb, cc), SPRUCE_MID, SPRUCE_PALETTE, true);
  } else if (type === 2 && lod === 0) {
    const DARK_BARK = mix(BARK, PINE_BARK, 0.35);
    g.tube(0.024, 0.019, 0, 0.35, 5, DARK_BARK, mix(DARK_BARK, PINE_BARK, 0.6));
    g.tube(0.019, 0.01, 0.35, 0.9, 5, mix(DARK_BARK, PINE_BARK, 0.6), PINE_BARK);
    const rr = rng(29);
    const clumps = 7;
    for (let b = 0; b < clumps; b++) {
      const f = b / clumps;
      const a = b * 2.4 + rr() * 0.8;
      const off = (1 - f) * (0.03 + rr() * 0.05);
      const y = 0.42 + f * 0.46 + rr() * 0.03;
      const ox = Math.cos(a) * off,
        oz = Math.sin(a) * off;
      g.rod([0, y - 0.04, 0], [ox, y + 0.01, oz], 0.007, 0.004, PINE_BARK);
      const c = mix(GREEN2, GREEN, rr() * 0.6);
      const R = (0.06 + (1 - f) * 0.06) * (0.85 + rr() * 0.3);
      const h = 0.1 + rr() * 0.04;
      hdTier(g, R, y, h, 7, c, a, rr, 0.95, ox, oz);
      if (b % 2 === 0) hdClump(g, ox + Math.cos(a + 1) * R * 0.45, y + h * 0.5, oz + Math.sin(a + 1) * R * 0.45, R * 0.4, h * 0.22, a);
    }
  } else {
    return treeGeometry(
      type,
      lod,
      type === 1 && lod === 0
        ? (gg) => {
            const rr = rng(44);
            for (let k = 0; k < 7; k++) {
              const y = 0.15 + (k / 7) * 0.7 + rr() * 0.05;
              const a = k * 2.4 + rr();
              const r = 0.25 * (1 - Math.pow(y, 1.6) * 0.78) * 0.95;
              hdClump(gg, Math.cos(a) * r, y, Math.sin(a) * r, 0.07 * (1 - y * 0.5), 0.05, a);
            }
          }
        : undefined,
    );
  }
  return g.geometry();
}

function impostorTexture(): THREE.CanvasTexture {
  const W = 128,
    H = 256;
  const c = document.createElement("canvas");
  c.width = W * TYPES;
  c.height = H;
  const x = c.getContext("2d")!;
  const r = rng(8);
  const hex = (col: THREE.Color) => "#" + col.getHexString();
  const k4 = (t: number) => (t % 3 === 0 ? "#cbd6e4" : "#e9eff7");
  {
    const cx = W / 2;
    x.fillStyle = hex(BARK);
    x.fillRect(cx - 3, H - 30, 6, 30);
    for (let t = 0; t < 8; t++) {
      const f = t / 7;
      const yb = H - 16 - f * 196,
        w = W * 0.9 * (1 - f * 0.82),
        h = 52 - f * 14;
      x.fillStyle = hex(t % 2 ? GREEN : GREEN2);
      x.beginPath();
      x.moveTo(cx, yb - h);
      x.lineTo(cx - w / 2, yb + h * 0.1);
      for (let k = 0; k < 4; k++)
        x.quadraticCurveTo(cx - w / 2 + (w * (k + 0.5)) / 4, yb - h * 0.12 + (r() - 0.5) * 6, cx - w / 2 + (w * (k + 1)) / 4, yb + h * (0.1 - 0.12 * (k % 2)));
      x.closePath();
      x.fill();
      x.fillStyle = k4(t);
      for (let k = 0; k < 4; k++) {
        const ex = cx + (k - 1.5) * w * 0.22 + (r() - 0.5) * 5;
        x.beginPath();
        x.ellipse(ex, yb - h * 0.2 - Math.abs(k - 1.5) * 4, w * 0.14, h * 0.2, 0, 0, Math.PI * 2);
        x.fill();
      }
    }
  }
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
  {
    const cx = 2 * W + W / 2;
    x.fillStyle = hex(PINE_BARK);
    x.fillRect(cx - 4, H - 200, 8, 200);
    for (let b = 0; b < 6; b++) {
      const ox = (r() - 0.5) * 18,
        y = H - 112 - b * 23,
        w = 34 - b * 3.5;
      x.fillStyle = hex(GREEN2);
      x.beginPath();
      x.ellipse(cx + ox, y, w, 17, 0, 0, Math.PI * 2);
      x.fill();
      x.fillStyle = "#dfe6ef";
      x.beginPath();
      x.ellipse(cx + ox, y - 8, w * 0.8, 8, 0, Math.PI, Math.PI * 2);
      x.fill();
    }
  }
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
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, z: number, scale: number, seed: number): number {
  const gx = x / scale,
    gz = z / scale;
  const ix = Math.floor(gx),
    iz = Math.floor(gz);
  let fx = gx - ix,
    fz = gz - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed),
    b = hash2(ix + 1, iz, seed),
    c = hash2(ix, iz + 1, seed),
    d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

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
  for (const b of f.buildings) poly(b.points, FOREST_OFF_WALL_M);
  for (const l of f.lifts) line(l.points, l.type === "gondola" || l.type === "chair_lift" ? 24 : 12);
  for (let i = 0; i < circles.length; i += 3) {
    ctx.beginPath();
    ctx.arc(X(circles[i]), X(circles[i + 1]), Math.max(1, circles[i + 2] * s), 0, Math.PI * 2);
    ctx.fill();
  }
  return ctx.getImageData(0, 0, res, res).data;
}

interface TreeCell {
  hi: THREE.InstancedMesh[];
  lo: THREE.InstancedMesh[];
  mid: THREE.InstancedMesh[];
  x0: number;
  z0: number;
  /** from the camera */
  dist: number;
}
interface SmallChunk {
  mid: THREE.InstancedMesh[];
  cells: TreeCell[];
  box: THREE.Box3;
  x0: number;
  z0: number;
  /** its cells are all hidden already */
  far?: boolean;
}
interface BigChunk {
  imp: THREE.InstancedMesh | null;
  mid: THREE.InstancedMesh[];
  small: SmallChunk[];
  x0: number;
  z0: number;
  /** all but its impostor is hidden already */
  far?: boolean;
}

const VILLAGE_TREES = 150;
const VILLAGE_TREES_LOW = 70;

const trunkRadius = (type: TreeType, w: number): number => (type === 2 || type === 3 ? 0.16 : 0.22) + w * 0.035;
const baseReach = (trunkR: number): number => Math.max(trunkR, (trunkR - 0.16) * 8.6);
function baseHit(a: ArrayLike<number>, x: number, z: number, r: number): boolean {
  for (let i = 0; i + 3 < a.length; i += 4) {
    const dx = a[i] - x,
      dz = a[i + 1] - z,
      m = r + baseReach(a[i + 2]);
    if (dx * dx + dz * dz < m * m) return true;
  }
  return false;
}

export const FOREST_OFF_WALL_M = 3.5;
/** Half the width of the branches of a tree near the ground, as a part of its width. */
export const BRANCH_SHARE = 0.26;

const MERGE_MIN_SEEN = 6;
const HD_NEAR = 90;
/** Room for the merged trees of each kind whose shadows may reach the player. */
const FAR_SHADES = 4096;
const viewMatrix = new THREE.Matrix4();
const viewFrustum = new THREE.Frustum();

const boxDist = (px: number, pz: number, x0: number, z0: number, size: number) => {
  const dx = Math.max(x0 - px, 0, px - (x0 + size));
  const dz = Math.max(z0 - pz, 0, pz - (z0 + size));
  return Math.hypot(dx, dz);
};

export const forestRegistry: { current: Forest | null } = { current: null };

export function forestDensity(forestImg: HTMLImageElement, half: number): { density: (x: number, z: number) => number; maskGain: number } {
  const fw = forestImg.width,
    fh = forestImg.height;
  const fc = document.createElement("canvas");
  fc.width = fw;
  fc.height = fh;
  const fctx = fc.getContext("2d", { willReadFrequently: true })!;
  fctx.drawImage(forestImg, 0, 0);
  const fpx = fctx.getImageData(0, 0, fw, fh).data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < fpx.length; i += 4) hist[fpx[i]]++;
  let acc = 0,
    p97 = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= 0.97 * fw * fh) {
      p97 = Math.max(v, 1);
      break;
    }
  }
  const density = (x: number, z: number) => {
    const u = Math.min(fw - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * fw)));
    const v = Math.min(fh - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * fh)));
    return Math.min(1, fpx[(v * fw + u) * 4] / p97);
  };
  return { density, maskGain: 255 / p97 };
}

export class Forest {
  villageTrees = 0;
  readonly group = new ParkingGroup();
  private readonly gate = new ViewGate();
  private trunks: Float32Array[] = [];
  private tdim = 0;
  private thalf = 0;
  private big: BigChunk[] = [];
  count = 0;
  readonly counts = [0, 0, 0, 0];
  readonly material: THREE.MeshLambertMaterial;
  readonly impostorMat: THREE.MeshLambertMaterial;
  /** Of the near level and the finer models that take over from it, where the style has those. */
  nearMats: THREE.MeshLambertMaterial[] = [];
  private close: CloseTrees | null = null;
  maskGain = 1;
  private hdActive = false;
  private requestedModels = false;
  private snowCover = { value: 1 };
  private wind = { value: 0 };
  readonly fill = { value: 1 };
  readonly fillColor = { value: new THREE.Color(0.012, 0.03, 0.018) };
  private geos: THREE.BufferGeometry[][] = [];
  private liteGeos: THREE.BufferGeometry[][] | null = null;
  private styled = false;
  private hdGeos: THREE.BufferGeometry[][] | null = null;
  /** The two levels nearest the camera, tree by tree: in the picture and in the shadow map. Null where the budget thins the cells out itself. */
  private picked: { picture: SeenInstances[][]; shade: SeenInstances[][] } | null = null;
  private readonly nearCells: [TreeCell[], TreeCell[]] = [[], []];
  /** Drawn as one mesh from afar, but their shadows are picked too: under a low sun they reach the player. */
  private readonly mergedChunks: SmallChunk[] = [];
  private readonly seenFrom = new THREE.Matrix4();
  private readonly shadeFrom = new THREE.Matrix4();
  private lodMeshes: { m: THREE.InstancedMesh; t: TreeType; lod: 0 | 1 | 2 }[] = [];
  densityAt: (x: number, z: number) => number = () => 0;
  isBlocked: (x: number, z: number) => boolean = () => false;

  private readonly unplanted: number[] = [];
  private maxReach = 0;

  private shotTrunks: Float32Array[] = [];

  eachShotTrunk(x: number, z: number, r: number, fn: (tx: number, tz: number, tr: number, h: number) => void): void {
    const d = this.tdim;
    if (!d) return;
    const c0x = Math.max(0, Math.floor((x - r - 1 + this.thalf) / SMALL)),
      c1x = Math.min(d - 1, Math.floor((x + r + 1 + this.thalf) / SMALL));
    const c0z = Math.max(0, Math.floor((z - r - 1 + this.thalf) / SMALL)),
      c1z = Math.min(d - 1, Math.floor((z + r + 1 + this.thalf) / SMALL));
    for (let cz = c0z; cz <= c1z; cz++)
      for (let cx = c0x; cx <= c1x; cx++) {
        const a = this.shotTrunks[cz * d + cx];
        if (!a) continue;
        for (let i = 0; i < a.length; i += 4) {
          const dx = a[i] - x,
            dz = a[i + 1] - z,
            m = r + a[i + 2];
          if (dx * dx + dz * dz < m * m) fn(a[i], a[i + 1], a[i + 2], a[i + 3]);
        }
      }
  }

  treeBaseNear(x: number, z: number, r: number, all: boolean): boolean {
    const d = this.tdim;
    if (!d) return false;
    const reach = r + this.maxReach;
    const c0x = Math.max(0, Math.floor((x - reach + this.thalf) / SMALL)),
      c1x = Math.min(d - 1, Math.floor((x + reach + this.thalf) / SMALL));
    const c0z = Math.max(0, Math.floor((z - reach + this.thalf) / SMALL)),
      c1z = Math.min(d - 1, Math.floor((z + reach + this.thalf) / SMALL));
    for (let cz = c0z; cz <= c1z; cz++)
      for (let cx = c0x; cx <= c1x; cx++) {
        const a = this.trunks[cz * d + cx];
        if (a && baseHit(a, x, z, r)) return true;
      }
    return all && baseHit(this.unplanted, x, z, r);
  }

  eachTrunk(x: number, z: number, r: number, fn: (tx: number, tz: number, tr: number, h: number) => void): void {
    const d = this.tdim;
    if (!d) return;
    const c0x = Math.max(0, Math.floor((x - r - 1 + this.thalf) / SMALL)),
      c1x = Math.min(d - 1, Math.floor((x + r + 1 + this.thalf) / SMALL));
    const c0z = Math.max(0, Math.floor((z - r - 1 + this.thalf) / SMALL)),
      c1z = Math.min(d - 1, Math.floor((z + r + 1 + this.thalf) / SMALL));
    for (let cz = c0z; cz <= c1z; cz++)
      for (let cx = c0x; cx <= c1x; cx++) {
        const a = this.trunks[cz * d + cx];
        if (!a) continue;
        for (let i = 0; i < a.length; i += 4) {
          const dx = a[i] - x,
            dz = a[i + 1] - z,
            m = r + a[i + 2];
          if (dx * dx + dz * dz < m * m) fn(a[i], a[i + 1], a[i + 2], a[i + 3]);
        }
      }
  }

  constructor(
    hf: Heightfield,
    f: WorldFeatures,
    forestImg: HTMLImageElement,
    avoidCircles: number[] = [],
    crowded: (x: number, z: number, w: number, h: number) => boolean = () => false,
    target = 240000,
  ) {
    this.group.name = "forest";
    const half = hf.half;
    const { density, maskGain } = forestDensity(forestImg, half);
    this.maskGain = maskGain;
    this.densityAt = density;
    const MRES = 2048;
    const mask = avoidMask(f, half, MRES, avoidCircles);
    const soft = softEdges(mask, MRES);
    const mIdx = (x: number, z: number) => {
      const u = Math.min(MRES - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * MRES)));
      const v = Math.min(MRES - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * MRES)));
      return (v * MRES + u) * 4;
    };
    const blocked = (x: number, z: number) => mask[mIdx(x, z)] > 100;
    const edgeAt = (x: number, z: number) => soft(((x + half) / (2 * half)) * MRES, ((z + half) / (2 * half)) * MRES);
    const clumpAt = (x: number, z: number) => vnoise(x, z, 70, 11) * 0.65 + vnoise(x, z, 23, 12) * 0.35;
    const ageAt = (x: number, z: number) => vnoise(x, z, 260, 13);
    this.isBlocked = blocked;

    const r = rng(1234);
    const STEP = 4.5;
    const cand: number[] = [];
    let sum = 0;
    for (let z = -half + STEP / 2; z < half; z += STEP)
      for (let x = -half + STEP / 2; x < half; x += STEP) {
        const jx = x + (r() - 0.5) * STEP,
          jz = z + (r() - 0.5) * STEP;
        let d = density(jx, jz);
        if (d < 0.06) continue;
        // Survey metres: the forest is grown on the surveyed fell, so the same trees stand when it is drawn taller.
        const e = surveyM(hf.heightAt(jx, jz));
        d *= 1 - THREE.MathUtils.smoothstep(e, 488, 526) * 0.92;
        if (d < 0.06 || blocked(jx, jz)) continue;
        const cl = clumpAt(jx, jz);
        d *= THREE.MathUtils.smoothstep(cl, 0.18, 0.42) * (0.55 + 0.75 * cl);
        d *= 1 - 0.45 * THREE.MathUtils.smoothstep(edgeAt(jx, jz), 0.12, 0.45);
        if (d < 0.03) continue;
        const p = Math.pow(d, 1.3);
        cand.push(jx, jz, p, e);
        sum += p;
      }
    const k = Math.min(1, target / Math.max(1, sum));

    const sdim = Math.ceil((half * 2) / SMALL);
    const bdim = Math.ceil(sdim / GROUP);
    const buckets: number[][][] = Array.from({ length: sdim * sdim }, () => Array.from({ length: TYPES }, () => []));
    // Every tree has its own dice: with one shared sequence, a pixel drawn differently by another browser would move every tree after it.
    const dice = reseedableRng();
    const roll = dice.next;
    for (let i = 0; i < cand.length; i += 4) {
      const x = cand[i],
        z = cand[i + 1],
        e = cand[i + 3];
      dice.seed(hash2(Math.floor(x * 8), Math.floor(z * 8), 14) * 4294967296);
      if (roll() > cand[i + 2] * k) continue;
      const up = THREE.MathUtils.smoothstep(e, 300, 415);
      const edge = THREE.MathUtils.smoothstep(edgeAt(x, z), 0.08, 0.45);
      const age = ageAt(x, z),
        cl = clumpAt(x, z);
      const birchP = 0.1 + 0.16 * edge + 0.08 * (1 - age) + 0.24 * THREE.MathUtils.smoothstep(vnoise(x, z, 45, 31), 0.62, 0.8) * (1 - up);
      const kind = roll();
      let type: TreeType;
      if (kind < up * 0.82) type = 1;
      else if (kind < up * 0.82 + birchP) type = 3;
      else if (kind < up * 0.82 + birchP + 0.14 * (1 - up) * (0.4 + age)) type = 2;
      else type = 0;
      let h: number;
      if (type === 1) h = 3 + roll() * 4.5 * (1 - up * 0.4);
      else if (type === 2) h = 9 + roll() * 8;
      else if (type === 3) h = 5 + roll() * 7 * (1 - up * 0.6);
      else h = (5 + roll() * roll() * 12) * (1 - up * 0.45);
      h *= (0.75 + 0.45 * age) * (0.85 + 0.3 * cl) * (1 - 0.3 * edge);
      if (type !== 2 && roll() < 0.07 + 0.2 * edge) h = 1.1 + roll() * 2.6;
      let w = h * (type === 1 ? 0.7 + roll() * 0.35 : h < 4 ? 1.0 + roll() * 0.4 : 0.8 + roll() * 0.4);
      const vh = hash2(Math.floor(x * 5.1), Math.floor(z * 5.1), 51);
      w *= 0.86 + 0.3 * hash2(Math.floor(x * 5.1), Math.floor(z * 5.1), 52);
      if (type === 0 && h > 6 && vh < 0.14) {
        w *= 0.6;
        h *= 1.12;
      }
      if (crowded(x, z, w, h)) continue;
      const cx = Math.min(sdim - 1, Math.floor((x + half) / SMALL));
      const cz = Math.min(sdim - 1, Math.floor((z + half) / SMALL));
      buckets[cz * sdim + cx][type].push(x, z, hf.heightAt(x, z) - 0.35, roll() * Math.PI * 2, w, h, 0.8 + roll() * 0.32);
    }

    {
      const vr = rng(4711);
      const VX = -1460,
        VZ = -1770,
        R = 330,
        S = 9;
      const maxN = quality.tier === "low" ? VILLAGE_TREES_LOW : VILLAGE_TREES;
      const near = f.buildings.filter((b) => Math.hypot(b.points[0][0] - VX, b.points[0][1] - VZ) < R + 40);
      const distB = (x: number, z: number) => {
        let d = Infinity;
        for (const b of near) {
          const p = b.points;
          for (let i = 0; i < p.length; i++) {
            const [ax, az] = p[i],
              [bx, bz] = p[(i + 1) % p.length];
            const dx = bx - ax,
              dz = bz - az,
              l2 = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
            d = Math.min(d, Math.hypot(ax + dx * t - x, az + dz * t - z));
          }
        }
        return d;
      };
      let n = 0;
      for (let gz = -R; gz <= R && n < VILLAGE_TREES; gz += S)
        for (let gx = -R; gx <= R && n < VILLAGE_TREES; gx += S) {
          if (gx * gx + gz * gz > R * R || vr() > 0.55) continue;
          const x = VX + gx + (vr() - 0.5) * S * 0.8,
            z = VZ + gz + (vr() - 0.5) * S * 0.8;
          if (blocked(x, z) || blocked(x + 1.5, z) || blocked(x - 1.5, z) || blocked(x, z + 1.5) || blocked(x, z - 1.5)) continue;
          if (f.venues.some((v) => Math.hypot(v.door[0] - x, v.door[1] - z) < 11)) continue;
          const db = distB(x, z);
          if (db < 4.5 || db > 13) continue;
          const roll = vr();
          const type: TreeType = roll < 0.55 ? 1 : roll < 0.88 ? 2 : 3;
          const h = type === 1 ? 9 + vr() * 6 : type === 2 ? 12 + vr() * 6 : 8 + vr() * 4;
          const w = h * (type === 1 ? 0.42 + vr() * 0.12 : type === 2 ? 0.5 + vr() * 0.15 : 0.55);
          const cx = Math.min(sdim - 1, Math.floor((x + half) / SMALL));
          const cz = Math.min(sdim - 1, Math.floor((z + half) / SMALL));
          const yaw = vr() * Math.PI * 2,
            l = 0.9 + vr() * 0.2;
          if (n < maxN) buckets[cz * sdim + cx][type].push(x, z, hf.heightAt(x, z) - 0.35, yaw, w, h, l);
          else this.unplanted.push(x, z, trunkRadius(type, w), h);
          n++;
        }
      this.villageTrees = Math.min(n, maxN);
    }

    this.tdim = sdim;
    this.thalf = half;
    this.trunks = buckets.map((types) => {
      const out: number[] = [];
      types.forEach((b, t) => {
        for (let o = 0; o < b.length; o += 7) out.push(b[o], b[o + 1], trunkRadius(t as TreeType, b[o + 4]), b[o + 5]);
      });
      for (let i = 2; i < out.length; i += 4) this.maxReach = Math.max(this.maxReach, baseReach(out[i]));
      return new Float32Array(out);
    });
    for (let i = 2; i < this.unplanted.length; i += 4) this.maxReach = Math.max(this.maxReach, baseReach(this.unplanted[i]));
    this.shotTrunks = buckets.map((types) => {
      const out: number[] = [];
      types.forEach((b, t) => {
        const k = t === 2 ? 0.024 : t === 3 ? 0.02 : 0.018;
        for (let o = 0; o < b.length; o += 7) out.push(b[o], b[o + 1], Math.max(0.05, k * b[o + 4]), b[o + 5]);
      });
      return new Float32Array(out);
    });
    forestRegistry.current = this;

    const artTree = artModel("tree");
    this.styled = !!artTree;
    const geos = ([0, 1, 2, 3] as TreeType[]).map((t) => {
      const near = artTree?.(t, 0);
      if (near) return [near, artTree?.(t, 1) ?? near, artTree?.(t, 2) ?? near];
      const hi = treeGeometry(t, 0);
      return [hi, treeGeometry(t, 1), t === 0 ? treeGeometry(0, 0, undefined, SPRUCE_LOW_FAR) : hi];
    });
    this.geos = geos;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uSnowCover = this.snowCover;
      sh.uniforms.uWind = this.wind;
      sh.uniforms.uFill = this.fill;
      sh.uniforms.uFillColor = this.fillColor;
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec3 uFillColor;")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += uFillColor;");
      sh.vertexShader = sh.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform float uWind; uniform float uSnowCover; uniform float uFill;\nfloat treeHash(vec2 p) { return fract(sin(dot(floor(p * 7.3), vec2(127.1, 311.7))) * 43758.5453); }",
        )
        .replace(
          "#include <color_vertex>",
          `#include <color_vertex>
#if defined( USE_COLOR ) && defined( USE_INSTANCING_COLOR )
{
  vec3 ic = instanceColor.xyz;
  float il = dot(ic, vec3(0.333));
  float snowy = smoothstep(0.3, 0.75, max(color.r, color.b));
  vec3 cc = color.rgb;
  float load = treeHash(instanceMatrix[3].xz + 3.7);
  float patchy = fract(sin(dot(position, vec3(91.7, 47.3, 63.1))) * 3758.54);
  float bare = snowy * step(color.r * 1.03, color.b) * smoothstep(0.55, 1.0, patchy) * (1.0 - smoothstep(0.05, 0.45, load)) * step(position.y, 0.9);
  bare = max(bare, snowy * step(color.r * 1.03, color.b) * (1.0 - uSnowCover));
  cc = mix(cc, vec3(0.06, 0.12, 0.08), bare * 0.75);
  float snowTone = 0.96 + 0.12 * smoothstep(0.18, 0.9, patchy);
  cc = mix(cc, cc * vec3(0.94, 1.0, 1.06) * snowTone, snowy * (1.0 - bare));
  float cool = max(color.g, color.b);
  float foliage = (1.0 - snowy) * step(color.r * 1.5, cool) * smoothstep(0.006, 0.02, cool);
  float rime = foliage * uSnowCover * clamp((0.5 + 0.3 * smoothstep(250.0, 470.0, instanceMatrix[3].y)) * (0.85 + 0.3 * load) * (0.8 + 0.5 * position.y), 0.0, 0.96);
  cc = mix(cc, vec3(0.76, 0.8, 0.95) * (0.86 + 0.14 * patchy), rime);
  cc *= mix(vec3(1.0), vec3(1.2, 1.75, 1.3), uFill * (1.0 - snowy) * (1.0 - rime) * step(color.b, 0.2) * step(color.r * 1.1, color.g));
  vColor.rgb = cc * mix(ic, vec3(il), max(snowy * (1.0 - bare), smoothstep(0.0, 0.3, rime)));
}
#endif`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  // per-tree silhouette: ragged, asymmetric crown and a slightly curved stem
  float th = treeHash(instanceMatrix[3].xz);
  float rxz = length(position.xz);
  float ang = atan(position.z, position.x);
  float k = 1.0 + 0.11 * sin(ang * 2.0 + th * 40.0 + position.y * 7.0) + 0.06 * sin(ang * 3.0 - th * 17.0 + position.y * 19.0);
  float snowAmt = smoothstep(0.3, 0.75, max(color.r, color.b)) * step(color.r * 1.03, color.b);
  float lump = sin(position.x * 78.0 + th * 30.0) * sin(position.z * 83.0 + th * 20.0) * sin(position.y * 61.0 + th * 9.0);
  k *= 1.0 + snowAmt * 0.3 * lump;
  transformed.y += snowAmt * 0.025 * lump;
  transformed.xz *= mix(1.0, k, smoothstep(0.025, 0.06, rxz));
  float tw = (fract(th * 3.7) - 0.5) * 0.9 * position.y;
  transformed.xz = mat2(cos(tw), sin(tw), -sin(tw), cos(tw)) * transformed.xz;
  transformed.y -= fract(th * 5.3) * 0.8 * rxz * rxz;
  transformed.x += (fract(th * 13.7) - 0.5) * 0.06 * position.y * position.y;
  transformed.z += (fract(th * 7.1) - 0.5) * 0.06 * position.y * position.y;
}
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
    const artClose = artModel("closeTree");
    const closeModels = ([0, 1, 2, 3] as TreeType[]).map((t) => artClose?.(t) ?? null);
    if (artClose) {
      const copy = () => {
        const m = new THREE.MeshLambertMaterial({ vertexColors: true });
        m.onBeforeCompile = mat.onBeforeCompile;
        m.customProgramCacheKey = mat.customProgramCacheKey;
        return m;
      };
      const [near, fine] = [copy(), copy()];
      this.close = new CloseTrees(closeModels, fine, this.group);
      this.close.dissolve(near, false);
      for (const m of [near, fine]) artMaterial("trees", m);
      this.nearMats = [near, fine];
    }
    artMaterial("trees", mat);
    this.material = mat;
    this.impostorMat = this.makeImpostorMaterial();
    const impGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);

    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      sc = new THREE.Vector3(),
      p = new THREE.Vector3();
    const upV = new THREE.Vector3(0, 1, 0);
    const leanQ = new THREE.Quaternion(),
      leanAx = new THREE.Vector3();
    const col = new THREE.Color();
    for (let bz = 0; bz < bdim; bz++)
      for (let bx = 0; bx < bdim; bx++) {
        const bc: BigChunk = { imp: null, mid: [], small: [], x0: -half + bx * BIG, z0: -half + bz * BIG };
        const impMats: number[] = [];
        const bigCount: number[] = new Array(TYPES).fill(0);
        for (let sz = bz * GROUP; sz < Math.min(sdim, bz * GROUP + GROUP); sz++)
          for (let sx = bx * GROUP; sx < Math.min(sdim, bx * GROUP + GROUP); sx++) buckets[sz * sdim + sx].forEach((b, t) => (bigCount[t] += b.length / 7));
        const bigMatrices = bigCount.map((n) => new Float32Array(n * 16));
        const bigColors = bigCount.map((n) => new Float32Array(n * 3));
        const bigFilled: number[] = new Array(TYPES).fill(0);
        const bigParts: THREE.Mesh[][] = bigCount.map(() => []);
        for (let sz = bz * GROUP; sz < Math.min(sdim, bz * GROUP + GROUP); sz++)
          for (let sx = bx * GROUP; sx < Math.min(sdim, bx * GROUP + GROUP); sx++) {
            const types = buckets[sz * sdim + sx];
            const sc0: SmallChunk = { mid: [], cells: [], box: new THREE.Box3(), x0: -half + sx * SMALL, z0: -half + sz * SMALL };
            sc0.box.min.set(sc0.x0, Infinity, sc0.z0);
            sc0.box.max.set(sc0.x0 + SMALL, -Infinity, sc0.z0 + SMALL);
            for (let c = 0; c < CELLS * CELLS; c++)
              sc0.cells.push({ hi: [], lo: [], mid: [], x0: sc0.x0 + (c % CELLS) * CELL, z0: sc0.z0 + Math.floor(c / CELLS) * CELL, dist: 0 });
            types.forEach((unsorted, t) => {
              const n = unsorted.length / 7;
              if (!n) return;
              const cellOf = (o: number) =>
                Math.min(CELLS - 1, Math.max(0, Math.floor((unsorted[o] - sc0.x0) / CELL))) +
                CELLS * Math.min(CELLS - 1, Math.max(0, Math.floor((unsorted[o + 1] - sc0.z0) / CELL)));
              const starts = new Array<number>(CELLS * CELLS + 1).fill(0);
              for (let i = 0; i < n; i++) starts[cellOf(i * 7) + 1]++;
              for (let c = 0; c < CELLS * CELLS; c++) starts[c + 1] += starts[c];
              const fill = starts.slice(0, CELLS * CELLS);
              const b = new Array<number>(unsorted.length);
              for (let i = 0; i < n; i++) {
                const d = fill[cellOf(i * 7)]++ * 7;
                for (let k = 0; k < 7; k++) b[d + k] = unsorted[i * 7 + k];
              }
              const mid = new THREE.InstancedMesh(geos[t][1], mat, n);
              const at = bigFilled[t];
              bigFilled[t] += n;
              mid.instanceMatrix = new THREE.InstancedBufferAttribute(bigMatrices[t].subarray(at * 16, (at + n) * 16), 16);
              mid.instanceColor = new THREE.InstancedBufferAttribute(bigColors[t].subarray(at * 3, (at + n) * 3), 3);
              for (let i = 0; i < n; i++) {
                const o = i * 7;
                p.set(b[o], b[o + 2], b[o + 1]);
                sc0.box.min.y = Math.min(sc0.box.min.y, b[o + 2]);
                sc0.box.max.y = Math.max(sc0.box.max.y, b[o + 2] + b[o + 5]);
                q.setFromAxisAngle(upV, b[o + 3]);
                const hx = Math.floor(b[o] * 7.3),
                  hz = Math.floor(b[o + 1] * 7.3);
                const la = hash2(hx, hz, 21) * Math.PI * 2;
                const lean = hash2(hx, hz, 22) * (t === 3 ? 0.09 : t === 1 ? 0.025 : 0.045) * (b[o + 5] < 4 ? 1.6 : 1);
                leanQ.setFromAxisAngle(leanAx.set(Math.cos(la), 0, Math.sin(la)), lean);
                q.premultiply(leanQ);
                sc.set(b[o + 4], b[o + 5], b[o + 4]);
                m.compose(p, q, sc);
                mid.setMatrixAt(i, m);
                const l = b[o + 6];
                const ha = hash2(hx, hz, 23),
                  hb = hash2(hx, hz, 24);
                mid.setColorAt(i, col.setRGB(l * (0.88 + 0.42 * ha), l * (0.97 + 0.1 * hb), l * (0.9 + 0.28 * (1 - ha) * hb)));
                impMats.push(b[o], b[o + 2], b[o + 1], b[o + 4], b[o + 5], l, t);
              }
              mid.computeBoundingSphere();
              mid.visible = false;
              mid.name = "trees-mid";
              mid.userData.start = at;
              mid.userData.type = t;
              this.group.add(mid);
              sc0.mid.push(mid);
              bigParts[t].push(mid);
              this.lodMeshes.push({ m: mid, t: t as TreeType, lod: 1 });
              const matrices = mid.instanceMatrix.array as Float32Array;
              const colors = (mid.instanceColor as THREE.InstancedBufferAttribute).array as Float32Array;
              for (let c = 0; c < CELLS * CELLS; c++) {
                const from = starts[c],
                  cnt = starts[c + 1] - from;
                if (!cnt) continue;
                const cellMatrices = new THREE.InstancedBufferAttribute(matrices.subarray(from * 16, (from + cnt) * 16), 16);
                const cellColors = new THREE.InstancedBufferAttribute(colors.subarray(from * 3, (from + cnt) * 3), 3);
                const view = (lod: 0 | 1 | 2, name: string) => {
                  const mesh = new THREE.InstancedMesh(geos[t][lod], lod === 0 && closeModels[t] ? this.nearMats[0] : mat, cnt);
                  mesh.instanceMatrix = cellMatrices;
                  mesh.instanceColor = cellColors;
                  mesh.computeBoundingSphere();
                  mesh.visible = false;
                  mesh.name = name;
                  mesh.userData.whole = mid;
                  mesh.userData.start = from;
                  mesh.userData.type = t;
                  this.group.add(mesh);
                  this.lodMeshes.push({ m: mesh, t: t as TreeType, lod });
                  return mesh;
                };
                sc0.cells[c].hi.push(view(0, "trees-hi"));
                sc0.cells[c].lo.push(view(2, "trees-lo"));
                sc0.cells[c].mid.push(view(1, "trees-mid"));
              }
              this.count += n;
              this.counts[t] += n;
            });
            bc.small.push(sc0);
          }
        bigCount.forEach((n, t) => {
          if (!n || TOUCH) return;
          const mesh = new THREE.InstancedMesh(geos[t][1], mat, n);
          mesh.instanceMatrix = new THREE.InstancedBufferAttribute(bigMatrices[t], 16);
          mesh.instanceColor = new THREE.InstancedBufferAttribute(bigColors[t], 3);
          mesh.computeBoundingSphere();
          mesh.visible = false;
          mesh.name = "trees-far";
          mesh.userData.noShadow = !BUDGET.on;
          for (const part of bigParts[t]) part.userData.whole = mesh;
          this.group.add(mesh);
          bc.mid.push(mesh);
          this.lodMeshes.push({ m: mesh, t: t as TreeType, lod: 1 });
        });
        const n = impMats.length / 7;
        if (n) {
          const imp = new THREE.InstancedMesh(impGeo, this.impostorMat, n);
          for (let i = 0; i < n; i++) {
            const o = i * 7;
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
    if (!BUDGET.on) this.picked = this.makePicked();
    for (const o of this.group.children) o.matrixAutoUpdate = false;
    this.applyHd();
    quality.onChange(() => this.applyHd());
    this.group.userData.hdTrees = (on?: boolean) => this.applyHd(on);
  }

  private makePicked(): { picture: SeenInstances[][]; shade: SeenInstances[][] } {
    const cells = this.big.flatMap((b) => b.small.flatMap((s) => s.cells));
    const side = Math.ceil((this.thalf * 2) / CELL) + 1;
    const most = ([0, 1, 2, 3] as TreeType[]).map((t) => {
      const grid = new Uint32Array(side * side);
      for (const c of cells)
        for (const m of c.hi)
          if (m.userData.type === t) grid[Math.round((c.z0 + this.thalf) / CELL) * side + Math.round((c.x0 + this.thalf) / CELL)] += m.instanceMatrix.count;
      const around = Math.ceil(LODS.high.hi / CELL);
      let top = 0;
      for (let z = 0; z < side; z++)
        for (let x = 0; x < side; x++) {
          let n = 0;
          for (let i = Math.max(0, z - around); i <= Math.min(side - 1, z + around); i++)
            for (let k = Math.max(0, x - around); k <= Math.min(side - 1, x + around); k++) n += grid[i * side + k];
          top = Math.max(top, n);
        }
      return top;
    });
    const set = (lod: 0 | 1 | 2, shade: boolean) =>
      most.map((n, t) => {
        const near = lod === 0 && !shade && this.close?.has(t) ? this.nearMats[0] : this.material;
        const cap = lod === 1 ? FAR_SHADES : n;
        const seen = new SeenInstances(this.geos[t][lod], near, cap, shade ? "trees-shade" : "trees-seen", { colored: true, shade });
        seen.mesh.userData.noShadow = !shade;
        this.group.add(seen.mesh);
        this.lodMeshes.push({ m: seen.mesh, t: t as TreeType, lod });
        return seen;
      });
    return { picture: [set(0, false), set(2, false)], shade: [set(0, true), set(2, true), set(1, true)] };
  }

  /** Picks the near trees for the picture about to be drawn. */
  pick(views: DrawnViews): void {
    if (!views.pictureMatrix.equals(this.seenFrom)) {
      this.seenFrom.copy(views.pictureMatrix);
      this.close?.draw(views.picture);
      if (this.picked) {
        this.pickInto(this.picked.picture, views.picture);
        for (const set of this.picked.picture) for (const seen of set) seen.middle.copy(views.eye);
      }
    }
    if (!this.picked || !views.shade || views.shadeMatrix.equals(this.shadeFrom)) return;
    this.shadeFrom.copy(views.shadeMatrix);
    this.pickInto(this.picked.shade, views.shade);
  }

  private pickInto(sets: SeenInstances[][], view: THREE.Frustum): void {
    for (const set of sets) for (const seen of set) seen.clear();
    for (let level = 0; level < this.nearCells.length; level++) for (const c of this.nearCells[level]) for (const m of c.hi) pickTrees(m, sets[level], view);
    if (sets.length > this.nearCells.length) for (const s of this.mergedChunks) for (const m of s.mid) pickTrees(m, sets[this.nearCells.length], view);
    for (const set of sets) for (const seen of set) seen.send();
  }

  /** A spruce one unit tall in the look of the forest around it, for small trees that others place. Its mesh needs an instance colour. */
  youngSpruce(far: boolean): { geometry: THREE.BufferGeometry; material: THREE.Material } {
    return { geometry: this.geos[0][far ? 1 : 2], material: this.material };
  }

  private applyHd(force?: boolean): void {
    const on = !this.styled && (force ?? hiDetail());
    this.hdActive = on;
    if (on && !this.requestedModels && typeof window !== "undefined") {
      this.requestedModels = true;
      void loadAlpine().then(() => {
        if (this.hdActive) this.applyHd(true);
      });
    }
    if (on && !this.hdGeos) this.hdGeos = ([0, 1, 2, 3] as TreeType[]).map((t) => [treeGeometryHd(t, 0), treeGeometryHd(t, 1), this.geos[t][2]]);
    const lite = !on && lodRange() === LODS.lite;
    if (lite && !this.liteGeos) this.liteGeos = this.geos.map((pair, t) => (t === 0 || this.styled ? [pair[2], pair[1], pair[2]] : pair));
    const set = on && this.hdGeos ? this.hdGeos : lite && this.liteGeos ? this.liteGeos : this.geos;
    const species = ["Spruce", "Tykky", "Pine", "Birch"] as const;
    for (const e of this.lodMeshes) {
      let geometry = set[e.t][e.lod];
      if (on && e.lod === 0 && e.t !== 0) geometry = alpineModel(species[e.t]) ?? geometry;
      e.m.geometry = geometry;
    }
    this.forgetPicks();
  }

  private makeImpostorMaterial(): THREE.MeshLambertMaterial {
    const mat = new THREE.MeshLambertMaterial({ map: artModel("treeCards")?.() ?? impostorTexture(), alphaTest: 0.45, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace(
          "#include <defaultnormal_vertex>",
          `vec3 impP = vec3(instanceMatrix[3]);
vec3 toCam = cameraPosition - impP; toCam.y = 0.0; toCam = normalize(toCam + vec3(1e-4, 0.0, 0.0));
vec3 transformedNormal = normalize((viewMatrix * vec4(normalize(toCam * 0.45 + vec3(0.0, 0.9, 0.0)), 0.0)).xyz);`,
        )
        .replace("#include <uv_vertex>", `vMapUv = vec2((floor(instanceColor.g * 3.0 + 0.5) + uv.x) / 4.0, uv.y);`)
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
    artMaterial("treeCards", mat);
    return mat;
  }

  tick(): void {
    this.snowCover.value = season().snowCover;
    this.wind.value = performance.now() / 1000;
  }

  private findClose(close: CloseTrees, x: number, z: number): void {
    close.clear(x, z);
    for (const b of this.big) {
      if (boxDist(x, z, b.x0, b.z0, BIG) > close.reach) continue;
      for (const s of b.small)
        for (const c of s.cells) {
          if (boxDist(x, z, c.x0, c.z0, CELL) > close.reach) continue;
          for (const m of c.hi) close.add(m, m.userData.type);
        }
    }
    close.place();
  }

  update(camera: THREE.Camera, maxDist: number): void {
    const px = camera.position.x,
      pz = camera.position.z;
    const range = lodRange();
    const { hi: lodHi, expand: lodExpand } = range;
    if (this.close?.stale(px, pz, range !== LODS.lite)) this.findClose(this.close, px, pz);
    const hiNear = this.hdActive || this.styled ? Math.min(lodHi, HD_NEAR) : lodHi;
    if (!this.gate.stale(camera, maxDist, lodHi + hiNear * 1e-3 + lodExpand * 1e4)) return;
    viewFrustum.setFromProjectionMatrix(viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const cells = !this.picked;
    for (const list of this.nearCells) list.length = 0;
    this.mergedChunks.length = 0;
    for (const b of this.big) {
      const d = boxDist(px, pz, b.x0, b.z0, BIG);
      const expand = d < lodExpand;
      if (b.imp) this.group.show(b.imp, !expand && d < maxDist);
      if (!expand && b.far) continue;
      b.far = !expand;
      let merged = false;
      if (expand && d >= lodHi && b.mid.length) {
        let seen = 0;
        for (const s of b.small) if (!s.box.isEmpty() && viewFrustum.intersectsBox(s.box)) seen++;
        merged = seen >= MERGE_MIN_SEEN;
      }
      for (const m of b.mid) this.group.show(m, merged);
      for (const s of b.small) {
        if (merged) this.mergedChunks.push(s);
        const sd = boxDist(px, pz, s.x0, s.z0, SMALL);
        const near = expand && sd < lodHi;
        for (const m of s.mid) this.group.show(m, expand && !near && !merged);
        if (!near && s.far) continue;
        s.far = !near;
        for (const c of s.cells) {
          const cd = boxDist(px, pz, c.x0, c.z0, CELL);
          const hi = near && cd < hiNear;
          const lo = near && !hi && cd < lodHi;
          c.dist = cd;
          if (hi) this.nearCells[0].push(c);
          else if (lo) this.nearCells[1].push(c);
          for (const m of c.hi) this.group.show(m, hi && cells);
          for (const m of c.lo) this.group.show(m, lo && cells);
          for (const m of c.mid) this.group.show(m, near && !hi && !lo);
        }
      }
    }
    for (const list of this.nearCells) list.sort(nearestFirst);
    this.forgetPicks();
  }

  private forgetPicks(): void {
    this.seenFrom.elements[15] = this.shadeFrom.elements[15] = Number.NaN;
  }
}

function pickTrees(from: THREE.InstancedMesh, set: SeenInstances[], view: THREE.Frustum): void {
  if (!view.intersectsSphere(from.boundingSphere as THREE.Sphere)) return;
  const seen = set[from.userData.type];
  const shape = shapeSphere(seen.mesh.geometry);
  const matrices = from.instanceMatrix.array;
  const colors = (from.instanceColor as THREE.InstancedBufferAttribute).array;
  for (let i = 0; i < from.instanceMatrix.count; i++) if (seesInstance(view, matrices, i * 16, shape)) seen.add(matrices, colors, i);
}

const nearestFirst = (a: TreeCell, b: TreeCell): number => a.dist - b.dist;

export function setForestNight(f: Forest, n: number): void {
  f.material.color.setScalar(1 + 1.2 * n);
  for (const m of f.nearMats) m.color.setScalar(1 + 1.2 * n);
  f.impostorMat.color.setScalar(1 + 1.2 * n);
  f.fill.value = 1 - n;
  f.fillColor.value.setRGB(0.012 + 0.004 * n, 0.03 + 0.004 * n, 0.018 + 0.05 * n);
}
