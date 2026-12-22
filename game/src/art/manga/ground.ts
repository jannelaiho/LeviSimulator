import * as THREE from "three";
import { fellY } from "../../world/fell";
import type { ArtMaterials } from "../hooks";
import { INK_PASS } from "./page";

/** 1 while the page is printed on the night paper. */
export const INK_NIGHT = { value: 0 };

// The ground inks itself: every mark is fixed to the snow in metres, so it stays put when the camera moves.
// It hands the ink pass finished ink: alpha 0.35 means "already inked", green is bare paper. Blue is the mark alone, which is
// what is left of the ink where a pool of light lowers the alpha. It stays below 1, so that nothing white is taken for a mark.
const LIB = `
uniform float uInkNight;
vec2 mgX, mgY;
void mgInit(vec2 wp) { mgX = dFdx(wp); mgY = dFdy(wp); }
float mgPx(vec2 d) { return length(vec2(dot(mgX, d), dot(mgY, d))); }
float mgPx1(float c) { return max(length(vec2(dFdx(c), dFdy(c))), 1e-5); }
// a brush running dry along its stroke; the strokes double in size with every doubling of distance
float mgDry(float along, float across, float pl, float pa, float thick, float cov) {
  // each patch changes size at its own distance, so no ring of changing strokes runs ahead of the camera
  float k = max(0.0, log2(max(pa * 5.0, pl * 0.8) / thick) + 3.0 * (mgS(vec2(along / 240.0, across / 90.0)) - 0.5));
  float k0 = floor(k), f = smoothstep(0.2, 0.8, k - k0);
  float s = thick * exp2(k0);
  float a = mgN(vec2(along / (s * 190.0), across / (s * 8.0)));
  float b = f > 0.0 ? mgN(vec2(along / (s * 380.0), across / (s * 16.0))) : a;
  float n = 0.5 + (mix(a, b, f) - 0.5) / sqrt(f * f + (1.0 - f) * (1.0 - f));
  float w = clamp(0.7 * mgPx1(n), 0.001, 0.03);
  if (cov <= 0.01) return 0.0;
  if (cov >= 0.99) return 1.0;
  return smoothstep(-w, w, 0.5 + 0.44 * (cov - 0.5) - n);
}
float mgBrush(vec2 wp, vec2 d, float thick, float cov) {
  vec2 q = vec2(-d.y, d.x);
  return mgDry(dot(wp, d), dot(wp, q), mgPx(d), mgPx(q), thick, cov);
}
float mgLine(float c, float w, float px) {
  float h = max(w, 1.4 * px) * 0.5;
  return 1.0 - smoothstep(h - 0.5 * px, h + 0.5 * px, abs(c));
}
// broken parallel lines; every second one thins out as they crowd together
float mgComb(float a, float l, float s0, float px, float on) {
  float k = max(0.0, log2(px * 11.0 / s0));
  float s = s0 * exp2(floor(k));
  float id = floor(a / s + 0.5);
  float keep = mod(id, 2.0) > 0.5 ? 1.0 - fract(k) : 1.0;
  float gate = smoothstep(-0.02, 0.02, 0.5 + 0.44 * (on * keep - 0.5) - mgN(vec2(l / 60.0, id * s * 0.377)));
  return mgLine(a - id * s, 0.02, px) * gate;
}
float mgSolid, mgCov, mgPlain = 0.0;
// light level: x is shade to sun, y is lamplight
vec2 mgLight(float a) { return a < 0.35 ? vec2(1.0, 1.0 - a / 0.3) : vec2((a - 0.4) / 0.6, 0.0); }
void mgShade(vec2 light, float day, float night) {
  float w = clamp(0.7 * fwidth(light.x), 0.0005, 0.02);
  mgSolid = uInkNight > 0.5 ? 0.0 : 1.0 - smoothstep(0.06 - w, 0.06 + w, light.x);
  mgCov = uInkNight > 0.5 ? night * (1.0 - smoothstep(0.05, 0.5, light.y)) : day * smoothstep(0.42, 0.12, light.x);
}
// marks are ink on paper, and paper on ink
float mgMix(float shade, float mark) {
  float dark = uInkNight > 0.5 ? smoothstep(0.35, 0.5, mgCov) : mgSolid;
  shade = max(shade, mgSolid);
  mark = mgPlain = smoothstep(0.3, 0.7, mark);
  return mix(max(shade, mark), shade * (1.0 - mark), dark);
}
vec4 mgOut(float ink) { return vec4(1.0, 1.0 - ink, 0.8 * mgPlain, 0.35); }
`;

