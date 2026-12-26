import * as THREE from "three";
import { LOW_END } from "../ui/device";
import { OUTSIDE } from "../world/outside";

export type Surface = "none" | "wood" | "log" | "plaster" | "weave" | "wool";
type Axis = 0 | 1 | 2;

const SIZE = LOW_END ? 256 : 512;
const CHANNEL: Record<Surface, number> = { none: -1, wood: 0, log: 1, plaster: 2, weave: 3, wool: 3 };
const STRENGTH: Record<Surface, number> = { none: 0, wood: 0.62, log: 0.72, plaster: 0.13, weave: 0.55, wool: 0.26 };

export const BOARD = 0.225;
const BOARDS = 4;
export const PANEL = BOARD * BOARDS;
export const LOG_COURSE = 0.27;
/** metres one texture tile covers: along the grain, across it */
export const TILE: Record<Surface, readonly [number, number]> = {
  none: [1, 1],
  wood: [2.4, PANEL],
  log: [4.8, LOG_COURSE * 4],
  plaster: [3, 3],
  weave: [0.9, 0.6],
  wool: [0.45, 0.3],
};
export const UV_RANGE = 20;

const hsl = { h: 0, s: 0, l: 0 };
const probe = new THREE.Color();
/** Undeclared pieces get wood by their colour: browns between brick red and brass. */
export function surfaceOf(color: THREE.ColorRepresentation, longest: number): Surface {
  if (longest < 0.25) return "none";
  probe.set(color).getHSL(hsl, THREE.SRGBColorSpace);
  const hue = hsl.h * 360;
  return hue >= 14 && hue <= 38 && hsl.s >= 0.14 && hsl.s <= 0.72 && hsl.l < 0.8 ? "wood" : "none";
}

const fract = (v: number) => v - Math.floor(v);
const scatter = (x: number, y: number, z: number) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);

const p = [0, 0, 0];

export interface Finish {
  surface?: Surface;
  grain?: Axis;
  sheen?: number;
}

export interface SurfaceAttributes {
  grain: THREE.BufferAttribute;
  surf: THREE.BufferAttribute;
}

/** `size` and `centre` are the piece's own metres, so the grain follows it when the prop is turned. */
export function surfaceAttributes(
  base: THREE.BufferGeometry,
  size: readonly [number, number, number],
  centre: readonly [number, number, number],
  color: THREE.ColorRepresentation,
  finish: Finish,
): SurfaceAttributes {
  const pos = base.getAttribute("position");
  const nor = base.getAttribute("normal");
  const n = pos.count;
  const grain = new Int16Array(n * 4);
  const surf = new Uint8Array(n * 4);
  const surface = finish.surface ?? surfaceOf(color, Math.max(...size));
  const sheen = Math.round((finish.sheen ?? 0) * 32767);
  if (sheen) for (let i = 0; i < n; i++) grain[i * 4 + 2] = sheen;
  if (surface !== "none") {
    const along = finish.grain ?? (size.indexOf(Math.max(...size)) as Axis);
    const [tu, tv] = TILE[surface];
    const fixed = surface === "log" || surface === "plaster";
    const shift = fixed ? 0 : scatter(centre[0], centre[1], centre[2]);
    const board = Math.floor(shift * 97) % BOARDS;
    const channel = CHANNEL[surface];
    const strength = Math.round(STRENGTH[surface] * 255);
    for (let i = 0; i < n; i++) {
      p[0] = pos.getX(i) * size[0];
      p[1] = pos.getY(i) * size[1];
      p[2] = pos.getZ(i) * size[2];
      const nx = Math.abs(nor.getX(i));
      const ny = Math.abs(nor.getY(i));
      const nz = Math.abs(nor.getZ(i));
      const normal: Axis = nx >= ny && nx >= nz ? 0 : ny >= nz ? 1 : 2;
      let a = along;
      let b = (3 - normal - along) as Axis;
      if (normal === along) {
        a = ((along + 1) % 3) as Axis;
        b = ((along + 2) % 3) as Axis;
        if (surface === "log" && b !== 1) [a, b] = [b, a];
      }
      let u: number;
      let v: number;
      if (fixed) {
        u = (p[a] + centre[a]) / tu - Math.round(centre[a] / tu);
        v = (p[b] + centre[b]) / tv - Math.round(centre[b] / tv);
      } else if (surface === "weave" || surface === "wool") {
        u = p[b] / tu + shift;
        v = p[a] / tv;
      } else {
        u = p[a] / tu + shift;
        v = size[b] <= BOARD ? ((board + 0.5) * BOARD + p[b]) / tv : (board * BOARD + p[b] + size[b] / 2) / tv;
      }
      grain[i * 4] = THREE.MathUtils.clamp(Math.round((u / UV_RANGE) * 32767), -32767, 32767);
      grain[i * 4 + 1] = THREE.MathUtils.clamp(Math.round((v / UV_RANGE) * 32767), -32767, 32767);
      surf[i * 4 + channel] = strength;
    }
  }
  return { grain: new THREE.BufferAttribute(grain, 4, true), surf: new THREE.BufferAttribute(surf, 4, true) };
}

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647 - 58);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise that repeats after `px` by `py` cells, for u and v in 0..1. */
function noise(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px;
  const y = v * py;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  let fx = x - x0;
  let fy = y - y0;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const xa = ((x0 % px) + px) % px;
  const ya = ((y0 % py) + py) % py;
  const xb = (xa + 1) % px;
  const yb = (ya + 1) % py;
  const top = hash(xa, ya, seed) * (1 - fx) + hash(xb, ya, seed) * fx;
  return top * (1 - fy) + (hash(xa, yb, seed) * (1 - fx) + hash(xb, yb, seed) * fx) * fy;
}

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
const wrapped = (d: number) => d - Math.round(d);

