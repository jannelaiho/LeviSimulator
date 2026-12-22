import * as THREE from "three";
import { rng } from "../world/util";

export interface SpruceDetail {
  whorls: number;
  branches: number;
  twigs: number;
  sprigs: number;
  snow: number;
  seed: number;
  width?: number;
}
export const SPRUCE_HERO: SpruceDetail = { whorls: 34, branches: 12, twigs: 9, sprigs: 5, snow: 0.6, seed: 5, width: 1 };
export const SPRUCE_NEAR: SpruceDetail = { whorls: 18, branches: 6, twigs: 2, sprigs: 0, snow: 0.7, seed: 6, width: 2.6 };
export const SPRUCE_FAR: SpruceDetail = { whorls: 8, branches: 5, twigs: 0, sprigs: 0, snow: 0.8, seed: 7, width: 4 };

/** Spruces at the tree line grow as thin columns; this narrows a southern spruce to one. */
export const CANDLE = 0.62;

const NEEDLE_IN = new THREE.Color(0.006, 0.012, 0.007);
const NEEDLE = new THREE.Color(0.02, 0.043, 0.02);
const NEEDLE_TIP = new THREE.Color(0.045, 0.083, 0.036);
const BARK = new THREE.Color(0.045, 0.031, 0.022);
const SNOW = new THREE.Color(0.86, 0.88, 0.91);
const SNOW_LOW = new THREE.Color(0.62, 0.67, 0.75);

