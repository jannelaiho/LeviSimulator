// Indoors is the caller's business (interiors are separate scenes): don't call these for state.interior.
import type * as THREE from "three";
import { smoothstep } from "../math.ts";

interface Masks {
  surf: Uint8Array;
  sRes: number;
  lake: Uint8Array;
  lRes: number;
  yard: Uint8Array;
  yRes: number;
  half: number;
}
let M: Masks | null = null;

type Ground = {
  uniforms: {
    uSurf: { value: THREE.Texture | null };
    uLake: { value: THREE.Texture | null };
    uYard: { value: THREE.Texture | null };
    uDetailR?: { value: number };
  };
  hf: { half: number };
  detailTex?: THREE.Texture;
};
let D: { data: Uint8Array; res: number; detailR: { value: number } } | null = null;

const dataOf = (t: THREE.Texture | null): { data: Uint8Array; width: number } | null => {
  const img = (t as { image?: { data?: unknown; width?: number } } | null)?.image;
  return img && img.data instanceof Uint8Array && img.width ? { data: img.data, width: img.width } : null;
};

let builtAt: ((x: number, z: number) => boolean) | null = null;

export function initSnowDepth(ground: Ground, built: ((x: number, z: number) => boolean) | null = null): void {
  builtAt = built;
  const s = dataOf(ground.uniforms.uSurf.value),
    l = dataOf(ground.uniforms.uLake.value),
    y = dataOf(ground.uniforms.uYard.value);
  if (!s || !l || !y) return;
  M = { surf: s.data, sRes: s.width, lake: l.data, lRes: l.width, yard: y.data, yRes: y.width, half: ground.hf.half };
  const d = dataOf(ground.detailTex ?? null);
  D = d && ground.uniforms.uDetailR ? { data: d.data, res: d.width, detailR: ground.uniforms.uDetailR } : null;
}

function bil(d: Uint8Array, res: number, stride: number, c: number, x: number, z: number, half: number, cellCentred: boolean): number {
  let gx = ((x + half) / (2 * half)) * (cellCentred ? res : res - 1) - (cellCentred ? 0.5 : 0);
  let gz = ((z + half) / (2 * half)) * (cellCentred ? res : res - 1) - (cellCentred ? 0.5 : 0);
  gx = gx < 0 ? 0 : gx > res - 1.001 ? res - 1.001 : gx;
  gz = gz < 0 ? 0 : gz > res - 1.001 ? res - 1.001 : gz;
  const ix = gx | 0,
    iz = gz | 0,
    fx = gx - ix,
    fz = gz - iz;
  const i = (iz * res + ix) * stride + c,
    r = res * stride;
  const a = d[i] + (d[i + stride] - d[i]) * fx;
  const b = d[i + r] + (d[i + r + stride] - d[i + r]) * fx;
  return (a + (b - a) * fz) / 255;
}

