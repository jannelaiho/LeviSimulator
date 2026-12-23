import { FLOOD_TINT_GLSL } from "./floodTint";
import { makeVillageLightUniforms, VILLAGE_LIGHT_GLSL, type VillageLightUniforms } from "./villageLight";
import { wxBareU, wxPowderU } from "../weather/state";
import * as THREE from "three";
import { artMaterial, artShader, artValue } from "../art/hooks";
import type { WorldMeta } from "../types";
import { rng } from "./util";
import { hiDetail, quality } from "../render/quality";
import { fellY } from "./fell";
import { TileCull } from "./tileCull";

const glslY = (m: number): string => fellY(m).toFixed(1);

export class Heightfield {
  readonly n: number;
  readonly size: number;
  readonly half: number;
  readonly cell: number;
  readonly h: Float32Array;
  private readonly levels: Float32Array;
  private readonly cellsAt = new Uint32Array(65536);

  constructor(meta: WorldMeta, raw: ArrayBuffer) {
    this.n = meta.heightGrid;
    this.size = meta.size;
    this.half = meta.size / 2;
    this.cell = meta.size / (this.n - 1);
    const v = new DataView(raw);
    const k = (meta.heightMax - meta.heightMin) / 65535;
    const count = this.n * this.n;
    this.levels = Float32Array.from({ length: 65536 }, (_, code) => fellY(meta.heightMin + code * k));
    this.h = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const code = v.getUint16(i * 2, true);
      this.h[i] = this.levels[code];
      this.cellsAt[code]++;
    }
  }

  heightsOfMoreThan(cells: number): Set<number> {
    return new Set(this.levels.filter((_, code) => this.cellsAt[code] > cells));
  }

  heightAt(x: number, z: number): number {
    const n = this.n;
    let gx = (x + this.half) / this.cell;
    let gz = (z + this.half) / this.cell;
    gx = gx < 0 ? 0 : gx > n - 1 ? n - 1 : gx;
    gz = gz < 0 ? 0 : gz > n - 1 ? n - 1 : gz;
    let ix = Math.floor(gx),
      iz = Math.floor(gz);
    if (ix > n - 2) ix = n - 2;
    if (iz > n - 2) iz = n - 2;
    const fx = gx - ix,
      fz = gz - iz;
    const h = this.h;
    const i = iz * n + ix;
    const a = h[i] + (h[i + 1] - h[i]) * fx;
    const b = h[i + n] + (h[i + n + 1] - h[i + n]) * fx;
    return a + (b - a) * fz;
  }

  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const e = this.cell;
    const hl = this.heightAt(x - e, z),
      hr = this.heightAt(x + e, z);
    const hn = this.heightAt(x, z - e),
      hs = this.heightAt(x, z + e);
    return out.set(hl - hr, 2 * e, hn - hs).normalize();
  }
}

function makeDetailTexture(): THREE.DataTexture {
  const s = 256;
  const data = new Uint8Array(s * s * 4);
  const base = new Float32Array(s * s);
  const rand = rng(4242);
  for (let oct = 0; oct < 4; oct++) {
    const g = 8 << oct;
    const grid = new Float32Array(g * g).map(() => rand());
    const amp = 1 / (1 << oct);
    for (let y = 0; y < s; y++)
      for (let x = 0; x < s; x++) {
        const fx = (x / s) * g,
          fy = (y / s) * g;
        const x0 = Math.floor(fx),
          y0 = Math.floor(fy);
        const tx = fx - x0,
          ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx),
          sy = ty * ty * (3 - 2 * ty);
        const g00 = grid[(y0 % g) * g + (x0 % g)],
          g10 = grid[(y0 % g) * g + ((x0 + 1) % g)];
        const g01 = grid[((y0 + 1) % g) * g + (x0 % g)],
          g11 = grid[((y0 + 1) % g) * g + ((x0 + 1) % g)];
        base[y * s + x] += amp * (g00 + (g10 - g00) * sx + (g01 - g00) * sy + (g00 - g10 - g01 + g11) * sx * sy);
      }
  }
  for (let i = 0; i < s * s; i++) {
    const v = Math.max(0, Math.min(255, (base[i] / 1.875) * 255));
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, s, s);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = artValue("groundNoiseAniso", quality.spec.aniso);
  t.needsUpdate = true;
  return t;
}

export interface TerrainUniforms {
  villageLight: VillageLightUniforms;
  uGlowMap: { value: THREE.Texture | null };
  uGlowStrength: { value: number };
  uFloodStrength: { value: number };
  uSurf: { value: THREE.Texture | null };
  uLake: { value: THREE.Texture | null };
  uIceHorizon: { value: THREE.Color };
  uIceZenith: { value: THREE.Color };
  uForest: { value: THREE.Texture | null };
  uForestGain: { value: number };
  uYard: { value: THREE.Texture | null };
  uOff: { value: THREE.Vector2 };
  uDetailR: { value: number };
  uHiDetail: { value: number };
  uSnowDay: { value: number };
  uSunUp: { value: number };
  uHiSquare: { value: THREE.Vector3 };
}

/** Small bumps (a few cm) so the snow is not perfectly planar between height samples. Ice is level: seen flat, its bumps would show as rows of specks. `surf` is uSurf at that place; `snowReliefAt` (fx/snowDepth.ts) is the same sum for the feet. */
export const SNOW_MICRO_GLSL = `
float snowMicro(vec2 p, vec4 surf) {
  vec2 uv = (p + uHalf) / (2.0 * uHalf);
  float micro = (texture(uDetail, p / 6.0).r - 0.5) * 0.12 + (texture(uDetail, p / 1.7).r - 0.5) * 0.04;
  micro *= (1.0 - smoothstep(0.0, 0.05, max(surf.b, surf.a))) * (1.0 - smoothstep(0.05, 0.4, texture(uYard, uv).r));
  return micro * (1.0 - smoothstep(0.3, 0.7, texture(uLake, uv).r));
}
`;

