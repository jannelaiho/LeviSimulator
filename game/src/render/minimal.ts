// Art style prototype "minimal", round two: only things made to be seen in the dark have colour. On with VITE_STYLE=minimal.
import * as THREE from "three";

export const MINIMAL = import.meta.env.VITE_STYLE === "minimal";

const lin = (h: string) => new THREE.Color(h);
const glsl = (h: string) => {
  const c = lin(h);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
};

const SNOW = "#ebebe2";
const BLACK = "#141617";
const COAL = "#2d3133";
const SODIUM = "#f0a044";
const FLOOD = "#f4f5e6";

export const MIN_LIT = new Float32Array(3);
export const MIN_SHADE = new Float32Array(3);
export const MIN_FOG = new Float32Array(4);
export const MIN_TOP = new Float32Array(3);
export const MIN_LOW = new Float32Array(3);
export const MIN_NIGHT = new Float32Array(1);

interface Key {
  lit: string;
  shade: string;
  fog: string;
  top: string;
  low: string;
}
const DAY: Key = { lit: "#ffffff", shade: "#bac3c0", fog: "#c6cbc5", top: "#b3bbb6", low: "#ced2ca" };
const NIGHT: Key = { lit: "#6b7b7d", shade: "#445153", fog: "#1a2325", top: "#090d0f", low: "#182022" };
const _a = new THREE.Color();
const _b = new THREE.Color();
function blend(out: Float32Array, a: string, b: string, t: number): void {
  _a.set(a).lerp(_b.set(b), t);
  out[0] = _a.r;
  out[1] = _a.g;
  out[2] = _a.b;
}
export function minimalLight(day: number): void {
  blend(MIN_LIT, NIGHT.lit, DAY.lit, day);
  blend(MIN_SHADE, NIGHT.shade, DAY.shade, day);
  blend(MIN_FOG, NIGHT.fog, DAY.fog, day);
  MIN_FOG[3] = 1300;
  blend(MIN_TOP, NIGHT.top, DAY.top, day);
  blend(MIN_LOW, NIGHT.low, DAY.low, day);
  MIN_NIGHT[0] = 1 - day;
}

export const MIN_TREE_SIDE = `
#include <color_vertex>
#ifdef USE_INSTANCING
{
  vec3 tn = normalize(mat3(instanceMatrix) * normal);
  vColor.rgb = vec3(color.r > 0.75 ? 1.0 : color.r > 0.25 ? 0.5 + 0.5 * dot(tn.xz, vec2(0.8, 0.6)) : 0.0);
}
#endif`;

export const MIN_TERRAIN = `
vec2 wp = vWPos.xz;
vec2 suv = (wp + uHalf) / (2.0 * uHalf);
if (uIsBase > 0.5 && uDetailR > 0.0 && max(abs(wp.x - uOff.x), abs(wp.y - uOff.y)) < uDetailR - 1.5) discard;
vec4 sm = texture2D(uSurf, suv);
float dist = length(wp - cameraPosition.xz);
float pcov = smoothstep(0.52, 0.56, length(sm.rg * 2.0 - 1.0));
float lake = smoothstep(0.47, 0.53, texture2D(uLake, suv).r);
float fr = clamp(texture2D(uForest, suv).r * uForestGain, 0.0, 1.0);
vec2 pdv = sm.rg * 2.0 - 1.0;
float pth = atan(pdv.y, pdv.x) * 0.5;
float across = dot(wp, vec2(-sin(pth), cos(pth))) / 4.6;
float seam = abs(fract(across) - 0.5) * 4.6;
float px = max(fwidth(across) * 4.6, 0.01);
float line = (1.0 - smoothstep(0.05, 0.05 + px * 1.5, seam)) * (1.0 - smoothstep(0.3, 0.9, px)) * pcov;
vec3 col = ${glsl(SNOW)};
col = mix(col, ${glsl("#8f9694")}, line);
col = mix(col, ${glsl("#aab2b1")}, lake);
col = mix(col, ${glsl(COAL)}, smoothstep(0.2, 0.5, fr) * (1.0 - pcov) * smoothstep(900.0, 1500.0, dist) * 0.6);
diffuseColor.rgb = col;
`;
export const MIN_TERRAIN_EMISSIVE = `
vec2 glow2 = texture2D(uGlowMap, suv).rg;
totalEmissiveRadiance += diffuseColor.rgb * villageLight(wp, uGlowStrength);
totalEmissiveRadiance += diffuseColor.rgb * uGlowStrength * (vec3(1.0, 0.68, 0.36) * glow2.r * glow2.r + vec3(1.8, 1.7, 1.5) * glow2.g * glow2.g);
`;
export const MIN_ROAD = `
diffuseColor.rgb = kind <= 2 ? ${glsl("#97958d")} : kind == 5 ? ${glsl("#b9b8af")} : ${glsl("#c9c9c0")};
if (kind == 3 || kind == 4) { diffuseColor.a = 1.0 - smoothstep(0.8, 0.86, abs(u)); }
gro = 0.0;
`;

