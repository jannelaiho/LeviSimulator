import * as THREE from "three";
import type { Builder, RoofInfo } from "../roofs";

export interface SnowCountry {
  snow: number;
  thatch: boolean;
  hipGable: boolean;
}

const SNOW_TOP = new THREE.Color("#eef3fa");
const SNOW_CURL = new THREE.Color("#dfe6ef");
const SNOW_UNDER = new THREE.Color("#a9b8cc");
const UNDERSIDE = new THREE.Color("#241912");
const RIDGE = new THREE.Color("#2c211b");
const STRAW = new THREE.Color("#5b4a36");
const RAFTER = new THREE.Color("#3b2c21");

/** How far the snow curls out past the eave and how high above the roof, as fractions of its depth. */
const LIP: [number, number][] = [
  [0, 0],
  [0.42, 0.2],
  [0.56, 0.48],
  [0.46, 0.78],
  [0.16, 0.97],
];

interface Frame {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

interface Slab {
  roof: Builder;
  walls: Builder;
  info: RoofInfo;
  trim: THREE.Color;
  wall: THREE.Color;
  overhang: number;
  to: SnowCountry;
}

type V = number[];

export function snowRoof(c: Slab, f: Frame, a0: number, a1: number, b0: number, b1: number, y: number, rise: number, closed: [boolean, boolean]): void {
  const { roof, walls, to } = c;
  const T = to.snow;
  const half = (b1 - b0) / 2;
  const mid = (b0 + b1) / 2;
  const k = rise / half;
  const o = c.overhang;
  const thick = to.thatch ? 0.5 : 0.16;
  const at = (a: number, b: number, h: number): V => [a * f.ax + b * f.bx, h, a * f.az + b * f.bz];
  const inset = to.hipGable && closed[0] && closed[1] && a1 - a0 > half * 1.5 ? half * 0.46 : 0;
  const eave = y - o * k;
  const upA = [closed[0] ? a0 + inset - o * 0.8 : a0, closed[1] ? a1 - inset + o * 0.8 : a1];
  const lowA = inset ? [a0 - o, a1 + o] : upA;
  const yIn = y + inset * k;
  const ridge = y + rise;
  const endOut = [
    [-f.ax, 0, -f.az],
    [f.ax, 0, f.az],
  ];

  const lipRow = (a: [number, number], b: number, h: number, out: number, dir: V, spread: number): [V, V][] =>
    LIP.map(([d, u]) => {
      const x = d * T;
      const s0 = closed[0] ? -x * spread : 0;
      const s1 = closed[1] ? x * spread : 0;
      const p = at(a[0] + s0, b, h + u * T);
      const q = at(a[1] + s1, b, h + u * T);
      for (const v of [p, q]) {
        v[0] += dir[0] * x * out;
        v[2] += dir[2] * x * out;
      }
      return [p, q];
    });
  const lipColor = (i: number) => (i === 0 ? SNOW_UNDER : i === 1 ? SNOW_CURL : SNOW_TOP);
  const strips = (rows: [V, V][], dir: V) => {
    for (let i = 0; i < rows.length - 1; i++)
      roof.quadFacing(rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0], lipColor(i), [dir[0], i ? 0.7 : -0.8, dir[2]]);
  };

  for (const side of [-1, 1]) {
    const dir = [side * f.bx, 0, side * f.bz];
    const be = side < 0 ? b0 - o : b1 + o;
    const bi = side < 0 ? b0 + inset : b1 - inset;
    const E: [V, V] = [at(lowA[0], be, eave), at(lowA[1], be, eave)];
    const drop = (p: V, d: number): V => [p[0], p[1] - d, p[2]];
    roof.quadFacing(
      drop(E[0], thick),
      drop(E[1], thick),
      at(upA[1], mid, ridge - thick),
      at(upA[0], mid, ridge - thick),
      to.thatch ? STRAW : UNDERSIDE,
      [0, -1, 0],
    );
    roof.quadFacing(drop(E[0], thick), drop(E[1], thick), E[1], E[0], to.thatch ? STRAW : c.trim, dir);
    const rows = lipRow([lowA[0], lowA[1]], be, eave, 1, dir, 0.8);
    strips(rows, dir);
    const [r0, r1] = rows[rows.length - 1];
    const x = LIP[LIP.length - 1][0] * T * 0.8;
    const e0 = closed[0] ? x : 0,
      e1 = closed[1] ? x : 0;
    if (inset) {
      const I0 = at(a0 + inset, bi, yIn + T),
        I1 = at(a1 - inset, bi, yIn + T);
      roof.quadFacing(r0, r1, I1, I0, SNOW_TOP, [0, 1, 0]);
      const J0 = at(upA[0] - e0, bi, yIn + T),
        J1 = at(upA[1] + e1, bi, yIn + T);
      roof.quadFacing(J0, J1, at(upA[1] + e1, mid, ridge + T), at(upA[0] - e0, mid, ridge + T), SNOW_TOP, [0, 1, 0]);
    } else roof.quadFacing(r0, r1, at(upA[1] + e1, mid, ridge + T), at(upA[0] - e0, mid, ridge + T), SNOW_TOP, [0, 1, 0]);
    c.info.eaves.push([...drop(E[0], thick), ...drop(E[1], thick)]);
    const n = Math.max(2, Math.round((lowA[1] - lowA[0]) / 0.9));
    if (!to.thatch)
      for (let i = 0; i <= n; i++) {
        const a = lowA[0] + 0.1 + ((lowA[1] - lowA[0] - 0.2) * i) / n;
        const w = 0.05;
        const p = at(a - w, be - side * 0.05, eave - thick - 0.02),
          q = at(a + w, be - side * 0.05, eave - thick - 0.02);
        roof.quadFacing(drop(p, 0.13), drop(q, 0.13), q, p, RAFTER, dir);
      }
  }