export const HEIGHT_GLSL = `
float Hf(ivec2 i) { i = clamp(i, ivec2(0), ivec2(int(uN) - 1)); return texelFetch(uHeight, i, 0).r; }
float hBil(vec2 xz) {
  vec2 g = clamp((xz + uHalf) / uCell, vec2(0.0), vec2(uN - 1.001));
  vec2 f = floor(g); vec2 t = g - f; ivec2 i = ivec2(f);
  return mix(mix(Hf(i), Hf(i + ivec2(1, 0)), t.x), mix(Hf(i + ivec2(0, 1)), Hf(i + ivec2(1, 1)), t.x), t.y);
}
float hCoarse(vec2 xz) {
  vec2 g = clamp((xz + uHalf) / (uCell * 2.0), vec2(0.0), vec2((uN - 1.0) * 0.5 - 0.001));
  vec2 f = floor(g); vec2 t = g - f; ivec2 i = ivec2(f) * 2;
  float a = Hf(i), b = Hf(i + ivec2(2, 0)), d = Hf(i + ivec2(0, 2)), e = Hf(i + ivec2(2, 2));
  return (t.x + t.y < 1.0) ? a + (b - a) * t.x + (d - a) * t.y : e + (d - e) * (1.0 - t.x) + (b - e) * (1.0 - t.y);
}
`;

const COMMON_V = `
varying vec3 vWPos;
varying vec3 vWN;
`;

const COMMON_F = `
varying vec3 vWPos;
varying vec3 vWN;
uniform sampler2D uGlowMap, uDetail, uSurf, uLake, uForest, uYard;
uniform float uGlowStrength, uFloodStrength, uHalf, uDetailR, uIsBase, uForestGain;
uniform float uPowder; // fresh snow over the groomed pistes 0..1
uniform float uBare; // share of the ground the melt has uncovered 0..1
uniform vec2 uOff;
uniform float uHiDetail;
uniform vec3 uHiSquare, uIceHorizon, uIceZenith;
uniform float uSnowDay;
uniform float uSunUp;
float hsh(vec2 p) { p = mod(p, 1024.0); return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec4 hsh4(vec2 p) {
  vec4 q = fract(mod(p, 1024.0).xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}
#define GLINT_SPACING_PX 6.0
#define GLINT_CELL_M 0.03
float nz(vec2 p) { return texture2D(uDetail, p).r; }
${VILLAGE_LIGHT_GLSL}
`;

const HI_GROUND_F = `
// High-tier ground detail
if (uHiDetail > 0.5 && dist < 320.0) {
  float hk = (1.0 - smoothstep(220.0, 320.0, dist)) * (1.0 - lake);
  // ploughed shoulder: road field is ~0 a metre or so beyond the ribbon edge, ragged with noise
  float sh = 0.0;
  if (road > 0.003) {
  float shJ = (n3 - 0.5) * 0.018 + (nz(wp / 0.9) - 0.5) * 0.01;
  sh = smoothstep(0.003, 0.03 + shJ, road) * (1.0 - pcov) * hk;
  float grit = smoothstep(0.66, 0.8, nz(wp / 0.33) * 0.65 + n3 * 0.35) * nearF;
  vec3 shC = col * vec3(0.84, 0.83, 0.83) * (0.95 + 0.1 * nz(wp / 1.4));
  shC = mix(shC, vec3(0.34, 0.3, 0.26), grit * 0.45);
  col = mix(col, shC, sh * 0.8);
  surfN.xz *= 1.0 - sh * 0.7;
  }
  // trodden snow: yards, footpath fringes and the village square
  float sqd = uHiSquare.z > 0.0 ? length(wp - uHiSquare.xy) / uHiSquare.z : 9.0;
  // The spruce blocks skylight even when the sun is below the horizon.
  float trunk = sqd * uHiSquare.z;
  float shelter = 1.0 - smoothstep(0.1, 3.2 + n3 * 0.6, trunk);
  col *= 1.0 - shelter * 0.45;
  if (sqd < 1.4) {
    float wind = nz(wp * vec2(0.21, 0.87) + n1 * 0.14);
    float drift = (1.0 - smoothstep(0.8, 1.4, sqd)) * nearF * off;
    col *= 1.0 + (wind - 0.5) * 0.18 * drift;
    surfN.z += (wind - 0.5) * drift * 0.3;
  }
  float plaza = (1.0 - smoothstep(0.6, 1.0, sqd + (n1 - 0.5) * 0.35)) * off * (0.75 + 0.25 * n3);
  float trod = clamp(max(max(yt, pm), plaza) * hk * (1.0 - sh), 0.0, 1.0);
  if (trod > 0.0) {
    col = mix(col, col * vec3(0.9, 0.9, 0.915) * (0.94 + 0.12 * nz(wp / 2.7)), trod * 0.85);
    // Paired boot dents are sparse and share a local direction, so busy snow reads as a trodden
    // route without revealing the square sampling grid.
    vec2 fq = wp / 0.76;
    vec2 fc = floor(fq);
    float fh = hsh(fc + 17.0);
    float fa = hsh(fc + 5.3) * 6.2832;
    vec2 fd = fract(fq) - 0.5 - (vec2(hsh(fc + 3.1), hsh(fc + 7.7)) - 0.5) * 0.18;
    fd = mat2(cos(fa), sin(fa), -sin(fa), cos(fa)) * fd;
    float stepSide = hsh(fc + 21.7) > 0.5 ? 0.07 : -0.07;
    vec2 fdA = fd - vec2(-stepSide, 0.13), fdB = fd - vec2(stepSide, -0.16);
    float felA = length(fdA / vec2(0.12, 0.2));
    float felB = length(fdB / vec2(0.12, 0.2));
    float fel = min(felA, felB);
    vec2 fdFoot = felA < felB ? fdA : fdB;
    float faa = (1.0 - smoothstep(0.08, 0.2, fwidth(fq.x) + fwidth(fq.y))) * nearF;
    float fon = smoothstep(0.63, 0.84, fh) * smoothstep(0.38, 0.68, nz(wp / 3.3) * 0.7 + trod * 0.5) * faa * trod;
    float dent = (1.0 - smoothstep(0.55, 1.0, fel)) * fon;
    float rim = smoothstep(0.85, 1.05, fel) * (1.0 - smoothstep(1.05, 1.35, fel)) * fon;
    col *= 1.0 - dent * 0.13 + rim * 0.045;
    surfN.xz += fdFoot * dent * 1.1 * (1.0 - fel);
    // grey-brown grit carried in on boots near doors and in the busiest spots
    float dirt = smoothstep(0.72, 0.84, nz(wp / 0.5) * 0.6 + nz(wp / 5.0) * 0.4) * smoothstep(0.55, 0.9, trod) * nearF;
    col = mix(col, vec3(0.36, 0.33, 0.3), dirt * 0.3);
  }
  // Snow grain underfoot: the baked photo and the 2 m noise are soft at arm's length, so add a centimetre-scale
  // normal and albedo grain that fades out by about 18 m (mipmaps keep it from shimmering).
  float grainF = (1.0 - smoothstep(3.0, 18.0, dist)) * off * (1.0 - lake);
  if (grainF > 0.0) {
    vec2 gq = wp / 0.11;
    surfN.xz += (vec2(nz(gq), nz(gq + 0.37)) - 0.5) * 1.8 * grainF;
    col *= 1.0 + (nz(wp / 0.05 + 0.11) - 0.5) * 0.1 * grainF;
  }
}
`;