/** All four channels of the surface mask at one point, each as `bil` gives it. */
const SURF = new Float64Array(4);
function readSurf(m: Masks, x: number, z: number): void {
  const { surf, sRes, half } = m;
  let gx = ((x + half) / (2 * half)) * sRes - 0.5;
  let gz = ((z + half) / (2 * half)) * sRes - 0.5;
  gx = gx < 0 ? 0 : gx > sRes - 1.001 ? sRes - 1.001 : gx;
  gz = gz < 0 ? 0 : gz > sRes - 1.001 ? sRes - 1.001 : gz;
  const ix = gx | 0,
    iz = gz | 0,
    fx = gx - ix,
    fz = gz - iz;
  const row = sRes * 4;
  for (let c = 0, i = (iz * sRes + ix) * 4; c < 4; c++, i++) {
    const a = surf[i] + (surf[i + 4] - surf[i]) * fx;
    const b = surf[i + row] + (surf[i + row + 4] - surf[i + row]) * fx;
    SURF[c] = (a + (b - a) * fz) / 255;
  }
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function vnoise(x: number, z: number): number {
  const gx = x / 4.3,
    gz = z / 4.3;
  const ix = Math.floor(gx),
    iz = Math.floor(gz);
  const fx = gx - ix,
    fz = gz - iz;
  const h = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const sx = fx * fx * (3 - 2 * fx),
    sz = fz * fz * (3 - 2 * fz);
  return mix(mix(h(ix, iz), h(ix + 1, iz), sx), mix(h(ix, iz + 1), h(ix + 1, iz + 1), sx), sz);
}

let groomedAt: ((x: number, z: number) => number) | null = null;
export function setGroomedHook(fn: ((x: number, z: number) => number) | null): void {
  groomedAt = fn;
}

const lakeShare = (m: NonNullable<typeof M>, x: number, z: number): number => smoothstep(0.3, 0.7, bil(m.lake, m.lRes, 1, 0, x, z, m.half, false));

export function snowSoftness(x: number, z: number): number {
  const m = M;
  if (!m) return 0.5;
  readSurf(m, x, z);
  const r = SURF[0] * 2 - 1;
  const g = SURF[1] * 2 - 1;
  const road = smoothstep(0, 0.14, SURF[2]);
  const path = smoothstep(0, 0.3, SURF[3]);
  const pcov = smoothstep(0.45, 0.6, Math.hypot(r, g));
  const lake = lakeShare(m, x, z);
  const yard = smoothstep(0.08, 0.45, bil(m.yard, m.yRes, 1, 0, x, z, m.half, true));
  let s = 1;
  s = mix(s, 0.3, pcov);
  if (groomedAt) s = mix(s, 0.3, groomedAt(x, z));
  s = mix(s, 0.3, path);
  s = mix(s, 0.4, yard);
  s = mix(s, 0.24, lake);
  s = mix(s, 0.1, road);
  return s > 0.1 && builtAt?.(x, z) ? 0.1 : s;
}

/** How much the snow makes somebody lift their feet: 0 on trodden snow, 1 in the deepest. */
export const wadeAt = (x: number, z: number): number => Math.max(0, (snowSoftness(x, z) - 0.45) / 0.5);

export function snowSinkAt(x: number, z: number): number {
  if (!M) return 0;
  const s = snowSoftness(x, z);
  if (s < 0.45) return 0;
  return smoothstep(0.45, 0.95, s) * (0.12 + 0.13 * vnoise(x, z));
}

function detailR(u: number, v: number): number {
  const d = D!,
    n = d.res;
  const gx = u * n - 0.5,
    gz = v * n - 0.5;
  const ix = Math.floor(gx),
    iz = Math.floor(gz),
    fx = gx - ix,
    fz = gz - iz;
  const at = (i: number, j: number) => d.data[((((j % n) + n) % n) * n + (((i % n) + n) % n)) * 4];
  const a = at(ix, iz) + (at(ix + 1, iz) - at(ix, iz)) * fx;
  const b = at(ix, iz + 1) + (at(ix + 1, iz + 1) - at(ix, iz + 1)) * fx;
  return (a + (b - a) * fz) / 255;
}

export function snowReliefAt(x: number, z: number): number {
  const m = M;
  if (!m || !D || D.detailR.value <= 0) return 0;
  let micro = (detailR(x / 6, z / 6) - 0.5) * 0.12 + (detailR(x / 1.7, z / 1.7) - 0.5) * 0.04;
  micro *= 1 - smoothstep(0, 0.05, Math.max(bil(m.surf, m.sRes, 4, 2, x, z, m.half, true), bil(m.surf, m.sRes, 4, 3, x, z, m.half, true)));
  micro *= 1 - smoothstep(0.05, 0.4, bil(m.yard, m.yRes, 1, 0, x, z, m.half, true));
  micro *= 1 - lakeShare(m, x, z);
  if (groomedAt) micro *= 1 - groomedAt(x, z);
  return micro;
}

export function skiSinkAt(x: number, z: number, yaw: number, xc: boolean): number {
  const fx = -Math.sin(yaw) * 0.7,
    fz = -Math.cos(yaw) * 0.7;
  const lift = Math.max(snowReliefAt(x, z), snowReliefAt(x + fx, z + fz), snowReliefAt(x - fx, z - fz));
  return Math.min(0.015, snowSinkAt(x, z) * 0.12) - lift - (xc ? 0 : 0.06);
}

export class SinkSmoother {
  v = 0;
  update(target: number, dt: number): number {
    this.v += (target - this.v) * (1 - Math.exp(-6 * dt));
    return this.v;
  }
}
