import type * as THREE from "three";
import { rng } from "./util";

type Tri = (a: number[], b: number[], c: number[], ca: THREE.Color, cb: THREE.Color, cc: THREE.Color) => void;

export interface SprucePalette {
  mix: (a: THREE.Color, b: THREE.Color, t: number) => THREE.Color;
  green: THREE.Color;
  green2: THREE.Color;
  under: THREE.Color;
  snow: THREE.Color;
  shade: THREE.Color;
  clump: THREE.Color;
}

export interface SpruceShape {
  whorls: number;
  lobes: number;
  mounds: boolean;
  clumps: boolean;
  seed: number;
}

export const SPRUCE_LOW: SpruceShape = { whorls: 8, lobes: 5, mounds: false, clumps: true, seed: 61 };
export const SPRUCE_LOW_FAR: SpruceShape = { ...SPRUCE_LOW, clumps: false };
export const SPRUCE_MID: SpruceShape = { whorls: 4, lobes: 4, mounds: false, clumps: false, seed: 62 };
export const SPRUCE_HD: SpruceShape = { whorls: 10, lobes: 8, mounds: true, clumps: true, seed: 63 };

export function spruceCrown(tri: Tri, shape: SpruceShape, p: SprucePalette, mid: boolean): void {
  const rr = rng(shape.seed);
  const coreC = p.mix(p.green, p.under, 0.5);
  const coreTop = p.mix(p.green2, p.snow, 0.5);
  const coreSides = mid ? 4 : 5;
  for (let s = 0; s < coreSides; s++) {
    const a0 = (s / coreSides) * Math.PI * 2,
      a1 = ((s + 1) / coreSides) * Math.PI * 2;
    tri([Math.cos(a0) * 0.085, 0.07, Math.sin(a0) * 0.085], [0, 0.94, 0], [Math.cos(a1) * 0.085, 0.07, Math.sin(a1) * 0.085], coreC, coreTop, coreC);
  }
  const { whorls, lobes } = shape;
  let lean = 0;
  for (let w = 0; w < whorls; w++) {
    const f = w / (whorls - 1);
    lean += (rr() - 0.5) * 0.012;
    const y = 0.1 + f * 0.76 + (rr() - 0.5) * 0.02;
    const reach = 0.2 * (1 - Math.pow(f, 0.95) * 0.9) * (0.88 + rr() * 0.26);
    const sag = 0.2 + 0.2 * (1 - f) + rr() * 0.08;
    const n = lobes + (w % 2) - (mid ? 0 : w > whorls - 3 ? 1 : 0);
    const rot = rr() * Math.PI * 2;
    const c = p.mix(p.green, p.green2, rr());
    const snow = w === 0 ? 0.45 : 0.62 + rr() * 0.3;
    const under = p.mix(c, p.under, 0.45);
    for (let k = 0; k < n; k++) {
      if (w > 0 && !mid && rr() < 0.1) continue;
      const a = rot + (k / n) * Math.PI * 2 + (rr() - 0.5) * 0.5;
      const L = reach * (0.78 + rr() * 0.4);
      const ca = Math.cos(a),
        sa = Math.sin(a);
      const half = Math.max(0.03, ((L * Math.PI) / n) * (0.9 + rr() * 0.3));
      const droop = L * sag * (0.8 + rr() * 0.5);
      const root = [lean + ca * 0.012, y + 0.035, sa * 0.012];
      const tip = [lean + ca * L, y + 0.035 - droop, sa * L];
      const mx = lean + ca * L * 0.5,
        mz = sa * L * 0.5;
      const thick = 0.022 * (1 - f * 0.4);
      const my = y + 0.035 - droop * 0.28 + thick;
      const px = -sa * half,
        pz = ca * half;
      const sL = [mx + px, my - thick * 0.7, mz + pz],
        sR = [mx - px, my - thick * 0.7, mz - pz];
      const cap = p.mix(c, p.snow, snow);
      const lipCol = p.mix(c, p.mix(p.shade, p.snow, 0.5), snow * (0.5 + rr() * 0.4));
      const fringe = p.mix(c, p.green2, 0.6);
      const edge = p.mix(fringe, p.shade, 0.25 * snow);
      const topCol = p.mix(c, p.snow, Math.min(1, snow + 0.1));
      const tw = shape.mounds ? half * 0.45 : 0;
      const tL = [tip[0] + px * (tw / half), tip[1], tip[2] + pz * (tw / half)],
        tR = [tip[0] - px * (tw / half), tip[1], tip[2] - pz * (tw / half)];
      if (tw > 0) {
        tri(root, sL, sR, topCol, cap, cap);
        tri(sL, tL, sR, cap, lipCol, cap);
        tri(sR, tL, tR, cap, lipCol, lipCol);
        tri(root, sR, sL, under, under, under);
        tri(sL, sR, tL, under, under, edge);
        tri(sR, tR, tL, under, edge, edge);
      } else {
        tri(sL, tip, sR, cap, lipCol, cap);
        tri(sL, sR, tip, under, under, edge);
      }
      if (!mid && w < whorls - 1 && !shape.clumps) {
        rr();
        rr();
      } else if (!mid && w < whorls - 1) {
        const bx = mx + ca * L * 0.06,
          bz = mz + sa * L * 0.06;
        const mound = [bx, my + thick * (1.4 + rr()), bz];
        const m0 = [bx + px * 0.9 - ca * L * 0.2, my - thick * 0.2, bz + pz * 0.9 - sa * L * 0.2],
          m1 = [bx - px * 0.9 - ca * L * 0.2, my - thick * 0.2, bz - pz * 0.9 - sa * L * 0.2],
          m2 = [bx + ca * L * 0.26, my - thick * 0.9, bz + sa * L * 0.26];
        tri(m0, mound, m1, p.shade, p.clump, p.shade);
        tri(m1, mound, m2, p.shade, p.clump, p.shade);
        tri(m2, mound, m0, p.shade, p.clump, p.shade);
        if (rr() < 0.7) {
          const tx = lean + ca * L * 0.78,
            tz = sa * L * 0.78,
            ty = tip[1] + thick * 0.9;
          const k0 = [tx + px * 0.45, ty - thick * 0.5, tz + pz * 0.45],
            k1 = [tx - px * 0.45, ty - thick * 0.5, tz - pz * 0.45],
            kt = [tx + ca * 0.01, ty + thick * 0.9, tz + sa * 0.01],
            kb = [tx + ca * L * 0.14, ty - thick * 1.2, tz + sa * L * 0.14];
          tri(k0, kt, k1, p.shade, p.clump, p.shade);
          tri(k1, kt, kb, p.shade, p.clump, p.shade);
          tri(kb, kt, k0, p.shade, p.clump, p.shade);
        }
      }
    }
  }
  const leader = 4;
  const ty = 0.99,
    by = 0.8;
  const bend = lean * 0.6 + (rr() - 0.5) * 0.03;
  const ring: number[][] = [];
  for (let s = 0; s < leader; s++) {
    const a = (s / leader) * Math.PI * 2;
    ring.push([lean + Math.cos(a) * 0.045, by, Math.sin(a) * 0.045]);
  }
  const apex = [lean + bend, ty, 0.008];
  for (let s = 0; s < leader; s++) tri(ring[s], apex, ring[(s + 1) % leader], p.mix(p.green2, p.snow, 0.6), p.snow, p.mix(p.green2, p.snow, 0.6));
}