const DETAIL_NOISE = "float mgN(vec2 p) { return textureLod(uDetail, p, 1.0).r; }\nfloat mgS(vec2 p) { return textureLod(uDetail, p, 4.0).r; }\n";
const HASH_NOISE = `
float mgH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float mgN(vec2 p) {
  p *= 8.0;
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return 0.5 + 0.6 * (mix(mix(mgH(i), mgH(i + vec2(1.0, 0.0)), f.x), mix(mgH(i + vec2(0.0, 1.0)), mgH(i + vec2(1.0)), f.x), f.y) - 0.5);
}
float mgS(vec2 p) { return mgN(p); }
`;

const TERRAIN_INK = `
if (uIsBase > 0.5 && uDetailR > 0.0 && max(abs(vWPos.x - uOff.x), abs(vWPos.z - uOff.y)) < uDetailR - 1.5) discard;
vec2 wp = vWPos.xz;
vec2 suv = (wp + uHalf) / (2.0 * uHalf);
mgInit(wp);
vec4 sm = texture2D(uSurf, suv);
vec2 pdv = sm.rg * 2.0 - 1.0;
float n1 = nz(wp / 9.0), n3 = nz(wp / 2.3);
float dist = length(wp - cameraPosition.xz);
float plen = length(pdv);
float pEdge = plen + (n3 - 0.5) * 0.08 + (n1 - 0.5) * 0.16;
float pcov = smoothstep(0.5, 0.58, pEdge);
float lake = smoothstep(0.3, 0.7, texture2D(uLake, suv).r);
float rmask = smoothstep(0.0, 0.14, sm.b) * (1.0 - lake);
float slope = 1.0 - clamp(vWN.y, 0.0, 1.0);
float fr = clamp(texture2D(uForest, suv).r * uForestGain, 0.0, 1.0);
float yard = texture2D(uYard, suv).r;
float off = (1.0 - pcov) * (1.0 - rmask) * (1.0 - lake);
vec3 surfN = vec3(0.0);
vec2 mgDir = vec2(0.8, 0.6);
float mgThick = 0.05, mgDay = 0.44, mgNight = 0.64, mgMark = 0.0, mgTone = 0.0;
// wind drifts: a stroke only on the lee side of each, so they read as crescents
float open = off * (1.0 - smoothstep(0.25, 0.45, fr)) * (1.0 - smoothstep(0.08, 0.4, yard)) * (1.0 - smoothstep(0.0, 0.3, sm.a));
float dFade = open * (1.0 - smoothstep(70.0, 170.0, dist));
if (dFade > 0.0) {
  vec2 dq = vec2(dot(wp, vec2(0.8, 0.6)) / 90.0, dot(wp, vec2(-0.6, 0.8)) / 190.0);
  float D0 = textureLod(uDetail, dq, 3.0).r;
  vec2 dg = vec2(textureLod(uDetail, dq + vec2(0.01, 0.0), 3.0).r - D0, textureLod(uDetail, dq + vec2(0.0, 0.01), 3.0).r - D0) / 0.01;
  vec2 gw = vec2(0.8, 0.6) * dg.x / 90.0 + vec2(-0.6, 0.8) * dg.y / 190.0;
  float gl = max(length(gw), 1e-5);
  float lee = smoothstep(0.35, 0.95, dot(gw / gl, vec2(0.8, 0.6))) * dFade * smoothstep(0.42, 0.6, nz(wp / 173.0 + 0.21));
  if (lee > 0.05) mgMark = mgLine((D0 - 0.52) / gl, 0.3 * lee * (0.4 + n3), mgPx(gw / gl)) * smoothstep(0.05, 0.15, lee);
}
// tree litter up close; far forest is a black shape
if (fr > 0.2) {
  float fe = smoothstep(0.3, 0.4, fr + (nz(wp / 7.0) - 0.5) * 0.3) * off;
  float litter = smoothstep(0.79, 0.81, nz(wp / 0.41) * 0.6 + nz(wp / 1.7) * 0.4) * (1.0 - smoothstep(14.0, 40.0, dist));
  mgMark = max(mgMark, litter * fe);
  mgTone = max(mgTone, fe * smoothstep(350.0, 900.0, dist) * 0.85);
}
// trodden snow round houses and on the square: a boot dent here and there
float trod = max(smoothstep(0.08, 0.45, yard), uHiSquare.z > 0.0 ? 1.0 - smoothstep(0.6, 1.0, length(wp - uHiSquare.xy) / uHiSquare.z) : 0.0) * off * (1.0 - smoothstep(16.0, 34.0, dist));
if (trod > 0.0) {
  vec2 fq = wp / 0.76, fc = floor(fq);
  float fa = hsh(fc + 5.3) * 6.2832;
  vec2 fd = mat2(cos(fa), sin(fa), -sin(fa), cos(fa)) * (fract(fq) - 0.5 - (vec2(hsh(fc + 3.1), hsh(fc + 7.7)) - 0.5) * 0.4);
  float on = step(0.86, hsh(fc + 17.0) * 0.6 + nz(wp / 13.0) * 0.55 * trod);
  mgMark = max(mgMark, on * (1.0 - smoothstep(0.85, 1.0, length(fd / vec2(0.07, 0.17)))));
}
// open fell: bare rock is black
float top = smoothstep(${fellY(468).toFixed(1)}, ${fellY(500).toFixed(1)}, vWPos.y);
if (top > 0.0) {
  float rock = smoothstep(0.69, 0.71, nz(wp / 23.0) * 0.6 + n3 * 0.15 + nz(wp / 7.0) * 0.25 + slope * 0.9);
  mgMark = max(mgMark, rock * top * off);
}
// groomed pistes: the groomer's seams and combed lines, ruled in straight bundles that turn with the run
if (pcov > 0.0) {
  float th = floor(atan(pdv.y, pdv.x) * 0.5 / 0.19635 + 0.5 + (n1 - 0.5) * 0.5) * 0.19635;
  vec2 dir = vec2(cos(th), sin(th)), perp = vec2(-dir.y, dir.x);
  float a = dot(wp, perp), l = dot(wp, dir), pa = mgPx(perp);
  float sd = (fract(a / 4.6) - 0.5) * 4.6;
  float seam = mgLine(sd, 0.1 * nz(vec2(l / 23.0, floor(a / 4.6) * 0.37)), pa) * step(0.4, nz(vec2(l / 71.0, floor(a / 4.6) * 0.73)));
  seam *= 1.0 - smoothstep(0.3, 0.6, pa);
  float comb = mgComb(a, l, 0.3, pa, 0.3) * (1.0 - smoothstep(60.0, 130.0, dist));
  float mog = smoothstep(0.17, 0.3, slope) * smoothstep(0.55, 0.62, nz(wp / 97.0)) * pcov;
  vec2 q = vec2(l, a) / 3.3;
  surfN.xz += (dir * cos(q.x * 6.2832 + sin(q.y * 2.0)) + perp * cos(q.y * 6.2832 + q.x)) * 0.6 * mog;
  mgMark = mix(mgMark, max(seam, comb) * (1.0 - mog) * (1.0 - uPowder), step(0.5, pcov));
  mgDir = pcov > 0.5 ? dir : mgDir;
  mgDay = mix(mgDay, 0.26, pcov);
  mgNight = mix(mgNight, 0.42, pcov);
}
float eg = plen + (n1 - 0.5) * 0.16 - 0.54;
mgMark = max(mgMark, mgLine(eg, 0.06 * n1, mgPx1(eg)) * step(0.42, nz(wp / 71.0)) * (1.0 - smoothstep(150.0, 400.0, dist)) * (1.0 - rmask));
// roads the ribbons no longer reach
mgMark = max(mgMark, step(0.5, rmask) * step(2900.0, dist));
if (lake > 0.0) {
  vec2 wind = mat2(0.8, 0.6, -0.6, 0.8) * wp;
  float bareIce = smoothstep(0.52, 0.66, nz(wind / vec2(77.0, 38.0)) * 0.64 + nz(wind / vec2(16.0, 3.8)) * 0.36);
  mgTone = max(mgTone, bareIce * lake * 0.8);
  float cr = nz(wp / 41.0) - 0.5;
  mgMark = max(mgMark, mgLine(cr, 0.004, mgPx1(cr)) * lake * (1.0 - smoothstep(60.0, 160.0, dist)));
}
if (uBare > 0.0) {
  float mf = nz(wp / 19.0) * 0.5 + nz(wp / 5.3) * 0.3 + n3 * 0.2;
  float need = uBare * 1.35 + slope * 0.5 - pcov * 0.4 - top * 0.25 - 0.35;
  mgTone = max(mgTone, 0.75 * smoothstep(mf - 0.03, mf + 0.03, need) * (1.0 - lake) * (1.0 - rmask));
}
diffuseColor.rgb = vec3(0.56, 0.58, 0.635);
`;