/** A spruce one unit tall built from twigs, so its outline is needles and gaps instead of solid cones. */
export function realSpruce(d: SpruceDetail): THREE.BufferGeometry {
  const r = rng(d.seed);
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const wide = d.width ?? 1;
  const put = (x: number, y: number, z: number, c: THREE.Color, up: number) => {
    pos.push(x, y, z);
    col.push(c.r, c.g, c.b);
    const l = Math.hypot(x, z) || 1;
    const nx = (x / l) * (1 - up);
    const nz = (z / l) * (1 - up);
    const n = Math.hypot(nx, up, nz);
    nor.push(nx / n, up / n, nz / n);
  };
  type P = [number, number, number];
  const tri = (a: P, b: P, c: P, ca: THREE.Color, cb: THREE.Color, cc: THREE.Color, up = 0.45) => {
    put(...a, ca, up);
    put(...b, cb, up);
    put(...c, cc, up);
  };
  const trunkSides = d.sprigs ? 9 : d.twigs ? 4 : 3;
  for (let i = 0; i < trunkSides; i++) {
    const a = (i / trunkSides) * Math.PI * 2;
    const b = ((i + 1) / trunkSides) * Math.PI * 2;
    const p = (t: number, q: number, y: number): P => [Math.cos(t) * q, y, Math.sin(t) * q];
    tri(p(a, 0.014, 0), p(a, 0.002, 0.98), p(b, 0.014, 0), BARK, BARK, BARK, 0.1);
    tri(p(b, 0.014, 0), p(a, 0.002, 0.98), p(b, 0.002, 0.98), BARK, BARK, BARK, 0.1);
  }
  const mix = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, t);
  if (wide > 1) {
    const sides = 6;
    for (let i = 0; i < sides; i++) {
      const p = (t: number, q: number, y: number): P => [Math.cos(t) * q, y, Math.sin(t) * q];
      const a = (i / sides) * Math.PI * 2;
      const b = ((i + 1) / sides) * Math.PI * 2;
      tri(p(a, 0.05, 0.07 + 0.03 * (i % 2)), [0, 0.99, 0], p(b, 0.05, 0.07 + 0.03 * ((i + 1) % 2)), NEEDLE_IN, NEEDLE, NEEDLE_IN);
    }
  }
  for (let w = 0; w < d.whorls; w++) {
    const f = w / (d.whorls - 1);
    const y0 = 0.075 + f * 0.9;
    const reach = CANDLE * 0.205 * (1 - f ** 1.7) ** 0.9 * (0.8 + 0.35 * r()) + (wide > 1 ? 0.024 : 0.012);
    const n = Math.max(4, Math.round(d.branches * (1 - f * 0.45)));
    const phase = r() * 6.28;
    for (let b = 0; b < n; b++) {
      const a = phase + ((b + r() * 0.6) / n) * Math.PI * 2;
      const len = reach * (0.72 + r() * 0.42);
      const y = y0 + (r() - 0.5) * (0.6 / d.whorls);
      const droop = (0.95 - f * 0.85) * (0.75 + r() * 0.5);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const lift = 0.2;
      const at = (t: number, side: number, up: number): P => {
        const q = len * t;
        return [ca * q - sa * side, y - droop * len * t ** 1.3 + lift * len * t ** 4 + up, sa * q + ca * side];
      };
      const green = mix(NEEDLE, NEEDLE_TIP, r() * 0.5);
      const shade = (t: number) => mix(NEEDLE_IN, green, Math.min(1, t * 1.15));
      if (!d.twigs) {
        const h = len * 0.42;
        const drop = -len * 0.12;
        tri(at(0.1, 0, 0.006), at(0.62, h, drop), at(0.62, -h, drop), NEEDLE_IN, green, green);
        tri(at(0.62, h, drop), at(1.1, 0, drop), at(0.62, -h, drop), green, NEEDLE_TIP, green);
        if (r() < d.snow) {
          const u = 0.007;
          tri(at(0.16, 0, u * 2), at(0.6, h * 0.72, drop + u), at(0.6, -h * 0.72, drop + u), SNOW, SNOW_LOW, SNOW_LOW, 0.8);
          tri(at(0.6, h * 0.72, drop + u), at(0.98, 0, drop + u), at(0.6, -h * 0.72, drop + u), SNOW_LOW, SNOW_LOW, SNOW_LOW, 0.7);
        }
        continue;
      }
      const spine = 0.0035 * wide;
      tri(at(0, spine, 0), at(1, 0, 0), at(0, -spine, 0), BARK, green, BARK);
      for (let k = 0; k < d.twigs; k++) {
        const t = 0.16 + (0.86 * (k + r() * 0.5)) / d.twigs;
        const tl = len * (0.42 * (1 - t) + 0.13) * (0.8 + r() * 0.4) * (wide > 1 ? 1.15 : 1);
        for (const s of [-1, 1]) {
          const fwd = 0.75 + r() * 0.25;
          const hang = tl * (0.25 + r() * 0.35);
          const e: P = at(Math.min(1.12, t + (tl * fwd) / len), s * tl * 0.75, -hang);
          const o = at(t, 0, 0);
          const hw = tl * (d.sprigs ? 0.13 : 0.13) * wide;
          const m1 = at(t + (tl * fwd * 0.45) / len + hw / len, s * tl * 0.33, -hang * 0.3);
          const m2 = at(t + (tl * fwd * 0.45) / len - hw / len, s * tl * 0.33, -hang * 0.42);
          tri(o, m1, m2, shade(t * 0.6), shade(t), shade(t));
          tri(m1, e, m2, shade(t), mix(green, NEEDLE_TIP, 0.7), shade(t));
          for (let j = 0; j < d.sprigs; j++) {
            const v = (j + 0.6) / d.sprigs;
            const c0 = [0, 1, 2].map((i) => o[i] + (e[i] - o[i]) * v) as P;
            const sl = tl * 0.36 * (1.15 - v * 0.7);
            for (const z of [-1, 1]) {
              const dx = (e[0] - o[0]) / tl;
              const dz = (e[2] - o[2]) / tl;
              const tip: P = [c0[0] + (dx * 0.7 - dz * z * 0.7) * sl, c0[1] - sl * (0.1 + r() * 0.35), c0[2] + (dz * 0.7 + dx * z * 0.7) * sl];
              const wd = sl * 0.2;
              tri(
                [c0[0] - dx * wd, c0[1], c0[2] - dz * wd],
                tip,
                [c0[0] + dx * wd, c0[1], c0[2] + dz * wd],
                shade(t),
                mix(green, NEEDLE_TIP, 0.5 + r() * 0.5),
                shade(t),
              );
            }
          }
          if (r() < d.snow * 0.55) {
            const u = 0.004 * wide ** 0.5;
            const top = (p: P, h: number): P => [p[0], p[1] + h, p[2]];
            const q1 = [0, 1, 2].map((i) => m1[i] * 0.75 + m2[i] * 0.25) as P;
            const q2 = [0, 1, 2].map((i) => m2[i] * 0.75 + m1[i] * 0.25) as P;
            tri(top(o, u), top(q1, u), top(q2, u), SNOW, SNOW_LOW, SNOW_LOW, 0.85);
            tri(top(q1, u), top(e, u * 0.6), top(q2, u), SNOW_LOW, SNOW_LOW, SNOW_LOW, 0.85);
          }
        }
      }
      if (r() < d.snow + 0.2) {
        const segs = d.sprigs ? 6 : 2;
        const t0 = 0.12 + r() * 0.2;
        const t1 = 0.72 + r() * 0.3;
        const ws: number[] = [];
        for (let k = 0; k <= segs; k++) {
          const v = k / segs;
          ws.push(len * 0.13 * Math.sin(Math.min(1, v * 0.9 + 0.12) * Math.PI) ** 0.6 * (0.65 + r() * 0.7) * wide ** 0.5);
        }
        for (let k = 0; k < segs; k++) {
          const ta = t0 + ((t1 - t0) * k) / segs;
          const tb = t0 + ((t1 - t0) * (k + 1)) / segs;
          const wa = ws[k];
          const wb = ws[k + 1];
          const L0 = at(ta, wa, -wa * 0.35);
          const L1 = at(tb, wb, -wb * 0.35);
          const M0 = at(ta, 0, wa * 0.5 + 0.0015);
          const M1 = at(tb, 0, wb * 0.5 + 0.0015);
          const R0 = at(ta, -wa, -wa * 0.35);
          const R1 = at(tb, -wb, -wb * 0.35);
          tri(L0, M0, L1, SNOW_LOW, SNOW, SNOW_LOW, 0.55);
          tri(L1, M0, M1, SNOW_LOW, SNOW, SNOW, 0.75);
          tri(M0, R0, M1, SNOW, SNOW_LOW, SNOW, 0.75);
          tri(M1, R0, R1, SNOW, SNOW_LOW, SNOW_LOW, 0.55);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.computeBoundingSphere();
  return g;
}