export const MIN_SKY_VARS = `
uniform vec3 uMinTop, uMinLow;
uniform vec4 uMinFog;
uniform float uMinNight[1];
`;
export const MIN_SKY = `
  float mn = uMinNight[0];
  col = mix(uMinLow, uMinTop, smoothstep(0.0, 0.7, el));
  float maz = atan(d.x, -d.z);
  float arc = d.y - (0.3 + 0.22 * sin(maz * 1.3 - 0.4) + 0.03 * sin(maz * 4.0));
  float w = 0.05 + 0.05 * smoothstep(-0.2, 1.0, sin(maz * 1.7 + 1.0));
  col = mix(col, ${glsl("#9fb3a6")}, step(0.0, arc) * (0.5 * step(arc, w * 0.35) + 0.25 * step(arc, w) + 0.12 * step(arc, w * 2.2)) * smoothstep(0.75, 1.0, mn) * smoothstep(0.0, 0.2, uMoonAmt));
  float az2 = atan(d.z, d.x);
  float dome = 0.02 + 0.05 * smoothstep(-0.1, 0.55, sin(az2 * 2.0 + 0.7)) + 0.035 * smoothstep(0.2, 0.8, sin(az2 * 5.0));
  col = mix(col, mix(uMinFog.rgb, uMinTop, mix(0.6, 0.3, mn)), 1.0 - smoothstep(dome - 0.0008, dome + 0.0008, d.y));
`;

export function minimalUniforms(): Record<string, THREE.IUniform> {
  return {
    uMinLit: { value: MIN_LIT },
    uMinShade: { value: MIN_SHADE },
    uMinFog: { value: MIN_FOG },
    uMinTop: { value: MIN_TOP },
    uMinLow: { value: MIN_LOW },
    uMinNight: { value: MIN_NIGHT },
  };
}