const TERRAIN_INK_LIGHT = `
vec2 glow2 = texture2D(uGlowMap, suv).rg;
float mgLamp = dot(villageLight(wp, uGlowStrength), vec3(0.4)) + (glow2.r * glow2.r + glow2.g * glow2.g) * uGlowStrength;
`;

const TERRAIN_INK_OUT = `
vec2 mgL = mgLight(gl_FragColor.a);
mgShade(vec2(mgL.x, max(mgL.y, mgLamp)), mgDay, mgNight);
gl_FragColor = mgOut(mgMix(mgBrush(wp, mgDir, mgThick, max(mgCov, mgTone)), mgMark));
`;

const ROAD_INK = `
float u = vR.x, v = vR.y, hw = vR.w;
int kind = int(vR.z + 0.5);
vec2 wp = vRW.xz;
mgInit(wp);
vec2 perp = vec2(-vDir.y, vDir.x);
float n3 = nz(wp / 2.3), nf = nz(wp / 0.6);
float ax = u * hw, gro = 0.0;
float pa = mgPx1(ax), pv = mgPx1(v);
float mgMark = 0.0, mgNight = 0.0;
vec2 mgDir = vDir;
if (kind <= 2) {
  vec4 sw = uStreetBox.w > 0.5 ? texture2D(uStreetWear, clamp((wp - uStreetBox.xy) * uStreetBox.z, 0.0, 1.0)) : vec4(0.0);
  float fresh = uStreetWx.y;
  float wear = (kind == 0 ? 0.92 : kind == 1 ? 0.74 : 0.5) * (1.0 - 0.6 * fresh);
  float lane = kind == 2 ? 0.0 : hw * 0.47;
  float d = 9.0;
  for (int s = 0; s < 2; s++) {
    float side = float(s) * 2.0 - 1.0;
    d = min(d, abs(abs(ax - side * lane - sin(v / 23.0 + float(s) * 2.0) * 0.15) - 0.82));
  }
  float rut = mgLine(d, 0.42 * (0.35 + nz(vec2(v / 37.0, floor(u * 2.0) * 0.31))), pa);
  // tyre ruts, until they are too close together to tell apart: then one dark road
  float far = smoothstep(0.14, 0.3, pa);
  float band = mix(rut, 1.0 - smoothstep(0.66, 0.74, abs(u)), far);
  mgMark = band * mgDry(v, ax, pv, pa, 0.05, wear + sw.r * 0.1);
  // worn through at junctions and where cars brake
  mgMark = max(mgMark, mgDry(v, ax, pv, pa, 0.07, sw.r * 0.3 * (1.0 - fresh) * (1.0 - smoothstep(0.7, 0.9, abs(u)))));
  float zebra = smoothstep(0.26, 0.34, sw.g) * (1.0 - smoothstep(0.86, 0.94, abs(u)));
  if (zebra > 0.0 && kind <= 1) mgMark = mix(mgMark, smoothstep(0.25 - pa, 0.25 + pa, abs(fract(ax) - 0.5)) * mgDry(v, ax, pv, pa, 0.05, 0.93), step(0.5, zebra));
  float shut = 1.0 - smoothstep(0.1, 0.6, (vR.z - float(kind)) * 2.0);
  float edge = mgLine(abs(ax) - hw + 0.3 + (nf - 0.5) * 0.12, 0.14 * n3, pa) * step(0.42, nz(vec2(v / 43.0, sign(u) * 0.3)));
  mgMark = max(mgMark, edge * shut * (1.0 - far));
} else if (kind == 3) {
  if (abs(u) + (nf - 0.5) * 0.3 > 0.85) discard;
  float near = 1.0 - smoothstep(0.02, 0.045, pv);
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    float lx = (hsh(vec2(floor(v / 9.0 + fk * 0.5), fk)) - 0.5) * max(hw - 0.4, 0.1);
    float st = (v + fk * 0.31) / 0.68;
    float side = mod(floor(st), 2.0) * 2.0 - 1.0;
    float q = length(vec2((ax - lx - side * 0.11) / 0.06, (fract(st) - 0.5) * 0.68 / 0.14));
    mgMark = max(mgMark, (1.0 - smoothstep(0.85, 1.05, q)) * near);
  }
  mgMark = max(mgMark, mgDry(v, ax, pv, pa, 0.05, 0.22 * (1.0 - near)));
  mgNight = 0.12;
} else if (kind == 4) {
  if (abs(ax) > 0.66 + (nf - 0.5) * 0.1) discard;
  float rib = smoothstep(0.24 - pv * 2.0, 0.24 + pv * 2.0, abs(fract(v / 0.24) - 0.5)) * (1.0 - smoothstep(0.03, 0.06, pv));
  mgMark = max(step(abs(ax), 0.22) * rib, mgLine(abs(ax) - 0.55, 0.06, pa) * step(0.35, nz(vec2(v / 31.0, 0.3))));
  mgNight = 0.12;
} else {
  float bl = mgLine(1.32 - abs(v), 0.09, pv) * step(0.1, u) * step(u, 0.9);
  float tm = mgLine(abs(v) - 0.8, 0.2, pv) * step(u, 0.8) * mgDry(ax, v, pa, pv, 0.05, 0.4);
  mgMark = max(bl, tm);
}
diffuseColor = vec4(0.5, 0.49, 0.48, 1.0);
`;