interface Knot {
  u: number;
  y: number;
  r: number;
}
// A pine grows its branches in one ring a year, so knots stand in groups with clear wood between.
const KNOTS: readonly (readonly Knot[])[] = [
  [
    { u: 0.12, y: 0.07, r: 0.017 },
    { u: 0.145, y: 0.165, r: 0.011 },
    { u: 0.61, y: 0.12, r: 0.02 },
  ],
  [{ u: 0.38, y: 0.15, r: 0.014 }],
  [
    { u: 0.27, y: 0.055, r: 0.012 },
    { u: 0.8, y: 0.16, r: 0.018 },
    { u: 0.83, y: 0.08, r: 0.01 },
  ],
  [{ u: 0.52, y: 0.075, r: 0.016 }],
];

function pine(u: number, v: number): number {
  const across = v * PANEL;
  const k = Math.min(BOARDS - 1, Math.floor(across / BOARD));
  const y = across - k * BOARD;
  const heart = BOARD * (0.32 + 0.36 * hash(k, 3, 5));
  const wander = (noise(u, v, 3, 4, 11 + k) - 0.5) * 0.05 + (noise(u, v, 11, 12, 21 + k) - 0.5) * 0.012;
  let rings = Math.abs(y - heart + wander) * 46 + noise(u, 0.5, 2, 1, 31 + k) * 5;
  let knot = 0;
  for (const c of KNOTS[k]) {
    const du = (wrapped(u - c.u) * TILE.wood[0]) / 1.5;
    const dy = y - c.y;
    const d = Math.hypot(du, dy) / c.r;
    if (d > 7) continue;
    rings += 1.6 * Math.exp(-d * d * 0.16);
    knot = Math.max(knot, (1 - smooth(0.8, 1.25, d)) * (0.75 + 0.25 * Math.cos(d * 9)));
  }
  const s = fract(rings);
  const late = smooth(0.25, 0.9, s) * (1 - smooth(0.92, 1, s));
  const fibre = noise(u, v, 24, 256, 41) - 0.5;
  const seam = 1 - smooth(0.001, 0.0045, Math.min(y, BOARD - y));
  const tone = (hash(k, 9, 2) - 0.5) * 0.16;
  return 0.6 + tone - late * 0.26 + fibre * 0.16 - knot * 0.5 - seam * 0.55;
}

function deadPine(u: number, v: number): number {
  const course = Math.min(3, Math.floor(v * 4));
  const t = v * 4 - course;
  const round = Math.sin(Math.PI * t);
  const lit = 0.32 + 0.42 * Math.sqrt(round) + (t - 0.5) * 0.2;
  let crack = 0;
  for (let i = 0; i < 3; i++) {
    const start = hash(course, i, 71);
    const length = i === 0 ? 0.42 : 0.16 + 0.12 * hash(course, i, 72);
    const du = fract(u - start) / length;
    if (du >= 1) continue;
    const line = 0.25 + 0.5 * hash(course, i, 73) + (du - 0.5) * 0.16 + (noise(u, v, 40, 4, 74 + i) - 0.5) * 0.05;
    const half = (i === 0 ? 0.03 : 0.016) * Math.sin(Math.PI * du) ** 0.6;
    crack = Math.max(crack, 1 - smooth(half * 0.5, half + 0.012, Math.abs(t - line)));
  }
  const streak = (noise(u, v, 14, 96, 81) - 0.5) * 0.2 + (noise(u, v, 5, 20, 82) - 0.5) * 0.14;
  return lit + streak - crack * 0.42;
}

function limePlaster(u: number, v: number): number {
  const bend = noise(u, v, 5, 5, 91);
  const trowel = noise(u + bend * 0.1, v + bend * 0.16, 9, 26, 92) - 0.5;
  const cloud = noise(u, v, 3, 3, 93) - 0.5;
  const grit = noise(u, v, 170, 170, 94) - 0.5;
  return 0.5 + trowel * 0.5 + cloud * 0.2 + grit * 0.4;
}