export function patchMinimalChunks(): void {
  minimalLight(1);
  const C = THREE.ShaderChunk as Record<string, string>;
  C.lights_pars_begin += `
uniform vec3 uMinLit, uMinShade;
uniform float uMinNight[1];
float minWindow = 0.0, minWall = 0.0, minSeen = 0.0;
vec3 minInk( vec3 c ) {
  float m = max( c.r, max( c.g, c.b ) ), n = min( c.r, min( c.g, c.b ) );
  float l = sqrt( dot( c, vec3( 0.3333 ) ) );
  #ifndef MIN_CROWD
    if ( m > 0.5 && n < m * 0.1 ) { minSeen = 1.0; return c; }
  #endif
  #ifdef MIN_CROWD
    if ( l > 0.8 ) return ${glsl("#b9bdb9")};
    if ( l > 0.64 ) return ${glsl("#62696a")};
  #endif
  if ( minWall < 0.5 && l > 0.72 ) return ${glsl(SNOW)};
  return l > 0.42 ? ${glsl(COAL)} : ${glsl(BLACK)};
}
`;
  C.map_fragment = `
#if defined( USE_MAP ) && defined( LAMBERT ) && defined( USE_EMISSIVEMAP ) && defined( USE_COLOR )
  minWall = 1.0;
  minWindow = smoothstep( 0.02, 0.05, dot( texture2D( emissiveMap, vEmissiveMapUv ).rgb, vec3( 0.333 ) ) );
#else
${C.map_fragment}
#endif`;
  C.opaque_fragment = `
#if defined( LAMBERT ) || defined( STANDARD ) || defined( PHONG )
{
  vec3 lw = vec3( 0.2126, 0.7152, 0.0722 );
  float dl = max( dot( diffuseColor.rgb, lw ), 0.0004 );
  vec3 base = diffuseColor.rgb;
  #if defined( MIN_SPLIT )
    base = base.r > 0.62 ? ${glsl(SNOW)} : ${glsl(BLACK)};
  #elif defined( MIN_CROWD )
    float cm = max( base.r, max( base.g, base.b ) );
    if ( cm > 150.0 ) { base /= 10000.0; base = cm < 100.0 * 4.0 ? vec3( 0.88 ) : base * max( 1.0, 0.75 / ( cm / 10000.0 ) ); minSeen = 1.0; }
    else if ( cm > 1.5 ) base /= 100.0;
    else base = minInk( base );
  #elif ! defined( MIN_RAW ) && ! ( defined( USE_MAP ) && ! defined( USE_COLOR ) )
    base = minInk( base );
  #endif
  float k = 0.0;
  #if NUM_DIR_LIGHTS > 0
    k = dot( reflectedLight.directDiffuse, lw ) * PI / ( dl * max( dot( directionalLights[0].color, lw ), 0.01 ) );
  #endif
  k = smoothstep( 0.05, 0.085, k );
  vec3 gl = totalEmissiveRadiance / dl;
  float gm = dot( gl, lw );
  float pool = ( 0.45 * smoothstep( 0.08, 0.095, gm ) + 0.55 * smoothstep( 0.25, 0.27, gm ) ) * uMinNight[0];
  vec3 lamp = mix( ${glsl(FLOOD)}, ${glsl(SODIUM)}, smoothstep( 0.35, 0.5, 1.0 - gl.b / max( gl.r, 1e-3 ) ) );
  #ifdef MIN_CROWD
    pool = 0.0;
  #endif
  outgoingLight = mix( base * mix( uMinShade, uMinLit, k ), base * lamp, pool );
  outgoingLight = mix( outgoingLight, base, minSeen );
  outgoingLight = mix( outgoingLight, mix( ${glsl("#cfa963")}, ${glsl("#f2b04a")}, uMinNight[0] ), minWindow );
}
#endif
${C.opaque_fragment}`;
  C.fog_pars_fragment += `
#ifdef USE_FOG
  uniform vec4 uMinFog;
#endif
`;
  C.fog_fragment = `
#ifdef USE_FOG
  gl_FragColor.rgb = mix( gl_FragColor.rgb, uMinFog.rgb, 1.0 - exp( - pow( vFogDepth / uMinFog.w, 1.3 ) ) );
#endif
`;
  Object.assign(THREE.UniformsLib.lights, minimalUniforms());
  Object.assign(THREE.UniformsLib.fog, minimalUniforms());
  for (const lib of Object.values(THREE.ShaderLib)) if (lib.uniforms) Object.assign(lib.uniforms, minimalUniforms());
}

const HIDE = new Set([
  "forest-dressing",
  "building-trim",
  "winter-eaves",
  "snowfall",
  "snowfall-near",
  "aurora",
  "ev-aurora",
  "event-beacons",
  "roadside",
  "wall-drifts",
  "venue-glass",
]);
export function declutter(scene: THREE.Scene): void {
  scene.traverse((o) => {
    if (HIDE.has(o.name) || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite) o.traverse((c) => c.layers.disableAll());
    if (o.name === "tori-paving") {
      const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial;
      if (!m.map) return;
      m.map = null;
      m.color.set("#cbcbc2");
      m.needsUpdate = true;
    }
  });
}

