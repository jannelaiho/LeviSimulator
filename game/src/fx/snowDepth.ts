// Snow depth / softness queries from the same world-space masks the terrain shader uses (src/world/surface.ts):
// ploughed roads and footpaths are packed, groomed pistes firm, building yards trampled, lakes thin wind-swept
// snow over ice, everything else knee-deep powder.
//
//   snowSoftness(x, z)  0..1 (1 = untouched deep powder, ~0.1 = ploughed road)  -> how deep tracks are pressed
//   snowSinkAt(x, z)    metres a standing character visually sinks in (0 on roads / pistes, 0.12-0.25 in powder)
//
// Indoors is the caller's business (interiors are separate scenes): don't call these for state.interior.
import type * as THREE from "three";

interface Masks {
  surf: Uint8Array; // RGBA, res sRes: RG piste dir * coverage, B road, A footpath
  sRes: number;
  lake: Uint8Array; // R8, res lRes (height grid)
  lRes: number;
  yard: Uint8Array; // R8, res yRes
  yRes: number;
  half: number;
}
let M: Masks | null = null;

type Ground = { uniforms: { uSurf: { value: THREE.Texture | null }; uLake: { value: THREE.Texture | null }; uYard: { value: THREE.Texture | null } }; hf: { half: number } };

const dataOf = (t: THREE.Texture | null): { data: Uint8Array; width: number } | null => {
  const img = (t as unknown as { image?: { data?: unknown; width?: number } } | null)?.image;
  return img && img.data instanceof Uint8Array && img.width ? { data: img.data, width: img.width } : null;
};

/** Hook up the masks (call once after loadWorld). Without it everything reads as deep powder-free (0). */
export function initSnowDepth(ground: Ground): void {
  const s = dataOf(ground.uniforms.uSurf.value), l = dataOf(ground.uniforms.uLake.value), y = dataOf(ground.uniforms.uYard.value);
  if (!s || !l || !y) return;
  M = { surf: s.data, sRes: s.width, lake: l.data, lRes: l.width, yard: y.data, yRes: y.width, half: ground.hf.half };
}

/** bilinear sample of channel c (of `stride` channels) in a square world-space mask, 0..1 */
function bil(d: Uint8Array, res: number, stride: number, c: number, x: number, z: number, half: number, cellCentred: boolean): number {
  let gx = ((x + half) / (2 * half)) * (cellCentred ? res : res - 1) - (cellCentred ? 0.5 : 0);
  let gz = ((z + half) / (2 * half)) * (cellCentred ? res : res - 1) - (cellCentred ? 0.5 : 0);
  gx = gx < 0 ? 0 : gx > res - 1.001 ? res - 1.001 : gx;
  gz = gz < 0 ? 0 : gz > res - 1.001 ? res - 1.001 : gz;
  const ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz;
  const i = (iz * res + ix) * stride + c, r = res * stride;
  const a = d[i] + (d[i + stride] - d[i]) * fx;
  const b = d[i + r] + (d[i + r + stride] - d[i + r]) * fx;
  return (a + (b - a) * fz) / 255;
}

const sstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** smooth value noise ~0..1 on a ~4 m grid (drift depth variation) */
function vnoise(x: number, z: number): number {
  const gx = x / 4.3, gz = z / 4.3;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const h = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  return mix(mix(h(ix, iz), h(ix + 1, iz), sx), mix(h(ix, iz + 1), h(ix + 1, iz + 1), sx), sz);
}

/** (xc) extra groomed surfaces not in the masks (the cross-country corridors): 0..1 coverage at x,z */
let groomedAt: ((x: number, z: number) => number) | null = null;
/** (xc) src/player/xc.ts registers the XC trail corridors here (only when XC is enabled) */
export function setGroomedHook(fn: ((x: number, z: number) => number) | null): void {
  groomedAt = fn;
}

/** 0..1: how soft / deep the snow is here (1 = untouched powder, 0.3 groomed piste, 0.1 ploughed road). */
export function snowSoftness(x: number, z: number): number {
  const m = M;
  if (!m) return 0.5;
  const r = bil(m.surf, m.sRes, 4, 0, x, z, m.half, true) * 2 - 1;
  const g = bil(m.surf, m.sRes, 4, 1, x, z, m.half, true) * 2 - 1;
  const road = sstep(0, 0.14, bil(m.surf, m.sRes, 4, 2, x, z, m.half, true));
  const path = sstep(0, 0.3, bil(m.surf, m.sRes, 4, 3, x, z, m.half, true));
  const pcov = sstep(0.45, 0.6, Math.hypot(r, g));
  const lake = sstep(0.3, 0.7, bil(m.lake, m.lRes, 1, 0, x, z, m.half, false));
  const yard = sstep(0.08, 0.45, bil(m.yard, m.yRes, 1, 0, x, z, m.half, true));
  let s = 1;
  s = mix(s, 0.3, pcov);
  if (groomedAt) s = mix(s, 0.3, groomedAt(x, z)); // (xc) groomed XC trails
  s = mix(s, 0.3, path);
  s = mix(s, 0.4, yard);
  s = mix(s, 0.24, lake);
  s = mix(s, 0.1, road);
  return s;
}

/**
 * Metres a character standing at x,z should be drawn below the ground (boots in the powder):
 * 0 on roads, paths, pistes and yards; 0.12-0.25 m in deep off-piste snow (varies with drifts).
 */
export function snowSinkAt(x: number, z: number): number {
  if (!M) return 0;
  const s = snowSoftness(x, z);
  if (s < 0.45) return 0;
  return sstep(0.45, 0.95, s) * (0.12 + 0.13 * vnoise(x, z));
}

/** Per-character smoothed sink (no pops at mask edges): keep one per character, call every frame. */
export class SinkSmoother {
  v = 0;
  update(target: number, dt: number): number {
    this.v += (target - this.v) * (1 - Math.exp(-6 * dt));
    return this.v;
  }
}