const ROAD_INK_LIGHT = `
{
  float gl = texture2D(uGlowMap, (vRW.xz + uHalf) / (2.0 * uHalf)).r;
  totalEmissiveRadiance += diffuseColor.rgb * (villageLight(vRW.xz, uGlowStrength) + vec3(1.0, 0.68, 0.36) * gl * gl * uGlowStrength);
}
`;

const RIBBON_INK_OUT = `
vec2 mgL = mgLight(gl_FragColor.a);
mgShade(mgL, 0.35, mgNight);
gl_FragColor = mgOut(mgMix(mgBrush(wp, mgDir, 0.05, mgCov), mgMark));
`;

const XC_INK = `
float u = vX.x, v = vX.y, hw = vX.z, uc = vX.w;
vec2 wp = vXW.xz;
mgInit(wp);
if (abs(u) / hw + (nz(wp / 0.5) - 0.5) * 0.06 > 0.93 || vL.z < 0.3) discard;
float pa = mgPx1(u);
float mgNight = 0.3, mgMark = 0.0;
for (int k = 0; k < 2; k++) mgMark = max(mgMark, mgLine(u - uc - (float(k) * 2.0 - 1.0) * 0.115, 0.075, pa));
mgMark *= step(0.3, nz(vec2(v / 53.0, 0.7)));
if (hw > 2.0) mgMark = max(mgMark, (1.0 - step(uc - 0.7, u)) * mgComb(u, v, 0.3, pa, 0.3) * (1.0 - smoothstep(0.1, 0.3, pa)));
vec2 mgDir = vec2(0.8, 0.6);
diffuseColor = vec4(0.8, 0.84, 0.92, 1.0);
`;