export function minimalTree(type: number): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  const turned = (pts: number[][]) =>
    new THREE.LatheGeometry(
      pts.map(([x, y]) => new THREE.Vector2(x, y)),
      12,
    );
  const tube = (pts: number[][], r: number, seg: number) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0))), seg, r, 7);
  if (type === 0) {
    const spire = [
      [0.02, 0.04],
      [0.085, 0.07],
      [0.095, 0.2],
      [0.07, 0.24],
      [0.08, 0.42],
      [0.05, 0.47],
      [0.055, 0.68],
      [0.028, 0.73],
      [0.022, 0.92],
      [0, 1.05],
    ];
    parts.push([turned(spire), 0.5]);
  } else if (type === 1) {
    const load = turned([
      [0.1, 0],
      [0.15, 0.1],
      [0.11, 0.24],
      [0.14, 0.36],
      [0.1, 0.5],
      [0.12, 0.6],
      [0.075, 0.74],
      [0.085, 0.82],
      [0.04, 0.95],
      [0, 1],
    ]);
    const p = load.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setXYZ(i, p.getX(i) + 0.42 * Math.max(0, y - 0.45) ** 1.6, y - 0.28 * Math.max(0, y - 0.6), p.getZ(i));
    }
    load.computeVertexNormals();
    parts.push([load, 1]);
  } else if (type === 2) {
    parts.push([
      tube(
        [
          [0, 0],
          [0.012, 0.5],
          [-0.01, 0.95],
        ],
        0.014,
        5,
      ),
      0,
    ]);
    for (const [x, y, r] of [
      [0.05, 0.94, 0.09],
      [-0.07, 0.83, 0.11],
      [0.08, 0.72, 0.1],
    ])
      parts.push([new THREE.SphereGeometry(r, 10, 6).scale(1, 0.3, 1).translate(x, y, 0), 0.5]);
  } else
    parts.push([
      tube(
        [
          [0, 0],
          [0.03, 0.42],
          [0.2, 0.66],
          [0.42, 0.56],
          [0.55, 0.24],
        ],
        0.024,
        12,
      ),
      1,
    ]);
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (const [g, crown] of parts) {
    const at = pos.length / 3;
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      col.push(crown, 0, 0);
    }
    for (const i of g.index!.array) idx.push(at + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export function paintMinimalImpostors(x: CanvasRenderingContext2D, W: number, H: number): void {
  x.clearRect(0, 0, W * 4, H);
  const cx = (i: number) => i * W + W / 2;
  const half = (i: number, rx: number, top: number, bottom: number) => {
    for (const [side, tone] of [
      [-1, "#fff"],
      [1, "#000"],
    ] as const) {
      x.fillStyle = tone;
      x.beginPath();
      x.moveTo(cx(i), top);
      x.lineTo(cx(i) + side * rx, bottom);
      x.lineTo(cx(i), bottom);
      x.fill();
    }
  };
  half(0, 22, 0, H - 6);
  x.fillStyle = "#fff";
  x.beginPath();
  x.moveTo(cx(1) - 34, H);
  x.quadraticCurveTo(cx(1) - 24, 40, cx(1) + 18, 30);
  x.quadraticCurveTo(cx(1) + 40, 34, cx(1) + 34, H);
  x.fill();
  x.fillStyle = "#000";
  x.fillRect(cx(2) - 4, 20, 8, H - 20);
  for (const [dx, y, r] of [
    [10, 20, 26],
    [-14, 46, 32],
    [16, 74, 29],
  ]) {
    x.fillStyle = dx > 0 ? "#fff" : "#000";
    x.beginPath();
    x.ellipse(cx(2) + dx, y, r, 10, 0, 0, Math.PI * 2);
    x.fill();
  }
  x.strokeStyle = "#fff";
  x.lineWidth = 9;
  x.beginPath();
  x.moveTo(cx(3) - 40, H);
  x.quadraticCurveTo(cx(3) - 20, 40, cx(3) + 44, H * 0.72);
  x.stroke();
}

export function minimalSpruceParts(lamps: boolean): { geo: THREE.BufferGeometry; color: THREE.Color }[] {
  const black = lin(BLACK);
  const at = (y: number) => 0.36 * (1 - y / 5) ** 0.6;
  const spire = [];
  for (let i = 0; i <= 12; i++) spire.push(new THREE.Vector2(at((i / 12) * 5) * (i % 2 ? 0.86 : 1), 0.35 + (i / 12) * 4.65));
  const parts: { geo: THREE.BufferGeometry; color: THREE.Color }[] = [
    { geo: new THREE.CylinderGeometry(0.1, 0.12, 0.5, 8).translate(0, 0.25, 0), color: black },
    { geo: new THREE.LatheGeometry(spire, 16), color: black },
  ];
  if (!lamps) return parts;
  const bulb = new THREE.Color(1, 0.5, 0.09);
  for (let run = 0; run < 6; run++) {
    const a = (run / 6) * Math.PI * 2 + 0.3;
    for (let i = 0; i < 11; i++) {
      const y = 0.35 + (i / 11) * 4.65;
      const r = at((i / 11) * 5) + 0.02;
      parts.push({ geo: new THREE.SphereGeometry(0.034, 6, 5).translate(Math.cos(a) * r, y, Math.sin(a) * r), color: bulb });
    }
  }
  return parts;
}
