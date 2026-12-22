// Art style prototype "minimal": flat palette colours, two-tone light, simple solids. On with VITE_STYLE=minimal.
import * as THREE from "three";

export const MINIMAL = import.meta.env.VITE_STYLE === "minimal";

const lin = (h: string) => new THREE.Color(h);
const glsl = (h: string) => {
  const c = lin(h);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
};

const SNOW = "#fbf7f0";
const PALETTE = [
  SNOW,
  "#d3deea",
  "#8fa6bd",
  "#4b5a75",
  "#262d42",
  "#d94f3a",
  "#f0a83c",
  "#a3563c",
  "#eadfcb",
  "#efbd97",
  "#8a5740",
  "#2f5d58",
  "#6fa596",
  "#3f78a8",
];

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
const DAY: Key = { lit: "#fffdf8", shade: "#c9d6ee", fog: "#e9ebf0", top: "#7ab4db", low: "#ffecd8" };
const NIGHT: Key = { lit: "#8093cf", shade: "#4a5a9a", fog: "#33427a", top: "#121a3a", low: "#3f5290" };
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
  MIN_FOG[3] = 1700;
  blend(MIN_TOP, NIGHT.top, DAY.top, day);
  blend(MIN_LOW, NIGHT.low, DAY.low, day);
  MIN_NIGHT[0] = 1 - day;
}

export const MIN_COL = {
  snow: glsl(SNOW),
  piste: glsl("#e6eef7"),
  road: glsl("#cfd3dc"),
  path: glsl("#efe4d6"),
  ice: glsl("#a9cbe0"),
  forestFar: glsl("#5f8a86"),
  trunk: glsl("#4b3a3a"),
  green1: glsl("#24504c"),
  green2: glsl("#34685f"),
  green3: glsl("#4b8174"),
  rime: glsl("#dbe6f0"),
};

export const MIN_TREE = `
vec3 minTree(vec2 at, float y, float type) {
  float h = fract(sin(dot(floor(at * 7.3), vec2(127.1, 311.7))) * 43758.5453);
  if (type > 0.5 && type < 1.5) return ${MIN_COL.snow};
  if (type > 2.5) return ${glsl("#c9b7a8")};
  vec3 c = h < 0.4 ? ${MIN_COL.green1} : h < 0.75 ? ${MIN_COL.green2} : ${MIN_COL.green3};
  return fract(h * 17.0) < smoothstep(250.0, 420.0, y) * 0.75 + 0.06 ? ${MIN_COL.rime} : c;
}`;