const SNOW_INK_OUT = `
{
  vec3 mgC = sqrt(clamp(gl_FragColor.rgb, 0.0, 1.0));
  if (min(mgC.r, min(mgC.g, mgC.b)) > 0.55 && max(mgC.r, max(mgC.g, mgC.b)) - min(mgC.r, min(mgC.g, mgC.b)) < 0.22) {
    mgInit(vMgW.xz);
    mgShade(mgLight(gl_FragColor.a), 0.85, 0.62);
    // laid along the bank, one stroke above the other
    vec3 mgT = cross(normalize(vMgN), vec3(0.0, 1.0, 0.0));
    float mgA = floor(atan(mgT.z, mgT.x) / 0.3927 + 0.5) * 0.3927;
    vec2 mgD = vec2(cos(mgA), sin(mgA));
    float mgQ = vMgW.y * 1.5 + dot(vMgW.xz, vec2(-mgD.y, mgD.x)) * 0.5;
    gl_FragColor = mgOut(max(mgSolid, mgDry(dot(vMgW.xz, mgD), mgQ, mgPx(mgD), mgPx1(mgQ), 0.04, mgCov)));
  }
}
`;

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Replaces a piece of today's shader, and says so when that piece is no longer there. */
function swap(text: string, piece: string, by: string): string {
  if (!text.includes(piece)) throw new Error(`manga ground: today's shader no longer has "${piece}"`);
  return text.replace(piece, by);
}