  for (const e of [0, 1]) {
    if (!closed[e]) continue;
    const dir = endOut[e];
    const sgn = e ? 1 : -1;
    const aw = e ? a1 : a0;
    if (inset) {
      const ea = lowA[e];
      const p = at(ea, b0 - o, eave),
        q = at(ea, b1 + o, eave);
      const ai = aw - sgn * inset;
      const i0 = at(ai, b0 + inset, yIn),
        i1 = at(ai, b1 - inset, yIn);
      const down = (v: V): V => [v[0], v[1] - thick, v[2]];
      roof.quadFacing(down(p), down(q), down(i1), down(i0), UNDERSIDE, [0, -1, 0]);
      roof.quadFacing(down(p), down(q), q, p, c.trim, dir);
      const rows: [V, V][] = LIP.map(([d, u]) => {
        const x = d * T;
        return [at(ea + sgn * x * 0.8, b0 - o - x, eave + u * T), at(ea + sgn * x * 0.8, b1 + o + x, eave + u * T)];
      });
      strips(rows, dir);
      const [r0, r1] = rows[rows.length - 1];
      roof.quadFacing(r0, r1, [i1[0], i1[1] + T, i1[2]], [i0[0], i0[1] + T, i0[2]], SNOW_TOP, [0, 1, 0]);
      c.info.eaves.push([...down(p), ...down(q)]);
    }
    const gw = aw - sgn * inset;
    const gy = yIn;
    const gb0 = b0 + inset,
      gb1 = b1 - inset;
    const A = at(gw, gb0, gy),
      B = at(gw, gb1, gy),
      C = at(gw, mid, ridge);
    walls.tri(A, B, C, c.wall);
    walls.tri(A, C, B, c.wall);
    c.info.gables.push({
      x: (A[0] + B[0]) / 2,
      z: (A[2] + B[2]) / 2,
      y: gy,
      rise: ridge - gy,
      half: half - inset,
      ux: f.bx,
      uz: f.bz,
      nx: dir[0],
      nz: dir[2],
      dormer: false,
    });
    const ae = upA[e];
    for (const side of [-1, 1]) {
      const lowB = inset ? (side < 0 ? gb0 : gb1) : side < 0 ? b0 - o : b1 + o;
      const lowY = inset ? gy : eave;
      const base0 = at(ae, lowB, lowY),
        base1 = at(ae, mid, ridge);
      const down = (v: V): V => [v[0], v[1] - thick * 1.7, v[2]];
      roof.quadFacing(down(base0), down(base1), base1, base0, to.thatch ? STRAW : c.trim, dir);
      for (let i = 0; i < LIP.length - 1; i++) {
        const p = (j: number, low: boolean): V => {
          const x = LIP[j][0] * T * 0.8,
            u = LIP[j][1] * T;
          return low ? at(ae + sgn * x, lowB + (inset ? 0 : side * LIP[j][0] * T), lowY + u) : at(ae + sgn * x, mid, ridge + u);
        };
        roof.quadFacing(p(i, true), p(i, false), p(i + 1, false), p(i + 1, true), lipColor(i), [dir[0], i ? 0.7 : -0.8, dir[2]]);
      }
    }
  }

  const rh = ridge + T;
  const [q0, q1] = [upA[0] + (closed[0] ? 0.1 : 0), upA[1] - (closed[1] ? 0.1 : 0)];
  const w = 0.17;
  const hi = to.thatch ? 0.3 : 0.42;
  for (const side of [-1, 1])
    roof.quadFacing(
      at(q0, mid + side * w, rh - 0.5),
      at(q1, mid + side * w, rh - 0.5),
      at(q1, mid + side * w, rh + hi),
      at(q0, mid + side * w, rh + hi),
      RIDGE,
      [side * f.bx, 0, side * f.bz],
    );
  for (const [a, e] of [
    [q0, 0],
    [q1, 1],
  ] as const)
    roof.quadFacing(at(a, mid - w, rh - 0.5), at(a, mid + w, rh - 0.5), at(a, mid + w, rh + hi), at(a, mid - w, rh + hi), RIDGE, endOut[e]);
  roof.quadFacing(at(q0, mid - w, rh + hi), at(q1, mid - w, rh + hi), at(q1, mid + w, rh + hi), at(q0, mid + w, rh + hi), SNOW_TOP, [0, 1, 0]);
  if (to.thatch) {
    const n = Math.max(3, Math.round((q1 - q0) / 2.2));
    for (let i = 0; i <= n; i++) {
      const a = q0 + 0.25 + ((q1 - q0 - 0.5) * i) / n;
      for (const side of [-1, 1]) {
        const lo = [mid + side * 0.95, rh - 0.55],
          up = [mid - side * 0.3, rh + 0.75];
        const s = 0.07;
        roof.quadFacing(at(a - s, lo[0], lo[1]), at(a + s, lo[0], lo[1]), at(a + s, up[0], up[1]), at(a - s, up[0], up[1]), RAFTER, [
          side * f.bx,
          0.6,
          side * f.bz,
        ]);
        for (const g of [-1, 1])
          roof.quadFacing(
            at(a + g * s, lo[0], lo[1]),
            at(a + g * s, lo[0], lo[1] + 0.14),
            at(a + g * s, up[0], up[1] + 0.05),
            at(a + g * s, up[0], up[1] - 0.09),
            RAFTER,
            [g * f.ax, 0, g * f.az],
          );
      }
    }
  }
  c.info.ridgeY = Math.max(c.info.ridgeY, rh);
}