export const MIN_TERRAIN = `
vec2 wp = vWPos.xz;
vec2 suv = (wp + uHalf) / (2.0 * uHalf);
if (uIsBase > 0.5 && uDetailR > 0.0 && max(abs(wp.x - uOff.x), abs(wp.y - uOff.y)) < uDetailR - 1.5) discard;
vec4 sm = texture2D(uSurf, suv);
float dist = length(wp - cameraPosition.xz);
float pcov = smoothstep(0.52, 0.56, length(sm.rg * 2.0 - 1.0));
float lake = smoothstep(0.47, 0.53, texture2D(uLake, suv).r);
float fr = clamp(texture2D(uForest, suv).r * uForestGain, 0.0, 1.0);
vec3 col = mix(${MIN_COL.snow}, ${MIN_COL.piste}, pcov);
col = mix(col, ${MIN_COL.ice}, lake);
col = mix(col, ${MIN_COL.forestFar}, smoothstep(0.2, 0.5, fr) * (1.0 - pcov) * smoothstep(900.0, 1500.0, dist) * 0.8);
diffuseColor.rgb = col;
`;
export const MIN_TERRAIN_EMISSIVE = `
vec2 glow2 = texture2D(uGlowMap, suv).rg;
totalEmissiveRadiance += diffuseColor.rgb * (villageLight(wp, uGlowStrength) + vec3((glow2.r * glow2.r + glow2.g * glow2.g) * uGlowStrength));
`;
export const MIN_ROAD = `
diffuseColor.rgb = kind <= 2 ? ${MIN_COL.road} : kind == 3 ? ${MIN_COL.path} : kind == 4 ? ${MIN_COL.piste} : ${MIN_COL.road};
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
  vec3 minMid = mix(${glsl("#d9e9f1")}, mix(uMinLow, uMinTop, 0.4), mn);
  col = mix(mix(uMinLow, minMid, smoothstep(0.02, 0.2, el)), uMinTop, smoothstep(0.12, 0.7, el));
  float aura = 0.0;
  vec3 auraC = vec3(0.0);
  float maz = atan(d.x, -d.z);
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float base = 0.24 + fi * 0.2 + 0.07 * sin(maz * (1.6 + fi * 0.5) + fi * 2.1 + uCloudOff.x * 3.0);
    float tall = 0.13 + 0.05 * sin(maz * 2.3 + fi * 1.7);
    float v = (d.y - base) / tall;
    float band = smoothstep(0.0, 0.03, v) * (1.0 - smoothstep(0.1, 1.0, v));
    vec3 bc = i == 0 ? ${glsl("#8ff0bd")} : i == 1 ? ${glsl("#4fc9b0")} : ${glsl("#6f8fe0")};
    float a = band * (0.85 - 0.25 * fi);
    auraC = mix(auraC, bc, a / max(a + aura * (1.0 - a), 1e-3));
    aura = a + aura * (1.0 - a);
  }
  col = mix(col, auraC, aura * smoothstep(0.75, 1.0, mn) * smoothstep(0.0, 0.2, uMoonAmt));
  float ds = dot(d, uSunDir), dm = dot(d, uMoonDir);
  col = mix(col, ${glsl("#fff6df")}, smoothstep(0.99895, 0.99905, ds) * (1.0 - mn) * step(0.01, uSunAmt));
  col = mix(col, ${glsl("#f6ecd2")}, smoothstep(0.99925, 0.99935, dm) * smoothstep(0.6, 0.9, mn));
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float maz2 = atan(d.z, d.x);
    float top = 0.055 - fi * 0.025 + (0.022 - fi * 0.006) * (sin(maz2 * (3.0 + fi * 2.0) + fi * 2.0) + 0.4 * sin(maz2 * (7.0 + fi * 2.0)));
    col = mix(col, mix(uMinFog.rgb, uMinTop, 0.3 - 0.22 * fi), 1.0 - smoothstep(top - 0.0008, top + 0.0008, d.y));
  }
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
float minWindow = 0.0;
const vec3 MIN_PAL[${PALETTE.length}] = vec3[${PALETTE.length}](${PALETTE.map(glsl).join(", ")});
vec3 minSnap( vec3 c ) {
  vec3 a = sqrt( max( c, 0.0 ) );
  float la = dot( a, vec3( 0.3333 ) );
  vec3 best = MIN_PAL[0];
  float bd = 1e9;
  for ( int i = 0; i < ${PALETTE.length}; i ++ ) {
    vec3 b = sqrt( MIN_PAL[i] );
    float lb = dot( b, vec3( 0.3333 ) );
    vec3 dc = ( a - la ) - ( b - lb );
    float dl = la - lb;
    float d2 = dl * dl * 0.6 + dot( dc, dc ) * 2.5;
    if ( d2 < bd ) { bd = d2; best = MIN_PAL[i]; }
  }
  return best;
}
`;
  C.map_fragment = `
#if defined( USE_MAP ) && defined( LAMBERT ) && defined( USE_EMISSIVEMAP ) && defined( USE_COLOR )
  minWindow = smoothstep( 0.02, 0.05, dot( texture2D( emissiveMap, vEmissiveMapUv ).rgb, vec3( 0.333 ) ) );
#else
${C.map_fragment}
#endif`;
  C.opaque_fragment = `
#if defined( LAMBERT ) || defined( STANDARD ) || defined( PHONG )
{
  vec3 lw = vec3( 0.2126, 0.7152, 0.0722 );
  float dl = max( dot( diffuseColor.rgb, lw ), 0.004 );
  #if defined( MIN_RAW ) || ( defined( USE_MAP ) && ! defined( USE_COLOR ) )
    vec3 base = diffuseColor.rgb;
  #else
    vec3 base = minSnap( diffuseColor.rgb );
  #endif
  float k = 0.0;
  #if NUM_DIR_LIGHTS > 0
    k = dot( reflectedLight.directDiffuse, lw ) * PI / ( dl * max( dot( directionalLights[0].color, lw ), 0.01 ) );
  #endif
  k = smoothstep( 0.02, 0.15, k );
  float pool = smoothstep( 0.3, 0.75, dot( totalEmissiveRadiance, lw ) / dl ) * uMinNight[0];
  base = mix( base, mix( ${glsl("#5d7590")}, ${glsl("#ffc45e")}, uMinNight[0] ), minWindow );
  outgoingLight = base * mix( uMinShade, uMinLit, k );
  outgoingLight = mix( outgoingLight, base * ${glsl("#ffd9a0")}, pool * 0.85 );
  outgoingLight = mix( outgoingLight, base, minWindow * uMinNight[0] );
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
      m.color.set("#e9d3b4");
      m.needsUpdate = true;
    }
  });
}

export function minimalTree(type: number): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [];
  if (type === 0) {
    parts.push(
      [new THREE.ConeGeometry(0.19, 0.92, 14, 1, true).translate(0, 0.54, 0), 1],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.1, 6, 1, true).translate(0, 0.05, 0), 0],
    );
  } else if (type === 1) {
    const pts = [
      [0.17, 0],
      [0.2, 0.12],
      [0.19, 0.4],
      [0.14, 0.72],
      [0.07, 0.93],
      [0, 1],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    parts.push([new THREE.LatheGeometry(pts, 14), 1]);
  } else {
    const r = type === 2 ? 0.17 : 0.16;
    parts.push(
      [new THREE.SphereGeometry(r, 14, 10).scale(1, type === 2 ? 1.15 : 1.35, 1).translate(0, type === 2 ? 0.8 : 0.78, 0), 1],
      [new THREE.CylinderGeometry(0.014, 0.022, 0.72, 6, 1, true).translate(0, 0.36, 0), 0],
    );
  }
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
      col.push(crown, type / 4, 0);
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
  x.fillStyle = "#555";
  x.fillRect(cx(0) - 6, H - 26, 12, 26);
  x.fillRect(cx(2) - 5, H * 0.3, 10, H * 0.7);
  x.fillRect(cx(3) - 4, H * 0.4, 8, H * 0.6);
  x.fillStyle = "#fff";
  x.beginPath();
  x.moveTo(cx(0), 0);
  x.lineTo(cx(0) - W * 0.45, H - 22);
  x.lineTo(cx(0) + W * 0.45, H - 22);
  x.fill();
  const oval = (i: number, y: number, rx: number, ry: number) => {
    x.beginPath();
    x.ellipse(cx(i), y, rx, ry, 0, 0, Math.PI * 2);
    x.fill();
  };
  oval(1, H * 0.62, W * 0.45, H * 0.6);
  oval(2, H * 0.2, W * 0.4, H * 0.19);
  oval(3, H * 0.29, W * 0.36, H * 0.26);
}

export function minimalSpruceParts(baubles: boolean): { geo: THREE.BufferGeometry; color: THREE.Color }[] {
  const green = lin("#2f5d58");
  const tiers = [
    [1.05, 1.9, 0.55],
    [0.82, 1.7, 1.75],
    [0.56, 2.1, 2.95],
  ];
  const parts = [
    { geo: new THREE.CylinderGeometry(0.13, 0.13, 0.7, 10).translate(0, 0.35, 0) as THREE.BufferGeometry, color: lin("#a3563c") },
    ...tiers.map(([r, h, y]) => ({ geo: new THREE.ConeGeometry(r, h, 28).translate(0, y + h / 2, 0) as THREE.BufferGeometry, color: green })),
  ];
  if (!baubles) return parts;
  const colors = ["#d94f3a", "#f0a83c", SNOW].map(lin);
  tiers.forEach(([r, h, y], t) => {
    for (let i = 0; i < 9 - t * 2; i++) {
      const a = (i / (9 - t * 2)) * Math.PI * 2 + t * 0.4;
      const up = 0.1;
      parts.push({
        geo: new THREE.SphereGeometry(0.075, 10, 8).translate(Math.cos(a) * r * (1 - up), y + h * up, Math.sin(a) * r * (1 - up)),
        color: colors[(i + t) % 3],
      });
    }
  });
  return parts;
}