function addInk(sh: Shader, noise: string, out: string): void {
  sh.uniforms.uInkNight = INK_NIGHT;
  // after the material's own helpers, which define the noise texture
  let f = swap(sh.fragmentShader, "void main() {", `${noise}${LIB}\nvoid main() {`);
  f = swap(f, "#include <opaque_fragment>", `#include <opaque_fragment>\n${out}`);
  sh.fragmentShader = f.replace(/#include <fog(_linear)?_fragment>/g, "");
}

/** Wraps today's shader: `before` may take the place of a chunk today's shader would fill, `after` adds the ink. */
function wrap(m: THREE.Material, key: string, before: ((sh: Shader) => void) | null, after: (sh: Shader) => void): void {
  const today = m.onBeforeCompile,
    todayKey = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, renderer) => {
    before?.(sh);
    today.call(m, sh, renderer);
    after(sh);
  };
  m.customProgramCacheKey = () => `${todayKey}-ink-${key}`;
}

const instead = (sh: Shader, chunk: string, code: string): void => void (sh.fragmentShader = swap(sh.fragmentShader, `#include <${chunk}>`, code));

/** Lets a snow material (banks, drifts, jumps) draw its own shade; anything on it that is not snow-coloured is left alone. */
function snowPiles(m: THREE.Material): void {
  wrap(m, "snow", null, (sh) => {
    sh.vertexShader = swap(
      swap(sh.vertexShader, "#include <common>", "#include <common>\nvarying vec3 vMgW, vMgN;"),
      "#include <project_vertex>",
      `#include <project_vertex>
vMgW = (modelMatrix * vec4(transformed, 1.0)).xyz;
vMgN = mat3(modelMatrix) * objectNormal;`,
    );
    sh.fragmentShader = swap(sh.fragmentShader, "#include <common>", "#include <common>\nvarying vec3 vMgW, vMgN;");
    addInk(sh, HASH_NOISE, SNOW_INK_OUT);
  });
}