const WEFTS = 40;
const WARPS = 24;
function ragWeave(u: number, v: number): number {
  const row = Math.floor(v * WEFTS);
  const t = v * WEFTS - row;
  const across = u * WARPS + (row & 1) * 0.5;
  const bead = Math.sin(Math.PI * t) * (0.55 + 0.45 * Math.abs(Math.sin(Math.PI * across)));
  const rag = hash(row, 0, 101) * 0.3 + noise(u, (row + 0.5) / WEFTS, 7, WEFTS, 102) * 0.35;
  return bead * 0.5 + rag;
}

const CHANNELS = [pine, deadPine, limePlaster, ragWeave];

interface Painting {
  size: number;
  pixels: Uint8Array;
  plane: Float32Array;
  channel: number;
  row: number;
  sum: number;
}
const blank = (size: number): Painting => ({
  size,
  pixels: new Uint8Array(size * size * 4),
  plane: new Float32Array(size * size),
  channel: 0,
  row: 0,
  sum: 0,
});

/** Paints one row; false while there are more. */
function paintRow(p: Painting): boolean {
  if (p.channel >= CHANNELS.length) return true;
  const { size, plane, pixels, channel } = p;
  const draw = CHANNELS[channel];
  const v = (p.row + 0.5) / size;
  for (let x = 0, i = p.row * size; x < size; x++, i++) p.sum += plane[i] = draw((x + 0.5) / size, v);
  if (++p.row < size) return false;
  // The average is mid-grey, so a far wall fades to the colour it had without the texture.
  const lift = 0.5 - p.sum / plane.length;
  for (let i = 0; i < plane.length; i++) pixels[i * 4 + channel] = Math.round(THREE.MathUtils.clamp(plane[i] + lift, 0, 1) * 255);
  p.channel++;
  p.row = p.sum = 0;
  return p.channel >= CHANNELS.length;
}

export function surfacePixels(size: number): Uint8Array {
  const p = blank(size);
  while (!paintRow(p));
  return p.pixels;
}

let shared: Painting | null = null;
let texture: THREE.DataTexture | null = null;
/** An idle job, so the first door opens without waiting for the texture. */
export const prepareSurfaces = (): boolean => !!texture || paintRow((shared ??= blank(SIZE)));

function surfaceTexture(): THREE.DataTexture {
  if (texture) return texture;
  while (!prepareSurfaces());
  const t = new THREE.DataTexture(shared!.pixels, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  shared = null;
  texture = t;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** The picture of a room is graded darker than one of the village: with this a yard's snow comes out as light as the snow in the street. */
const YARD_GAIN = "1.65";

export function surfaceMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.name = "interior-surfaces";
  const map = { value: surfaceTexture() };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSurfaces = map;
    sh.uniforms.uDaylight = { value: OUTSIDE.snow };
    sh.uniforms.uDay = OUTSIDE.day;
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec4 aGrain;
attribute vec4 aSurf;
varying vec4 vGrain;
varying vec4 vSurf;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vGrain = vec4(aGrain.xy * ${UV_RANGE.toFixed(1)}, aGrain.zw);
vSurf = aSurf;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform sampler2D uSurfaces;
uniform vec3 uDaylight;
uniform float uDay;
varying vec4 vGrain;
varying vec4 vSurf;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
float relief = dot(texture2D(uSurfaces, vGrain.xy) - 0.5, vSurf) * 2.0;
diffuseColor.rgb *= max(1.0 + relief * vec3(0.86, 1.0, 1.12), 0.0);`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
if (vGrain.w > 0.0) {
  float open = vGrain.w * uDay;
  vec3 facing = inverseTransformDirection(geometryNormal, viewMatrix);
  float skyward = 0.64 + 0.36 * smoothstep(-0.2, 0.8, facing.y) + 0.07 * facing.x;
  reflectedLight.directDiffuse *= 1.0 - open;
  reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, diffuseColor.rgb * uDaylight * (${YARD_GAIN} * skyward), open);
}
#if NUM_POINT_LIGHTS > 0
if (vGrain.z > 0.0) {
  vec3 bounced = reflect(-geometryViewDir, geometryNormal);
  vec3 lampSheen = vec3(0.0);
  #pragma unroll_loop_start
  for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
    getPointLightInfo(pointLights[i], geometryPosition, directLight);
    lampSheen += directLight.color * pow(max(dot(bounced, directLight.direction), 0.0), 26.0);
  }
  #pragma unroll_loop_end
  float glancing = 1.0 - max(dot(geometryViewDir, geometryNormal), 0.0);
  reflectedLight.directDiffuse += lampSheen * vGrain.z * (0.25 + 0.75 * glancing * glancing) * max(1.0 + relief, 0.0);
}
#endif`,
      );
  };
  return m;
}
