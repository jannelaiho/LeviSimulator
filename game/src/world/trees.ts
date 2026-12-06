// Snow-laden Lapland forest: narrow spruces, crown-snow-loaded "tykky" spruces on the upper fell, pines and
// birches. Instanced per 225 m chunk with two mesh LODs (hi / mid) near the camera and camera-facing impostors
// for 675 m super-chunks further away (one draw call each).
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import { rng } from "./util";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { hiDetail, quality } from "../render/quality"; // (hdport)

const SMALL = 225;
const GROUP = 3; // 3 x 3 small chunks per super-chunk
const BIG = SMALL * GROUP;
const LOD_HI = 210;
const LOD_EXPAND = 760; // super-chunks closer than this are drawn as small chunks with meshes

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
      const a0 = (s / segs) * Math.PI * 2,
        a1 = ((s + 1) / segs) * Math.PI * 2;
      const p = (a: number, r: number, y: number) => [ox + Math.cos(a) * r, y, oz + Math.sin(a) * r];
      this.tri(p(a0, r0, y0), p(a0, r1, y1), p(a1, r0, y0), c0, c1, c0);
      this.tri(p(a1, r0, y0), p(a0, r1, y1), p(a1, r1, y1), c0, c1, c1);
    }
  }
  /** Drooping cone tier: base ring -> mid ring -> tip, colours from base to tip. */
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
    // (organic) ragged branch tips: radius varies with angle (consistent per angle so rings stay closed)
    const rf = (a: number) => radius * (1 + jitter * (0.6 * Math.sin(3 * a + rot * 3.1) + 0.4 * Math.sin(5 * a + rot * 7.3)));
    // drooping tips: lower where the branch reaches further out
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
  /** (organic) Thin tapered branch from a to b (triangular cross-section). */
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
function treeGeometry(type: TreeType, lod: 0 | 1, extra?: (g: G) => void): THREE.BufferGeometry {
  const g = new G();
  const simple = lod === 1;
  if (type === 0) {
    // narrow Lapland spruce, snow on every tier
    // (organic) uneven tiers: ragged drooping tips, irregular spacing and widths, bare-ish lowest whorl
    if (!simple) g.tube(0.018, 0.012, 0, 0.14, 4, BARK);
    const tiers = simple ? 4 : 8;
    const rr = rng(17);
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers;
      const c = mix(GREEN, GREEN2, rr());
      const w = 0.19 * (1 - Math.pow(f, 1.15) * 0.84) * (0.85 + rr() * 0.3);
      const snow = t === 0 ? 0.5 : 0.7 + rr() * 0.15;
      g.tier(
        w,
        0.06 + f * 0.82 + (rr() - 0.5) * 0.02,
        (0.3 - f * 0.1) * (simple ? 1.15 : 1),
        simple ? 6 : 9,
        c,
        mix(c, SNOW, snow),
        t === 0 ? mix(c, SNOW, 0.85) : SNOW,
        simple,
        0.62,
        t * 1.7 + rr(),
        simple ? 0.06 : 0.1,
      );
    }
  } else if (type === 1) {
    // tykky: crown snow load turns the spruce into an irregular, lumpy white pillar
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
    // Scots pine: tall bare trunk, flat crown blobs
    // (organic) Scots pine: grey-brown lower trunk turning orange higher up, irregular clumped crown on
    // short branches instead of stacked discs
    const DARK_BARK = mix(BARK, PINE_BARK, 0.35);
    g.tube(0.024, 0.019, 0, 0.35, simple ? 3 : 5, DARK_BARK, mix(DARK_BARK, PINE_BARK, 0.6));
    g.tube(0.019, 0.01, 0.35, 0.9, simple ? 3 : 5, mix(DARK_BARK, PINE_BARK, 0.6), PINE_BARK);
    const rr = rng(29);
    // high-latitude pines have narrow, columnar crowns over the upper half of the stem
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
    // (organic) birch: white trunk with dark marks, a crown of thin upward-sweeping branches (see-through)
    const segs = simple ? 3 : 5;
    const bend = (y: number) => 0.015 * Math.sin(y * 4.1); // slightly crooked stem
    for (let k = 0; k < (simple ? 1 : 6); k++) {
      const y0 = simple ? 0 : k * 0.15,
        y1 = simple ? 0.85 : (k + 1) * 0.15;
      g.tube(0.02 - y0 * 0.014, 0.02 - y1 * 0.014, y0, y1, segs, k % 2 ? BIRCH : mix(BIRCH, BARK, k === 0 ? 0.55 : 0.25), BIRCH, simple ? 0 : bend(y0));
    }
    const tw = TWIGS,
      twTip = mix(TWIGS, new THREE.Color("#8a6f6a"), 0.5);
    if (simple) {
      // far: a light, narrow haze of twigs
      g.tier(0.12, 0.38, 0.6, 5, tw, mix(tw, SNOW, 0.25), tw, true, 1.1, 0, 0.15);
    } else {
      const rr = rng(41);
      const prim = 9;
      for (let i = 0; i < prim; i++) {
        const y = 0.3 + (i / prim) * 0.55 + rr() * 0.04;
        const a = i * 2.39996 + rr() * 0.5;
        const L = (0.13 + rr() * 0.07) * (1 - (i / prim) * 0.55);
        const up = 0.55 + rr() * 0.35 + (i / prim) * 0.4; // steeper near the top
        const base = [bend(y), y, 0];
        const tip = [base[0] + Math.cos(a) * L, y + L * up, Math.sin(a) * L];
        g.rod(base, tip, 0.006, 0.003, tw, twTip);
        // secondary twigs, drooping outward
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
  extra?.(g); // (hdport)
  return g.geometry();
}

// ---- (hdport) High tier only: snow-loaded spruce / pine with chunky clumps, built lazily on first use
const UNDER = new THREE.Color("#0a1a10"); // shaded underside of the branch tiers
const SNOW_SHADE = new THREE.Color("#b9c6d8"); // snow edge in its own shadow
const CLUMP = new THREE.Color("#f4f4f6"); // clumps: r ~ b, so the shader's "wind-shaken" bare patches skip them

/**
 * (hdport) One snow-loaded branch tier (4 * segs triangles): a dark underside cone, a ragged green fringe of
 * drooping branch tips and a white snow shelf (scalloped lip) up to the tip.
 */
function hdTier(g: G, R: number, y0: number, h: number, segs: number, c: THREE.Color, rot: number, rr: () => number, snow = 1, ox = 0, oz = 0): void {
  const A: number[][] = [],
    B: number[][] = [];
  for (let s = 0; s < segs; s++) {
    const a = rot + (s / segs) * Math.PI * 2;
    // long and short branch tips alternate (ragged silhouette); the long ones droop further
    const jag = (s % 2 ? 0.8 : 1.0) * (0.88 + rr() * 0.24);
    A.push([ox + Math.cos(a) * R * jag, y0 - h * 0.3 * (jag - 0.6), oz + Math.sin(a) * R * jag]);
    // snow lip just inside the tips: a thin dark fringe below, the white shelf above (what shows between tiers)
    const ab = a + (rr() - 0.5) * 0.25;
    const rb = R * jag * (0.78 + rr() * 0.06);
    B.push([ox + Math.cos(ab) * rb, y0 + h * (0.03 + rr() * 0.05), oz + Math.sin(ab) * rb]);
  }
  // apex / underside centre nudged off the axis: the instance shader's atan(z, x) is undefined at x = z = 0
  const U = [ox + 0.002, y0 + h * 0.45, oz],
    top = [ox + 0.002, y0 + h, oz + 0.001];
  const tip = mix(c, UNDER, 0.3),
    fringe = mix(c, GREEN2, 0.6);
  const edge = mix(fringe, SNOW_SHADE, 0.2 * snow),
    cap = mix(c, SNOW, snow);
  // scalloped snow edge: the lip over the short (odd) branch tips stays partly green
  const lips = B.map((_, s) => mix(c, mix(SNOW_SHADE, SNOW, 0.5), snow * (s % 2 ? 0.35 + rr() * 0.25 : 1)));
  for (let s = 0; s < segs; s++) {
    const n = (s + 1) % segs,
      lip = lips[s],
      lipN = lips[n];
    g.tri(A[n], U, A[s], UNDER, UNDER, UNDER); // underside, facing down
    g.tri(A[s], B[s], A[n], tip, edge, tip); // green fringe
    g.tri(A[n], B[s], B[n], tip, edge, edge);
    g.tri(B[s], top, B[n], lip, cap, lipN); // snow shelf
  }
}

/** (hdport) A chunky snow clump (5 triangles) sitting on a tier: low pyramid, shaded rim, bright top. */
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

/** (hdport) High-tier geometries per tree type and LOD (same unit size and base as treeGeometry). */
function treeGeometryHd(type: TreeType, lod: 0 | 1): THREE.BufferGeometry {
  const g = new G();
  if (type === 0 && lod === 0) {
    // narrow Lapland spruce: 7 drooping tiers + a spire, snow shelves and clumps on the upper sides
    g.tube(0.018, 0.012, 0, 0.14, 4, BARK);
    const rr = rng(171);
    const tiers = 7;
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers;
      const c = mix(GREEN, GREEN2, rr() * 0.7);
      const R = 0.2 * (1 - Math.pow(f, 1.1) * 0.8) * (0.88 + rr() * 0.24);
      const y0 = 0.07 + f * 0.8 + (rr() - 0.5) * 0.025;
      const h = 0.3 - f * 0.12;
      const rot = t * 1.9 + rr();
      hdTier(g, R, y0, h, 8, c, rot, rr, t === 0 ? 0.6 : 0.92 + rr() * 0.08);
      // clumps on the visible part of the shelf (lower / middle tiers, where they read)
      const nc = t < 5 ? 2 : t < 6 ? 1 : 0;
      for (let k = 0; k < nc; k++) {
        const a = rot + (((k * 2 + t) % 4) / 4) * Math.PI * 2 + (rr() - 0.5) * 0.2; // over a long (snowy) branch tip
        const rc = R * (0.6 + rr() * 0.08);
        const yc = y0 + h * 0.06 + (1 - rc / (R * 0.78)) * h * 0.94;
        hdClump(g, Math.cos(a) * rc, yc, Math.sin(a) * rc, R * (0.34 + rr() * 0.08), h * (0.15 + rr() * 0.05), a);
      }
    }
    // spire: thin snowy tip
    g.tier(0.035, 0.9, 0.1, 5, GREEN2, mix(GREEN2, SNOW, 0.7), SNOW, true);
  } else if (type === 0) {
    // mid LOD (far): 5 ragged tiers, dark tips, white tops
    const rr = rng(172);
    for (let t = 0; t < 5; t++) {
      const f = t / 5;
      const c = mix(GREEN, UNDER, 0.4);
      const R = 0.2 * (1 - Math.pow(f, 1.1) * 0.82);
      const y0 = 0.06 + f * 0.8,
        h = 0.32 - f * 0.08,
        rot = t * 1.9 + rr();
      const A: number[][] = [];
      for (let s = 0; s < 6; s++) {
        const a = rot + (s / 6) * Math.PI * 2,
          j = s % 2 ? 0.72 : 1.0;
        A.push([Math.cos(a) * R * j, y0 - h * 0.18 * (j - 0.6), Math.sin(a) * R * j]);
      }
      const top = [0, y0 + h, 0],
        tc = t === 0 ? mix(c, SNOW, 0.7) : SNOW;
      for (let s = 0; s < 6; s++) g.tri(A[s], top, A[(s + 1) % 6], c, tc, c);
    }
  } else if (type === 2 && lod === 0) {
    // Scots pine: same stem as the base pine, crown clumps as small snow-loaded tiers with dark undersides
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
    // pine mid, tykky and birch: the base geometry; the near tykky gets a few chunky snow lumps on its pillar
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

/** Impostor atlas: one 128 x 256 column per tree type. */
function impostorTexture(): THREE.CanvasTexture {
  const W = 128,
    H = 256;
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
    x.fillRect(cx - 4, H - 200, 8, 200);
    // (organic) narrow, clumpy column crown over the upper half (matches the mesh)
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

// (organic) deterministic value noise for clumps, glades and stand age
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

/** Rasterise everything trees must avoid (pistes, roads, buildings, lifts, props) into a mask. */
function avoidMask(f: WorldFeatures, half: number, res: number, circles: number[], blurred?: { data: Uint8ClampedArray | null }): Uint8ClampedArray {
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
  if (blurred) {
    // (organic) soft "distance to clearing" field (~15 m falloff) for forest-edge transitions
    const b = document.createElement("canvas");
    b.width = b.height = res;
    const bctx = b.getContext("2d", { willReadFrequently: true })!;
    bctx.filter = "blur(5px)";
    bctx.drawImage(c, 0, 0);
    blurred.data = bctx.getImageData(0, 0, res, res).data;
  }
  return ctx.getImageData(0, 0, res, res).data;
}

interface SmallChunk {
  hi: THREE.InstancedMesh[];
  mid: THREE.InstancedMesh[];
  x0: number;
  z0: number;
}
interface BigChunk {
  imp: THREE.InstancedMesh | null;
  small: SmallChunk[];
  x0: number;
  z0: number;
}

/** Village trees between the buildings: how many, and how many the Low tier draws (the first ones of the same walk). */
const VILLAGE_TREES = 150;
const VILLAGE_TREES_LOW = 70;

/** Collision circle of a tree (m): birches and pines are slim, spruces have skirts of branches. w = instance width. */
const trunkRadius = (type: TreeType, w: number): number => (type === 2 || type === 3 ? 0.16 : 0.22) + w * 0.035;
/**
 * How far the lowest branches reach from the stem (m), from the collision circle: the widest tree geometry is about
 * 0.3 x its instance width at the base, and the width is (trunkR − 0.16) / 0.035 or less. Errs on the wide side.
 */
const baseReach = (trunkR: number): number => Math.max(trunkR, (trunkR - 0.16) * 8.6);
/** Does the circle (x, z, r) reach under any tree of a flat [x, z, trunkR, height] list? */
function baseHit(a: ArrayLike<number>, x: number, z: number, r: number): boolean {
  for (let i = 0; i + 3 < a.length; i += 4) {
    const dx = a[i] - x,
      dz = a[i + 1] - z,
      m = r + baseReach(a[i + 2]);
    if (dx * dx + dz * dz < m * m) return true;
  }
  return false;
}

const boxDist = (px: number, pz: number, x0: number, z0: number, size: number) => {
  const dx = Math.max(x0 - px, 0, px - (x0 + size));
  const dz = Math.max(z0 - pz, 0, pz - (z0 + size));
  return Math.hypot(dx, dz);
};

/** The live Forest (set by its constructor) so gameplay code can bump into trunks. */
export const forestRegistry: { current: Forest | null } = { current: null };

export class Forest {
  /** (looks) trees added inside the village core */
  villageTrees = 0;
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
  /** (hdport) base geometries [type][lod], their High-tier twins (built on first use) and every hi / mid mesh */
  private geos: THREE.BufferGeometry[][] = [];
  private hdGeos: THREE.BufferGeometry[][] | null = null;
  private lodMeshes: { m: THREE.InstancedMesh; t: TreeType; lod: 0 | 1 }[] = [];
  /** Normalised forest density 0..1 at a point. */
  densityAt: (x: number, z: number) => number = () => 0;
  /** Is the point kept clear (piste, road, building, lift, prop)? */
  isBlocked: (x: number, z: number) => boolean = () => false;

  /** Village trees the Low tier leaves out: flat [x, z, trunkR, height], for placement only (treeBaseNear) */
  private readonly unplanted: number[] = [];
  /** the widest base of any tree (m): bounds the cells treeBaseNear looks in */
  private maxReach = 0;

  /** (shoot) per small chunk: flat [x, z, visible trunk radius at the base, height] (bullets: no branches, no canopy) */
  private shotTrunks: Float32Array[] = [];

  /** (shoot) Visible trunks overlapping the circle (x, z, r): fn(tx, tz, trunk radius at the base, tree height). For bullets
   * (src/player/guns.ts): the bare stem as drawn (spruce 0.018 w, pine 0.024 w, birch 0.02 w), not the fat walking circle. */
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

  /**
   * Does the circle (x, z, r) reach under a tree, counting the spread of its lowest branches (a snow-loaded spruce is
   * metres wide at the snow)? For keeping ground clear, not for collisions. `all` also counts the village trees the
   * Low tier does not draw, so whatever is placed with it stands in the same place on every tier.
   */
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

  /** Trunks overlapping the circle (x, z, r): calls fn(tx, tz, trunkR, height) for each. */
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

  constructor(hf: Heightfield, f: WorldFeatures, forestImg: HTMLImageElement, avoidCircles: number[] = [], target = 240000) {
    this.group.name = "forest";
    const half = hf.half;
    // forest density from forest.png (grayscale)
    const fw = forestImg.width,
      fh = forestImg.height;
    const fc = document.createElement("canvas");
    fc.width = fw;
    fc.height = fh;
    const fctx = fc.getContext("2d", { willReadFrequently: true })!;
    fctx.drawImage(forestImg, 0, 0);
    const fpx = fctx.getImageData(0, 0, fw, fh).data;
    // the mask is often dim: normalise so the 97th percentile counts as full forest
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
    this.maskGain = 255 / p97;
    this.densityAt = density;
    const MRES = 2048;
    const soft: { data: Uint8ClampedArray | null } = { data: null };
    const mask = avoidMask(f, half, MRES, avoidCircles, soft);
    const mIdx = (x: number, z: number) => {
      const u = Math.min(MRES - 1, Math.max(0, Math.floor(((x + half) / (2 * half)) * MRES)));
      const v = Math.min(MRES - 1, Math.max(0, Math.floor(((z + half) / (2 * half)) * MRES)));
      return (v * MRES + u) * 4;
    };
    const blocked = (x: number, z: number) => mask[mIdx(x, z)] > 100;
    // (organic) 0 deep in the forest .. ~0.5 right at a piste / road / clearing edge
    const edgeAt = (x: number, z: number) => (soft.data ? soft.data[mIdx(x, z)] / 255 : 0);
    // (organic) stand structure: clumps and small glades (~70 m), older / younger stands (~260 m)
    const clumpAt = (x: number, z: number) => vnoise(x, z, 70, 11) * 0.65 + vnoise(x, z, 23, 12) * 0.35;
    const ageAt = (x: number, z: number) => vnoise(x, z, 260, 13);
    this.isBlocked = blocked;

    // candidate positions on a jittered grid, then keep a fraction to hit `target`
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
        const e = hf.heightAt(jx, jz);
        d *= 1 - THREE.MathUtils.smoothstep(e, 488, 526) * 0.92; // thinning at the open fell top
        if (d < 0.06 || blocked(jx, jz)) continue;
        // (organic) clumps and glades; edges of clearings a little thinner (but not a hard wall)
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
    // per small chunk, per type: [x, z, y, yaw, w, h, l]
    const buckets: number[][][] = Array.from({ length: sdim * sdim }, () => Array.from({ length: TYPES }, () => []));
    for (let i = 0; i < cand.length; i += 4) {
      if (r() > cand[i + 2] * k) continue;
      const x = cand[i],
        z = cand[i + 1],
        e = cand[i + 3];
      const up = THREE.MathUtils.smoothstep(e, 300, 415);
      // (organic) edge = 0 inside the stand .. 1 at a clearing; birches colonise edges, young trees fill them
      const edge = THREE.MathUtils.smoothstep(edgeAt(x, z), 0.08, 0.45);
      const age = ageAt(x, z),
        cl = clumpAt(x, z);
      const birchP = 0.1 + 0.16 * edge + 0.08 * (1 - age);
      const roll = r();
      let type: TreeType;
      if (roll < up * 0.82) type = 1;
      else if (roll < up * 0.82 + birchP) type = 3;
      else if (roll < up * 0.82 + birchP + 0.14 * (1 - up) * (0.4 + age)) type = 2;
      else type = 0;
      let h: number;
      if (type === 1) h = 3 + r() * 4.5 * (1 - up * 0.4);
      else if (type === 2) h = 9 + r() * 8;
      else if (type === 3) h = 5 + r() * 7 * (1 - up * 0.6);
      else h = (5 + r() * r() * 12) * (1 - up * 0.45);
      // (organic) older stands taller, edges and open fell lower; some saplings everywhere (more at edges)
      h *= (0.75 + 0.45 * age) * (0.85 + 0.3 * cl) * (1 - 0.3 * edge);
      if (type !== 2 && r() < 0.07 + 0.2 * edge) h = 1.1 + r() * 2.6;
      const w = h * (type === 1 ? 0.7 + r() * 0.35 : h < 4 ? 1.0 + r() * 0.4 : 0.8 + r() * 0.4);
      const cx = Math.min(sdim - 1, Math.floor((x + half) / SMALL));
      const cz = Math.min(sdim - 1, Math.floor((z + half) / SMALL));
      buckets[cz * sdim + cx][type].push(x, z, hf.heightAt(x, z) - 0.35, r() * Math.PI * 2, w, h, 0.8 + r() * 0.32);
    }

    // (looks) audit F1: tall snow-loaded spruces and pines (a few birches) between the buildings of the village core,
    // in the same instanced chunks (no extra draw calls). Kept off roads / paths / buildings (the mask), well clear of
    // venue doors and their signs, and only where a building stands within ~13 m (yards between houses).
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
      // the walk always goes as far as the full count, so the trees Low leaves out are known (unplanted) and the
      // trees it draws are the same as the first ones on every other tier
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

    // trunk circles for collisions (birches and pines are slim, spruces have skirts of branches)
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
    // (shoot) the visible stems for bullets (treeGeometry: tube radius x instance width; tykky = a snowed-in spruce)
    this.shotTrunks = buckets.map((types) => {
      const out: number[] = [];
      types.forEach((b, t) => {
        const k = t === 2 ? 0.024 : t === 3 ? 0.02 : 0.018;
        for (let o = 0; o < b.length; o += 7) out.push(b[o], b[o + 1], Math.max(0.05, k * b[o + 4]), b[o + 5]);
      });
      return new Float32Array(out);
    });
    forestRegistry.current = this;

    const geos = ([0, 1, 2, 3] as TreeType[]).map((t) => [treeGeometry(t, 0), treeGeometry(t, 1)]);
    this.geos = geos; // (hdport)
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    // gentle wind sway, growing towards the crown (per-tree phase from its position)
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = this.wind;
      sh.vertexShader = sh.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform float uWind;\nfloat treeHash(vec2 p) { return fract(sin(dot(floor(p * 7.3), vec2(127.1, 311.7))) * 43758.5453); }",
        )
        // (organic) per-tree colour: the instance tint only colours foliage / twigs; snow and birch bark keep
        // a neutral brightness. Some trees carry less snow (wind-shaken): patches of green show through.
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
  float bare = snowy * step(color.r * 1.03, color.b) * smoothstep(0.55, 1.0, patchy) * smoothstep(0.45, 0.05, load) * step(position.y, 0.9);
  cc = mix(cc, vec3(0.06, 0.12, 0.08), bare * 0.75);
  vColor.rgb = cc * mix(ic, vec3(il), snowy * (1.0 - bare));
}
#endif`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  // (organic) per-tree silhouette: ragged, asymmetric crown and a slightly curved stem
  float th = treeHash(instanceMatrix[3].xz);
  float rxz = length(position.xz);
  float ang = atan(position.z, position.x);
  float k = 1.0 + 0.11 * sin(ang * 2.0 + th * 40.0 + position.y * 7.0) + 0.06 * sin(ang * 3.0 - th * 17.0 + position.y * 19.0);
  transformed.xz *= mix(1.0, k, smoothstep(0.025, 0.06, rxz));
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
                // (organic) a slight random lean (birches and saplings more), deterministic from position
                const hx = Math.floor(b[o] * 7.3),
                  hz = Math.floor(b[o + 1] * 7.3);
                const la = hash2(hx, hz, 21) * Math.PI * 2;
                const lean = hash2(hx, hz, 22) * (t === 3 ? 0.09 : t === 1 ? 0.025 : 0.045) * (b[o + 5] < 4 ? 1.6 : 1);
                leanQ.setFromAxisAngle(leanAx.set(Math.cos(la), 0, Math.sin(la)), lean);
                q.premultiply(leanQ);
                sc.set(b[o + 4], b[o + 5], b[o + 4]);
                m.compose(p, q, sc);
                hi.setMatrixAt(i, m);
                const l = b[o + 6];
                // (organic) foliage hue: olive / blue-green / dark; the shader keeps snow and bark neutral
                const ha = hash2(hx, hz, 23),
                  hb = hash2(hx, hz, 24);
                hi.setColorAt(i, col.setRGB(l * (0.88 + 0.42 * ha), l * (0.97 + 0.1 * hb), l * (0.9 + 0.28 * (1 - ha) * hb)));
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
              this.lodMeshes.push({ m: hi, t: t as TreeType, lod: 0 }, { m: mid, t: t as TreeType, lod: 1 }); // (hdport)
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
    // (perf) ~3.5k static meshes (instances carry the transforms): skip their per-frame matrix recompose
    for (const o of this.group.children) o.matrixAutoUpdate = false;
    // (hdport) snow-loaded near trees on the High tier only (nothing is built unless it is on)
    this.applyHd();
    quality.onChange(() => this.applyHd());
    this.group.userData.hdTrees = (on?: boolean) => this.applyHd(on); // (hdport) debug A/B: scene.getObjectByName("forest")
  }

  /** (hdport) Swap the hi / mid geometries to the High-tier set (built lazily) or back to the base set. */
  private applyHd(force?: boolean): void {
    const on = force ?? hiDetail();
    if (on && !this.hdGeos) this.hdGeos = ([0, 1, 2, 3] as TreeType[]).map((t) => [treeGeometryHd(t, 0), treeGeometryHd(t, 1)]);
    const set = on && this.hdGeos ? this.hdGeos : this.geos;
    for (const e of this.lodMeshes) e.m.geometry = set[e.t][e.lod];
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
    return mat;
  }

  update(camera: THREE.Camera, maxDist: number): void {
    this.wind.value = performance.now() / 1000;
    const px = camera.position.x,
      pz = camera.position.z;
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