const TRACK_INK = `
varying vec2 vL;
varying vec4 vI;
varying vec3 vF;
varying float vDepth;
float ln(float d, float w, float px) {
  float h = max(w, 1.4 * px) * 0.5;
  return 1.0 - smoothstep(h - 0.5 * px, h + 0.5 * px, abs(d));
}
float spot(vec2 p, vec2 r, float px) { return 1.0 - smoothstep(1.0 - px / r.x, 1.0 + px / r.x, length(p / r)); }
void main() {
  float x = vL.x * vI.y * vI.z, ax = abs(x), w = vI.z * 0.5;
  bool tiled = vI.x == 2.0 || vI.x == 3.0 || vI.x == 4.0 || vI.x == 5.0 || vI.x == 7.0;
  float y = tiled ? vL.y : vL.y * vI.w;
  float px = max(length(vec2(dFdx(vL.x), dFdy(vL.x))) * vI.z, 1e-5), py = max(length(vec2(dFdx(y), dFdy(y))), 1e-5);
  // tread bars, until they are too fine to draw one by one
  float bar = smoothstep(0.25 - py / 0.16, 0.25 + py / 0.16, abs(fract((y + ax * 0.3) / 0.16) - 0.5));
  bar = mix(bar, 1.0, smoothstep(0.03, 0.06, py));
  float m;
  if (vI.x == 2.0) m = ln(ax - w * 0.4, 0.045, px);
  else if (vI.x == 3.0) m = step(ax, w * 0.76) * bar;
  else if (vI.x == 4.0) m = max(ln(ax - w * 0.92, 0.04, px), step(ax, w * 0.34) * bar);
  else if (vI.x == 5.0) m = ln(ax - w * (0.7 + 0.08 * sin(y * 5.3) + 0.05 * sin(y * 13.1)), 0.06, px);
  else if (vI.x == 7.0) m = max(ln(ax - w * 0.9, 0.05, px), step(ax, w * 0.9) * bar * (1.0 - smoothstep(0.03, 0.06, py)));
  else if (vI.x == 0.0) m = max(spot(vec2(x, y - vI.w * 0.18), vI.w * vec2(0.16, 0.24), px), spot(vec2(x, y + vI.w * 0.23), vI.w * vec2(0.13, 0.17), px));
  else if (vI.x == 1.0) m = spot(vec2(x, y - vI.w * 0.1), vec2(w * 0.55, vI.w * 0.3), px);
  else m = ln(length(vec2(x + w * 0.85, y)) - w * 0.8, 0.09, px) * step(-w * 0.35, x);
  // an old track wears away in gaps
  m *= step(0.12 + 0.3 * fract(sin(floor(y * 2.3) * 12.9898 + vI.x) * 43758.5453) * step(vF.z, 0.4), vF.z);
  if (m < 0.02) discard;
  gl_FragColor = vec4(0.0, m, 0.8 * m, 1.0);
}
`;

// Thrown snow is a lump of paper with an inked underside.
const SPRAY_INK = `
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  if (length(c) > 0.5 * sqrt(clamp(vA * 2.2, 0.0, 1.0))) discard;
  gl_FragColor = vec4(1.0, 1.0 - step(0.12, c.y + c.x * 0.4), 0.0, 0.35);
}
`;

// Black poles; the paper rings near the top stand for the colour: green none, blue one, red two, black three, orange four.
const MARKER_INK = `
float mgRings = vColor.b > 0.3 && vColor.b > vColor.g ? 1.0 : vColor.r > 0.3 ? (vColor.g > 0.1 ? 4.0 : 2.0) : vColor.g > 0.1 ? 0.0 : 3.0;
float mgRing = floor((1.5 - vMarkerHeight) / 0.13);
gl_FragColor = vec4(1.0, step(0.0, mgRing) * step(mgRing, 2.0 * mgRings - 1.0) * (1.0 - mod(mgRing, 2.0)), 0.0, 0.35);
`;