/** Metres of the detail mesh's rim that the coarse ground still lies under. */
const DISCARD_EDGE = 1.5;
const SURFACE_F = `
if (uIsBase > 0.5 && uDetailR > 0.0 && max(abs(vWPos.x - uOff.x), abs(vWPos.z - uOff.y)) < uDetailR - ${DISCARD_EDGE}) discard;
vec2 wp = vWPos.xz;
vec2 suv = (wp + uHalf) / (2.0 * uHalf);
vec4 sm = texture2D(uSurf, suv);
vec2 pdv = sm.rg * 2.0 - 1.0;
float n1 = nz(wp / 9.0), n2 = nz(wp / 61.0), n3 = nz(wp / 2.3);
// crisp piste edge (vector data), slightly ragged; a strip of loose powder just outside it
float plen = length(pdv);
float pcov = smoothstep(0.5, 0.58, plen + (n3 - 0.5) * 0.08 + (n1 - 0.5) * 0.16);
float berm = smoothstep(0.05, 0.4, plen) * (1.0 - pcov);
float road = sm.b, fpath = sm.a;
float lake = smoothstep(0.3, 0.7, texture2D(uLake, suv).r);
float dist = length(wp - cameraPosition.xz);
float nearF = 1.0 - smoothstep(40.0, 160.0, dist);
float slope = 1.0 - clamp(vWN.y, 0.0, 1.0);
float fr = clamp(texture2D(uForest, suv).r * uForestGain, 0.0, 1.0);
float yard = texture2D(uYard, suv).r;
vec3 surfN = vec3(0.0);
// ---- ground colour: procedural snow close up; the aerial photo only far away and as a heavily blurred tint
vec3 dayTone = mix(vec3(1.0), vec3(1.25, 1.24, 1.18), uSunUp);
vec3 photo = diffuseColor.rgb * dayTone;
float loL = dot(textureLod(map, vMapUv, 7.0).rgb, vec3(0.3, 0.59, 0.11));
vec3 col = vec3(0.56, 0.58, 0.635) * dayTone * mix(1.0, clamp(loL / 0.555, 0.72, 1.08), 0.4 * (0.3 + 0.7 * uSnowDay));
col *= 0.92 + 0.16 * (n1 * 0.5 + n2 * 0.5);
col *= 0.96 + 0.08 * nz(wp / 0.7) * nearF;
// broad, soft brightness variation (wind-scoured vs. freshly deposited snow)
col *= 0.95 + 0.1 * nz(wp / 311.0 + 0.47);
float rmask = smoothstep(0.0, 0.14, road) * (1.0 - lake);
float off = (1.0 - pcov) * (1.0 - rmask) * (1.0 - lake);
// forest floor: a ragged but clear edge, shaded uneven snow, needle and twig litter, dips around trunks
float fe = smoothstep(0.3, 0.4, fr + (nz(wp / 7.0) - 0.5) * 0.3 + (n3 - 0.5) * 0.06);
float under = fe * off * (1.0 - smoothstep(0.1, 0.5, yard));
float well = 0.0;
if (under > 0.0) {
  well = smoothstep(0.62, 0.8, nz(wp / 4.3) * 0.7 + nz(wp / 1.3) * 0.3) * under;
  float forestDrift = smoothstep(0.35, 0.78, nz(wp / 11.0) * 0.6 + nz(wp / 2.8 + 0.27) * 0.4);
  vec2 forestTilt = vec2(nz(wp / 4.7 + 0.17), nz(wp / 4.7 + 0.63)) - 0.5;
  col *= 1.0 - under * (0.1 + 0.12 * n1) - well * 0.2;
  col = mix(col, col * vec3(0.78, 0.88, 1.04), under * (well * 0.55 + (1.0 - forestDrift) * 0.12));
  col *= 1.0 + under * (forestDrift - 0.5) * 0.08;
  surfN.xz += forestTilt * under * (0.8 + 0.55 * nearF);
}
if (nearF * under > 0.0) {
  float litter = smoothstep(0.78, 0.84, nz(wp / 0.41) * 0.6 + nz(wp / 1.7) * 0.4) * nearF * under;
  col = mix(col, vec3(0.17, 0.13, 0.09), litter * 0.55);
}
// building yards: trampled, greyer snow around houses
float yt = smoothstep(0.08, 0.45, yard + (n3 - 0.5) * 0.25) * off;
float village = uHiSquare.z > 0.0 ? 1.0 - smoothstep(180.0, 320.0, length(wp - uHiSquare.xy)) : 0.0;
// open snow: soft powder undulations and fine wind ripples
float open = off * (1.0 - fe) * (1.0 - yt) * (1.0 - village);
surfN.xz += off * (vec2(nz(wp / 5.0 + 0.31), nz(wp / 5.0 + 0.67)) - 0.5) * (0.7 + 0.5 * under) * (0.4 + 0.6 * nearF);
if (open * nearF > 0.0) {
  vec2 wd = normalize(vec2(0.8, 0.6) + (vec2(nz(wp / 37.0), nz(wp / 37.0 + 0.5)) - 0.5) * 0.8);
  float rp = dot(wp, wd) * 6.2832 / 0.33 + nz(wp / 3.0) * 2.5;
  float rip = sin(rp) * (1.0 - smoothstep(0.12, 0.35, fwidth(rp) / 6.2832)) * smoothstep(0.35, 0.6, nz(wp / 19.0));
  surfN.xz += wd * rip * 0.16 * open * nearF;
}
if (yt > 0.0) {
  float packed = smoothstep(0.35, 0.76, nz(wp / 3.6) * 0.6 + n3 * 0.4);
  float crust = smoothstep(0.58, 0.82, nz(wp / 0.62) * 0.7 + nz(wp / 2.1 + 0.4) * 0.3);
  vec3 yardCol = col * vec3(0.85, 0.87, 0.9) * (0.91 + 0.16 * nz(wp / 0.9));
  yardCol = mix(yardCol, yardCol * vec3(0.88, 0.95, 1.08), packed * 0.36);
  col = mix(col, yardCol * (0.97 + crust * 0.05), yt);
  vec2 yardTilt = (vec2(nz(wp / 5.8 + 0.13), nz(wp / 5.8 + 0.67)) - 0.5) * (0.2 + crust * 0.08) * nearF;
  surfN.xz = mix(surfN.xz, yardTilt, yt);
}
// ---- deep powder off-piste (tracks): long soft wind drifts lit by their slope, blue light in the hollows
float deepP = off * (1.0 - yt) * (1.0 - smoothstep(0.0, 0.3, fpath)) * (1.0 - smoothstep(0.1, 0.4, slope));
if (deepP > 0.0) {
  vec2 dq = vec2(dot(wp, vec2(0.8, 0.6)), dot(wp, vec2(-0.6, 0.8))) / vec2(13.0, 29.0);
  float D0 = nz(dq), Dx = nz(dq + vec2(0.04, 0.0)), Dz = nz(dq + vec2(0.0, 0.04));
  vec2 dg = vec2(Dx - D0, Dz - D0) / 0.04;
  // back to world axes (dq is rotated + scaled)
  vec2 gw = vec2(0.8, 0.6) * dg.x / 13.0 + vec2(-0.6, 0.8) * dg.y / 29.0;
  // drifts come and go: smooth wind-packed patches between rippled ones, so open snow doesn't tile
  float dAmp = 0.25 + 0.95 * smoothstep(0.3, 0.7, nz(wp / 173.0 + 0.21));
  surfN.xz -= gw * 2.2 * deepP * (0.5 + 0.5 * nearF) * dAmp;
  float hollow = 1.0 - smoothstep(0.3, 0.58, D0 * 0.8 + n1 * 0.2);
  col *= mix(vec3(1.0), vec3(0.86, 0.93, 1.07), hollow * deepP * 0.85);
  col *= 1.0 + 0.06 * smoothstep(0.55, 0.78, D0) * deepP;
}
// powder berm along piste edges
col *= 1.0 + 0.05 * berm * off;
if (berm * off > 0.0) surfN.xz += (vec2(nz(wp / 1.6), nz(wp / 1.6 + 0.4)) - 0.5) * 0.6 * berm * off;
// beyond a few hundred metres the photo takes over (forest texture, clearings)
col = mix(col, photo, smoothstep(450.0, 950.0, dist));
// ---- open fell top: wind-scoured snow, sastrugi, rime-covered rock, tundra specks
float top = smoothstep(${glslY(440)}, ${glslY(485)}, vWPos.y);
if (top > 0.0) {
  vec2 wd = vec2(0.8, 0.6);
  vec2 wq = vec2(-wd.y, wd.x);
  float ph = dot(wp, wq) * 1.6 + nz(wp / 14.0) * 9.0 + nz(wp / 3.0) * 2.5;
  float sas = cos(ph) * (1.0 - smoothstep(0.02, 0.06, fwidth(ph) / 6.2832));
  float drift = 0.5 + 0.5 * sas;
  float cross = sin(dot(wp, wd) * 0.42 + nz(wp / 21.0) * 5.0);
  float lee = smoothstep(0.15, 0.82, 1.0 - drift);
  surfN.xz += top * off * (wq * sas * 0.85 + wd * cross * 0.12);
  col *= mix(1.0, (0.92 + drift * 0.12 + cross * 0.012) * 1.015, top * off);
  col = mix(col, col * vec3(0.88, 0.95, 1.07), top * off * lee * 0.5);
  col = mix(col, col * vec3(0.9, 0.95, 1.04), top * 0.6);
  float rock = smoothstep(0.66, 0.74, nz(wp / 23.0) * 0.6 + n3 * 0.15 + nz(wp / 7.0) * 0.25 + slope * 0.9) * smoothstep(${glslY(468)}, ${glslY(500)}, vWPos.y) * off;
  col = mix(col, vec3(0.2, 0.19, 0.18) * (0.75 + 0.5 * n3), rock * 0.8);
  float speck = smoothstep(0.70, 0.78, nz(wp / 1.3) * 0.7 + nz(wp / 0.37) * 0.3) * smoothstep(0.5, 0.7, nz(wp / 31.0));
  col = mix(col, vec3(0.16, 0.13, 0.13), speck * top * off * 0.55 * (1.0 - rock));
}
// ---- groomed pistes
if (pcov > 0.0) {
  float th = atan(pdv.y, pdv.x) * 0.5;
  vec2 dir = vec2(cos(th), sin(th)), perp = vec2(-dir.y, dir.x);
  float a = dot(wp, perp), l = dot(wp, dir);
  col = mix(col, vec3(0.64, 0.665, 0.72) * dayTone * (0.95 + 0.08 * n2), pcov);
  surfN.xz *= 1.0 - pcov * 0.85;
  float mog = smoothstep(0.17, 0.3, slope) * smoothstep(0.55, 0.62, nz(wp / 97.0)) * pcov;
  // corduroy ridges, anti-aliased with screen derivatives
  float cph = a * 6.2832 / 0.07;
  float cord = sin(cph) * (1.0 - smoothstep(0.15, 0.45, fwidth(cph) / 6.2832)) * (1.0 - mog) * (1.0 - uPowder); // powder hides the corduroy
  float cph2 = a * 6.2832 / 0.29 + nz(vec2(l / 9.0, a / 2.0)) * 2.0;
  float cord2 = sin(cph2) * (1.0 - smoothstep(0.1, 0.35, fwidth(cph2) / 6.2832)) * (1.0 - mog) * (1.0 - uPowder);
  cord = cord * 0.75 + cord2 * 0.4;
  surfN.xz += perp * cord * 0.42 * pcov;
  col *= 1.0 - 0.04 * cord * pcov;
  float sf = fract(a / 4.6);
  float seam = 1.0 - smoothstep(0.03, 0.18, min(sf, 1.0 - sf) * 4.6);
  col *= 1.0 - seam * 0.07 * pcov * (1.0 - mog) * (1.0 - uPowder);
  col = mix(col, vec3(0.8, 0.82, 0.88) * mix(1.0, 1.12, uSunUp) * (0.96 + 0.06 * n2), pcov * uPowder * 0.7); // a fresh, untracked white
  // ski tracks and a snowboard trench, gently curving down the run
  float tr = 0.0, rim = 0.0, side = 0.0;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float s = a + 3.0 * sin(l / (11.0 + fk * 4.0) + fk * 2.3) + 1.1 * sin(l / 3.7 + fk * 1.7);
    float u = s / 5.5 + fk * 0.37;
    float on = step(0.5, hsh(vec2(floor(u), fk + floor(l / 45.0))));
    float d = abs(fract(u) - 0.5) * 5.5;
    float dd = k == 2 ? d : abs(d - 0.09);
    float w = k == 2 ? 0.14 : 0.045;
    float aa = 1.0 - smoothstep(0.03, 0.08, fwidth(s));
    tr = max(tr, on * (1.0 - smoothstep(w * 0.5, w, dd)) * aa);
    rim = max(rim, on * smoothstep(w * 0.7, w * 1.4, dd) * (1.0 - smoothstep(w * 1.4, w * 2.8, dd)) * aa);
    side = k == 2 ? side : side + on * aa * sign(fract(u) - 0.5) * sign(d - 0.09) * (1.0 - smoothstep(w, w * 2.6, dd)) * 0.5;
  }
  surfN.xz += perp * side * 0.6 * pcov;
  col *= 1.0 - tr * 0.2 * pcov;
  col = mix(col, col * vec3(0.9, 0.95, 1.04), tr * pcov * 0.6);
  col *= 1.0 + rim * 0.05 * pcov;
  // icy patches on steep sections
  float ice = smoothstep(0.6, 0.68, n2 * 0.55 + nz(wp / 17.0) * 0.45) * smoothstep(0.15, 0.28, slope) * pcov * (1.0 - mog);
  col = mix(col, vec3(0.5, 0.58, 0.68) * (0.9 + 0.2 * n3), ice * 0.55);
  // moguls on some steep runs
  vec2 q = vec2(l, a) / 3.3;
  vec2 b = vec2(cos(q.x * 6.2832 + sin(q.y * 2.0)), cos(q.y * 6.2832 + q.x));
  surfN.xz += (dir * b.x + perp * b.y) * 0.6 * mog;
  col *= 1.0 - 0.08 * mog * (b.x + b.y);
}
// ---- ploughed roads: packed, slightly brown snow with tyre tracks
if (rmask > 0.0) {
  col = mix(col, vec3(0.5, 0.48, 0.47) * (0.9 + 0.2 * n3), rmask * 0.85);
  float tyre = max(1.0 - smoothstep(0.0, 0.08, abs(road - 0.34)), 1.0 - smoothstep(0.0, 0.08, abs(road - 0.72)));
  tyre *= 0.55 + 0.45 * nz(wp / 1.7);
  col = mix(col, vec3(0.36, 0.32, 0.28), tyre * rmask * 0.55);
  surfN.xz *= 1.0 - rmask;
}
// ---- footpaths with footprints
float pm = smoothstep(0.0, 0.3, fpath) * (1.0 - rmask) * (1.0 - pcov);
if (pm > 0.0) {
  col = mix(col, col * vec3(0.92, 0.93, 0.96), pm * 0.6);
}
${HI_GROUND_F}// ---- frozen lakes
float polishedIce = 0.0;
vec2 iceGrain = vec2(0.0);
if (lake > 0.0) {
  col = mix(col, vec3(0.85, 0.89, 0.95) * (0.95 + 0.1 * n1), lake * 0.7);
  float ice = smoothstep(0.6, 0.66, nz(wp / 40.0) * 0.65 + nz(wp / 7.0) * 0.35);
  col = mix(col, vec3(0.26, 0.4, 0.55) * (0.85 + 0.3 * n3), ice * lake * 0.75);
  float cr = 1.0 - smoothstep(0.0, 0.025, abs(nz(wp / 3.1) - 0.5));
  vec3 iceLayer = mix(col, vec3(0.7, 0.82, 0.93), cr * ice * lake * 0.5);
  if (uHiDetail > 0.5 && dist < 240.0) {
    // Stretch the snow field along the wind. The coarse field keeps the exposed ice patchy,
    // with an intermediate band of white frost before the lake returns to its snow cover.
    vec2 wind = mat2(0.8, 0.6, -0.6, 0.8) * wp;
    float windSnow = nz(wind / vec2(16.0, 3.8));
    float exposure = nz(wind / vec2(77.0, 38.0)) * 0.64 + windSnow * 0.36;
    float exposed = smoothstep(0.535, 0.645, exposure);
    float frost = smoothstep(0.48, 0.565, exposure) * (1.0 - exposed);
    float detailFade = 1.0 - smoothstep(145.0, 240.0, dist);
    vec3 snowyIce = vec3(0.78, 0.84, 0.91) * (0.9 + 0.17 * windSnow);
    snowyIce = mix(snowyIce, vec3(0.91, 0.95, 0.99), frost * 0.55);
    vec3 blueIce = mix(vec3(0.115, 0.225, 0.32), vec3(0.30, 0.46, 0.58), n3);
    if (dist < 85.0) {
      // Soft subsurface veins are shorter and less regular than the distant contour lines.
      float veins = abs(nz(wind / vec2(6.5, 2.4) + (n1 - 0.5) * 0.52) - 0.5);
      float veinEdge = 1.0 - smoothstep(0.008, 0.03, veins);
      blueIce = mix(blueIce, vec3(0.54, 0.69, 0.80), veinEdge * (1.0 - smoothstep(26.0, 85.0, dist)) * 0.36);
    }
    iceLayer = mix(iceLayer, mix(snowyIce, blueIce, exposed), lake * detailFade);
    polishedIce = exposed * lake * detailFade;
    iceGrain = vec2(nz(wind / vec2(3.1, 0.72)) - 0.5, n3 - 0.5);
    ice = mix(ice, exposed, detailFade);
  }
  col = iceLayer;
  float s1 = wp.x * 0.6 + wp.y * 0.8 + 14.0 * sin(wp.x / 37.0) + 6.0 * sin(wp.y / 23.0);
  float d1 = abs(fract(s1 / 31.0) - 0.5) * 31.0;
  float tk = (1.0 - smoothstep(0.02, 0.06, abs(d1 - 0.25))) * step(0.5, hsh(vec2(floor(s1 / 31.0), 3.0))) * (1.0 - smoothstep(0.02, 0.06, fwidth(s1)));
  col *= 1.0 - tk * lake * 0.15 * (1.0 - ice);
  surfN.xz *= 1.0 - lake * 0.8;
}
// ---- distant forest: speckled darkening so far slopes read as dense snowy forest
float farF = smoothstep(300.0, 1100.0, dist);
if (fr * farF > 0.0) {
  float spk = nz(wp / 6.0) * 0.55 + hsh(floor(wp / 3.5)) * 0.45;
  col *= 1.0 - fr * farF * (1.0 - pcov) * (1.0 - rmask) * (0.18 + 0.4 * smoothstep(0.45, 0.85, spk)) * (1.0 - top * 0.4);
}
// ---- spring melt: the snow thins from the yards, the forest floor and the steep ground first; pistes hold longest
if (uBare > 0.0) {
  float mf = nz(wp / 19.0) * 0.5 + nz(wp / 5.3) * 0.3 + n3 * 0.2;
  float lead = under * 0.18 + yt * 0.14 + slope * 0.5 + smoothstep(0.0, 0.3, fpath) * 0.1 - pcov * 0.4 - top * 0.25;
  float need = uBare * 1.35 + lead - 0.35;
  float bareM = smoothstep(mf - 0.06, mf + 0.06, need) * (1.0 - lake) * (1.0 - rmask);
  float wet = smoothstep(mf - 0.2, mf + 0.02, need) * (1.0 - lake) * (1.0 - rmask);
  vec3 soil = mix(vec3(0.17, 0.13, 0.095), vec3(0.26, 0.22, 0.13), nz(wp / 1.7)) * (0.85 + 0.3 * n3);
  col = mix(col, col * vec3(0.8, 0.82, 0.84), wet * 0.6);
  col = mix(col, soil, bareM);
  surfN.xz *= 1.0 - bareM * 0.6;
}
diffuseColor.rgb = col;
`;

const NORMAL_F = `
normal = normalize(normal + mat3(viewMatrix) * vec3(surfN.x, 0.0, surfN.z) * 0.55 * (0.4 + 0.6 * uSnowDay));
`;

const EMISSIVE_F = `
vec2 glow2 = texture2D(uGlowMap, suv).rg;
float glow = max(glow2.r, glow2.g);
totalEmissiveRadiance += diffuseColor.rgb * villageLight(wp, uGlowStrength) * (1.0 - lake);
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.68, 0.36) * glow2.r * glow2.r * uGlowStrength;
totalEmissiveRadiance += diffuseColor.rgb * ${FLOOD_TINT_GLSL} * glow2.g * glow2.g * uFloodStrength * (1.0 - lake);
// Polished ice reflects the sky softly, with stronger reflection at grazing angles.
if (polishedIce > 0.001) {
  vec3 iceView = normalize(cameraPosition - vWPos);
  vec3 iceNormal = normalize(vec3(iceGrain.x * 0.10, 1.0, iceGrain.y * 0.08));
  vec3 reflected = reflect(-iceView, iceNormal);
  float grazing = 1.0 - clamp(dot(iceView, iceNormal), 0.0, 1.0);
  float fresnel = 0.075 + 0.42 * grazing * grazing * grazing;
  vec3 iceSky = mix(uIceHorizon, uIceZenith, smoothstep(0.03, 0.58, reflected.y));
  totalEmissiveRadiance += iceSky * polishedIce * fresnel;
#if NUM_DIR_LIGHTS > 0
  vec3 lightDir = transformDirectionByInverseViewMatrix(directionalLights[0].direction, viewMatrix);
  vec3 iceHalf = normalize(lightDir + iceView + vec3(0.0, 0.0001, 0.0));
  float highlight = pow(clamp(dot(iceNormal, iceHalf), 0.0, 1.0), 92.0);
  totalEmissiveRadiance += min(directionalLights[0].color, vec3(1.0)) * polishedIce * highlight * 0.30;
#endif
}
// snow scatters light into its own shade: a faint warm glow where the surface turns from the sun, sized by the
// direct light and only by day (uSnowDay), so the moon's light and flat low-sun ground are not lifted
if (uHiDetail > 0.5) {
#if NUM_DIR_LIGHTS > 0
  float snl = dot(normal, normalize(directionalLights[0].direction + mat3(viewMatrix) * styleSun));
  float scatter = smoothstep(-0.45, 0.0, snl) * (1.0 - smoothstep(0.0, 0.5, snl));
  totalEmissiveRadiance += diffuseColor.rgb * directionalLights[0].color * vec3(1.0, 0.9, 0.82) * scatter * uSnowDay * (1.0 - lake) * (1.0 - rmask) * (1.0 - fr * 0.6) * 0.2;
#endif
}
// Snow crystals: each cell holds one tiny mirror that flashes when its tilt lines up with the sun, or with a lamp
// overhead after dark. Cells grow with the pixel's footprint, so a glint stays about a pixel wide at any distance.
#if NUM_DIR_LIGHTS > 0
{
  float glintF = (1.0 - smoothstep(12.0, 55.0, dist)) * (1.0 - rmask) * (1.0 - lake) * (1.0 - smoothstep(0.3, 0.6, slope));
  vec2 pxX = dFdx(wp), pxY = dFdy(wp);
  float pxArea = pxX.x * pxY.y - pxX.y * pxY.x;
  float sunLit = smoothstep(0.0, 0.6, uSunUp) * smoothstep(0.4, 2.0, dot(directionalLights[0].color, vec3(0.333))) * smoothstep(0.0, 0.12, dot(normal, directionalLights[0].direction));
  float lampLit = glow * smoothstep(0.4, 1.1, uGlowStrength);
  if (glintF * (sunLit + lampLit) > 0.001 && abs(pxArea) > 1e-10) {
    vec3 sunL = transformDirectionByInverseViewMatrix(directionalLights[0].direction, viewMatrix);
    vec3 toEye = normalize(cameraPosition - vWPos);
    vec3 sunH = normalize(sunL + toEye), lampH = normalize(vec3(0.0, 1.0, 0.0) + toEye);
    float lod = max(0.0, log2(max(length(pxX), length(pxY)) * GLINT_SPACING_PX / GLINT_CELL_M));
    for (int k = 0; k < 2; k++) {
      float level = floor(lod) + float(k);
      float cell = GLINT_CELL_M * exp2(level);
      vec2 gp = mat2(0.8, 0.6, -0.6, 0.8) * wp / cell;
      vec4 rnd = hsh4(floor(gp) + level * 37.0);
      vec2 rel = (fract(gp) - 0.2 - 0.6 * rnd.xy) * mat2(0.8, 0.6, -0.6, 0.8) * cell;
      vec2 offPx = vec2(rel.x * pxY.y - rel.y * pxY.x, rel.y * pxX.x - rel.x * pxX.y) / pxArea;
      float dotF = 1.0 - smoothstep(0.35, 1.25, length(offPx));
      vec2 tilt = rnd.zw * 2.0 - 1.0;
      vec3 facet = normalize(vec3(tilt * (0.4 + 1.1 * tilt * tilt), 1.0).xzy);
      float flash = smoothstep(0.982, 0.997, dot(facet, sunH)) * sunLit + smoothstep(0.985, 0.998, dot(facet, lampH)) * lampLit;
      float share = k == 0 ? 1.0 - fract(lod) : fract(lod);
      totalEmissiveRadiance += mix(vec3(1.0, 0.97, 0.92), vec3(0.75, 0.9, 1.0), rnd.x) * dotF * flash * share * glintF * 1.4;
    }
  }
}
#endif
`;