export const groundShaders = { snow: () => TERRAIN_INK, snowGlow: () => TERRAIN_INK_LIGHT };

export const groundMaterials: { [K in keyof ArtMaterials]?: (m: ArtMaterials[K]) => void } = {
  ground: (m) => wrap(m, "terrain", null, (sh) => addInk(sh, DETAIL_NOISE, TERRAIN_INK_OUT)),
  roads(m) {
    Object.assign(m, { transparent: false, depthWrite: true });
    wrap(
      m,
      "road",
      (sh) => {
        instead(sh, "map_fragment", ROAD_INK);
        instead(sh, "emissivemap_fragment", ROAD_INK_LIGHT);
      },
      (sh) => addInk(sh, DETAIL_NOISE, RIBBON_INK_OUT),
    );
  },
  skiTrails(m) {
    Object.assign(m, { transparent: false, depthWrite: true });
    wrap(
      m,
      "xc",
      (sh) => instead(sh, "map_fragment", XC_INK),
      (sh) => addInk(sh, DETAIL_NOISE, RIBBON_INK_OUT),
    );
  },
  snowPiles,
  // Ink on paper and paper on ink: the blend flips what is under the mark, so a track shows in sun, in shadow and at night.
  tracks: (m) =>
    void Object.assign(m, {
      fragmentShader: TRACK_INK,
      blendSrc: THREE.OneMinusDstColorFactor,
      blendDst: THREE.OneMinusSrcColorFactor,
    }),
  skiSpray: (m) =>
    void Object.assign(m, {
      vertexShader: swap(m.vertexShader, "uScale * aSize", "uScale * aSize * 1.8"),
      fragmentShader: SPRAY_INK,
      transparent: false,
      depthWrite: true,
    }),
  snowPuffs(m) {
    Object.assign(m, { transparent: false, alphaTest: 0.22, depthWrite: true, fog: false });
    // the ink pass prints pure yellow as bare paper
    m.color.set(0xffff00);
  },
  pisteMarkers: (m) =>
    wrap(m, "marker", null, (sh) => {
      sh.vertexShader = swap(sh.vertexShader, "vMarkerHeight = position.y;", "vMarkerHeight = position.y;\ntransformed.xz *= 1.9;");
      addInk(sh, HASH_NOISE, MARKER_INK);
    }),
  // The ink pass gets solid marks, not see-through ones: blending would change the alpha that says the snow is already inked.
  lampHalos(m) {
    m.blending = THREE.NoBlending;
    wrap(m, "halo", null, (sh) => {
      Object.assign(sh.uniforms, { uInkNight: INK_NIGHT, uInkPass: INK_PASS });
      sh.fragmentShader = swap(
        sh.fragmentShader,
        "void main() {",
        "uniform float uInkNight, uInkPass;\nvoid main() {\n  if (uInkNight * uInkPass < 0.5) discard;",
      );
      sh.fragmentShader = swap(
        sh.fragmentShader,
        "#include <opaque_fragment>",
        "#include <opaque_fragment>\nif (diffuseColor.a < 0.5) discard;\ngl_FragColor = vec4(1.0, 1.0, 0.0, 0.35);",
      ).replace(/#include <fog(_linear)?_fragment>/g, "");
    });
  },
  footShadows(m) {
    m.uniforms.uInkPass = INK_PASS;
    m.fragmentShader = `uniform float uInkPass;\n${swap(
      m.fragmentShader,
      "gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * vA * uStrength);",
      "a *= a * vA * uStrength;\n  gl_FragColor = vec4(0.0, 0.0, 0.0, uInkPass > 0.5 ? step(0.3, a) : a);",
    )}`;
  },
};