/**
 * The surface discards the coarse ground under the detail mesh, but a graphics card works out its whole colour first.
 * Sunk this deep, no spot of it lies in front of the detail mesh, so it is never worked out. Only triangles discarded whole may sink.
 */
const SINK_M = 30;
const sinkUnderDetail = (quad: number): string =>
  `if (max(abs(transformed.x - uOff.x), abs(transformed.z - uOff.y)) < uDetailR - ${(DISCARD_EDGE + quad).toFixed(3)}) transformed.y -= ${SINK_M.toFixed(1)};`;

/** The aerial photo only shows from 450 m on. */
const FAR_MAP_F = "if (distance(vWPos.xz, cameraPosition.xz) > 449.0) diffuseColor *= texture2D(map, vMapUv);";

function terrainMaterial(
  texture: THREE.Texture,
  u: TerrainUniforms,
  detail: THREE.Texture,
  half: number,
  hf: Heightfield | null,
  heightTex: THREE.Texture | null,
  quad: number,
): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ map: texture });
  const isDetail = !!hf;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      ...u.villageLight,
      uGlowMap: u.uGlowMap,
      uGlowStrength: u.uGlowStrength,
      uFloodStrength: u.uFloodStrength,
      uSurf: u.uSurf,
      uLake: u.uLake,
      uIceHorizon: u.uIceHorizon,
      uIceZenith: u.uIceZenith,
      uForest: u.uForest,
      uForestGain: u.uForestGain,
      uYard: u.uYard,
      uOff: u.uOff,
      uDetailR: u.uDetailR,
      uHiDetail: u.uHiDetail,
      uSnowDay: u.uSnowDay,
      uSunUp: u.uSunUp,
      uHiSquare: u.uHiSquare,
      uPowder: wxPowderU,
      uBare: wxBareU,
      uDetail: { value: detail },
      uHalf: { value: half },
      uIsBase: { value: isDetail ? 0 : 1 },
    });
    let vs = shader.vertexShader.replace("#include <common>", "#include <common>\n" + COMMON_V);
    if (!isDetail) {
      vs = vs
        .replace("#include <common>", "#include <common>\nuniform vec2 uOff;\nuniform float uDetailR;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>\n${sinkUnderDetail(quad)}`)
        .replace("#include <project_vertex>", "#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normal;");
    } else {
      shader.uniforms.uHeight = { value: heightTex };
      shader.uniforms.uN = { value: hf!.n };
      shader.uniforms.uCell = { value: hf!.cell };
      vs = vs
        .replace(
          "#include <common>",
          `#include <common>
uniform sampler2D uHeight, uDetail, uSurf, uYard, uLake;
uniform vec2 uOff;
uniform float uN, uCell, uHalf, uDetailR;
${HEIGHT_GLSL}${SNOW_MICRO_GLSL}`,
        )
        .replace(
          "#include <uv_vertex>",
          `vec2 dW = position.xz + uOff;
vMapUv = vec2((dW.x + uHalf) / (2.0 * uHalf), 1.0 - (dW.y + uHalf) / (2.0 * uHalf));`,
        )
        .replace(
          "#include <beginnormal_vertex>",
          `float ec = uCell;
vec3 objectNormal = normalize(vec3(hBil(dW - vec2(ec, 0.0)) - hBil(dW + vec2(ec, 0.0)), 2.0 * ec, hBil(dW - vec2(0.0, ec)) - hBil(dW + vec2(0.0, ec))));`,
        )
        .replace(
          "#include <begin_vertex>",
          `float edgeD = max(abs(position.x), abs(position.z));
float morph = smoothstep(uDetailR - 24.0, uDetailR - 3.0, edgeD);
vec4 sRd = texture(uSurf, (dW + uHalf) / (2.0 * uHalf));
float micro = snowMicro(dW, sRd);
// the drawn road is a coarser mesh than this one: keep the ground under it from showing through
float underRoad = 0.15 * smoothstep(0.25, 0.5, sRd.b) * (1.0 - morph);
vec3 transformed = vec3(dW.x, mix(hBil(dW) + micro, hCoarse(dW), morph) - underRoad, dW.y);
vWN = objectNormal;`,
        )
        .replace("#include <project_vertex>", "#include <project_vertex>\nvWPos = transformed;");
    }
    shader.vertexShader = vs;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + COMMON_F)
      .replace("#include <map_fragment>", `${FAR_MAP_F}\n${artShader("snow", SURFACE_F)}`)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + artShader("snowNormal", NORMAL_F))
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + artShader("snowGlow", EMISSIVE_F));
  };
  mat.customProgramCacheKey = () => (isDetail ? "terrain-detail" : "terrain-base");
  artMaterial("ground", mat);
  return mat;
}

export function buildTerrain(
  hf: Heightfield,
  texture: THREE.Texture,
  step: number,
): { mesh: THREE.Mesh; detail: THREE.Mesh; uniforms: TerrainUniforms; heightTex: THREE.DataTexture; detailTex: THREE.DataTexture; cull: TileCull[] } {
  const n = hf.n;
  const m = Math.floor((n - 1) / step) + 1;
  const pos = new Float32Array(m * m * 3);
  const nor = new Float32Array(m * m * 3);
  const uv = new Float32Array(m * m * 2);
  const tmp = new THREE.Vector3();
  for (let r = 0; r < m; r++) {
    for (let c = 0; c < m; c++) {
      const gi = r * step,
        gj = c * step;
      const x = -hf.half + gj * hf.cell;
      const z = -hf.half + gi * hf.cell;
      const k = r * m + c;
      pos[k * 3] = x;
      pos[k * 3 + 1] = hf.h[gi * n + gj];
      pos[k * 3 + 2] = z;
      hf.normalAt(x, z, tmp);
      nor[k * 3] = tmp.x;
      nor[k * 3 + 1] = tmp.y;
      nor[k * 3 + 2] = tmp.z;
      uv[k * 2] = c / (m - 1);
      uv[k * 2 + 1] = 1 - r / (m - 1);
    }
  }
  const idx = new Uint32Array((m - 1) * (m - 1) * 6);
  let o = 0;
  for (let r = 0; r < m - 1; r++)
    for (let c = 0; c < m - 1; c++) {
      const a = r * m + c,
        b = a + 1,
        d = a + m,
        e = d + 1;
      idx[o++] = a;
      idx[o++] = d;
      idx[o++] = b;
      idx[o++] = b;
      idx[o++] = d;
      idx[o++] = e;
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();

  const hiDetailU = { value: hiDetail() ? 1 : 0 };
  const uniforms: TerrainUniforms = {
    villageLight: makeVillageLightUniforms(hiDetailU),
    uGlowMap: { value: null },
    uGlowStrength: { value: 1 },
    uFloodStrength: { value: 1 },
    uSurf: { value: null },
    uLake: { value: null },
    uIceHorizon: { value: new THREE.Color() },
    uIceZenith: { value: new THREE.Color() },
    uForest: { value: null },
    uForestGain: { value: 1 },
    uYard: { value: null },
    uOff: { value: new THREE.Vector2() },
    uDetailR: { value: 0 },
    uHiDetail: hiDetailU,
    uSnowDay: { value: 0 },
    uSunUp: { value: 0 },
    uHiSquare: { value: new THREE.Vector3() },
  };
  quality.onChange(() => (uniforms.uHiDetail.value = hiDetail() ? 1 : 0));
  const detailTex = makeDetailTexture();
  const mesh = new THREE.Mesh(geo, terrainMaterial(texture, uniforms, detailTex, hf.half, null, null, step * hf.cell));
  mesh.name = "terrain";
  mesh.renderOrder = GROUND_ORDER + 1;
  mesh.matrixAutoUpdate = false;

  const heightTex = new THREE.DataTexture(hf.h, n, n, THREE.RedFormat, THREE.FloatType);
  heightTex.minFilter = heightTex.magFilter = THREE.NearestFilter;
  heightTex.needsUpdate = true;
  const R = DETAIL_R;
  const dgeo = new THREE.PlaneGeometry(2 * R, 2 * R, 2 * R, 2 * R).rotateX(-Math.PI / 2);
  const dmat = terrainMaterial(texture, uniforms, detailTex, hf.half, hf, heightTex, 0);
  dmat.polygonOffset = true;
  dmat.polygonOffsetFactor = -1;
  dmat.polygonOffsetUnits = -2;
  const detail = new THREE.Mesh(dgeo, dmat);
  detail.name = "terrain-detail";
  detail.renderOrder = GROUND_ORDER;
  detail.frustumCulled = false;
  detail.matrixAutoUpdate = false;
  const cull: TileCull[] = [];
  if ((m - 1) % TILE_QUADS === 0) cull.push(new TileCull(geo, m, { tileQuads: TILE_QUADS }));
  cull.push(new TileCull(dgeo, 2 * R + 1, { tileQuads: DETAIL_TILE_QUADS, follow: true, nearExtra: DETAIL_TILE_NEAR }));
  return { mesh, detail, uniforms, heightTex, detailTex, cull };
}

/** After everything that stands on the ground and hides it, before the sky (1000): the ground is the costliest surface to colour. */
const GROUND_ORDER = 900;
export const DETAIL_R = 100;
const TILE_QUADS = 32;
const DETAIL_TILE_QUADS = 20;
const DETAIL_TILE_NEAR = 30;

export function updateTerrainDetail(u: TerrainUniforms, detail: THREE.Mesh, hf: Heightfield, camera: THREE.Camera): void {
  const p = camera.position;
  const above = p.y - hf.heightAt(p.x, p.z);
  const on = above < 120;
  detail.visible = on;
  u.uDetailR.value = on ? DETAIL_R : 0;
  u.uOff.value.set(Math.round(p.x), Math.round(p.z));
}
