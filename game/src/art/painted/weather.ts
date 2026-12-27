import * as THREE from "three";
import { flatSparks } from "../burst";
import type { ArtStyle, ArtWorld } from "../hooks";
import type { FlamePaint } from "../../world/flame";
import { FLOOD_TINT_GLSL } from "../../world/floodTint";
import { airLight } from "./sky";
import { repaint } from "./tag";

/**
 * Scene alpha of paint that hangs in the air: the brush leaves it alone. The blend writes it, not the shader, so a
 * canvas, which cannot hold more than 1, ends up opaque. Paint thinner than 0.22 is left out: over a tree it would
 * come out with the mark of the living and get a drawn line.
 */
const TAG_AIR = 2;

function swap(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`painted: a particle shader changed near "${from}"`);
  return text.replace(from, () => to);
}

function hangs(m: THREE.Material): void {
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ConstantAlphaFactor;
  m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  m.blendAlpha = TAG_AIR;
}

/** Thin veils and added light: what stands behind them keeps its own mark. */
function keepsTag(m: THREE.Material): void {
  m.blendDst = m.blending === THREE.AdditiveBlending ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
}

const uRise = { value: 0 };
/** How much snow falls and how hard it is driven, on every graphics tier. */
export const uFall = { value: new THREE.Vector2() };
const RISE_M = [25, 60, 140, 300] as const;
export const flood: { uFloodMap: THREE.IUniform<THREE.Texture | null>; uFlood: THREE.IUniform<THREE.Vector2> } = {
  uFloodMap: { value: null },
  uFlood: { value: new THREE.Vector2() },
};

/** What loose snow is seen against: ground that climbs over the eye makes it white, not grey as against the sky, and a floodlit piste lights it. */
export function weatherOverGround(camera: THREE.Camera, world: ArtWorld): void {
  const e = camera.matrixWorld.elements;
  const flat = Math.hypot(e[8], e[10]);
  let rise = 0;
  if (flat > 0.05) {
    for (const m of RISE_M) {
      const up = world.heightAt(e[12] - (e[8] / flat) * m, e[14] - (e[10] / flat) * m) - e[13];
      rise = Math.max(rise, up / Math.hypot(up, m));
    }
  }
  uRise.value = rise;
  flood.uFloodMap.value = world.groundGlow.map.value;
  flood.uFlood.value.set(world.groundGlow.half, world.groundGlow.flood.value);
}

const FLOOD_V = `
uniform sampler2D uFloodMap;
uniform vec2 uFlood;
varying vec3 vFlood;
vec3 floodAt(vec2 xz) {
  float g = textureLod(uFloodMap, (xz + uFlood.x) / (2.0 * uFlood.x), log2(float(textureSize(uFloodMap, 0).x)) - 9.0).g;
  return ${FLOOD_TINT_GLSL} * g * g * uFlood.y;
}
`;

const NEAR_EYE = "cameraPosition.xz - 6.0 * vec2(viewMatrix[0][2], viewMatrix[2][2])";

const DAB_V = `${FLOOD_V}
varying float vPx, vId;
float idOf(float n) { return fract(n * 0.61803 + 0.13); }
`;

/** One touch of a round brush: blunt where it lands, frayed where it lifts off. \`c\` runs from -1 to 1. */
const DAB_F = `
uniform vec3 uAirLit, uAirShade, uFlake, uFlakeHigh, uVeil;
varying float vPx, vId;
varying vec3 vFlood;
float h1(float n) { return fract(sin(n * 91.73) * 4375.85); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 4375.85); }
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec2 turned(vec2 c, float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)) * c; }
float dab(vec2 c, float wide) {
  float v = c.y / wide + (vId - 0.5) * 0.7 * c.x * c.x;
  float fray = 0.62 + 0.36 * h1(floor(v * 4.0) + vId * 57.0);
  float r = max(abs(v), max(-c.x * 1.08, c.x / fray));
  r = max(r, sqrt(c.x * c.x * 0.9 + v * v * 0.75));
  return clamp((1.0 - r) * vPx * wide * 0.5 + 0.45, 0.0, 1.0);
}
`;

const FINISH = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;

const vertexDab = (vertex: string, at = NEAR_EYE): string => {
  const end = vertex.lastIndexOf("}");
  return `${DAB_V}${vertex.slice(0, end)}  vPx = gl_PointSize;\n  vId = idOf(float(gl_VertexID));\n  vFlood = floodAt(${at});\n}`;
};

function paint(m: THREE.ShaderMaterial, main: string, pars = "", litAt = NEAR_EYE): void {
  Object.assign(m.uniforms, airLight, flood);
  m.vertexShader = vertexDab(m.vertexShader, litAt);
  m.fragmentShader = `${DAB_F}${pars}\nvoid main() {${main}${FINISH}`;
  hangs(m);
}

/** Fewer and bigger flakes than today: white against the ground, grey against the sky. */
function paintFlakes(m: THREE.ShaderMaterial): void {
  Object.assign(m.uniforms, { uRise, uFall });
  let v = m.vertexShader.replaceAll("uSnowStyle", "uFall");
  v = swap(v, "varying float vA;", "uniform float uRise;\nvarying float vA, vHigh, vWhite;");
  v = swap(
    v,
    "gl_PointSize = clamp(flakeSize * vStretch, 1.0, 14.0);",
    `float rare = fract(seed * 91.7), few = mix(1.0, mix(0.9, mix(0.4, 0.75, uFall.y), uFall.x), smoothstep(4.0, 26.0, d));
          vStretch *= 1.0 + 1.9 * uFall.y;
          vWhite = smoothstep(0.05, 0.4, uFall.x);
          vHigh = smoothstep(-0.04, 0.1, (p.y - uCam.y) / max(length(p - uCam), 0.1) - uRise);
          vA = smoothstep(0.0, 0.2, vA) * step(rare, few);
          gl_PointSize = vA > 0.0 ? clamp(flakeSize * vStretch * mix(3.0, 2.0, uFall.x) * (1.0 - smoothstep(few * 0.8, few, rare)), uScale * 0.011, uScale * mix(0.035, 0.1, uFall.y)) : 0.0;`,
  );
  m.vertexShader = v;
  paint(
    m,
    `
  vec2 o = (gl_PointCoord - 0.5) * 2.0;
  vec2 c = turned(vec2(dot(o, vFlakeAxis), dot(o, vec2(-vFlakeAxis.y, vFlakeAxis.x))), (vId - 0.5) * 1.3 / vStretch);
  float a = dab(c, min(0.62, 1.15 / vStretch)) * vA;
  if (a < 0.22) discard;
  vec3 col = mix(uFlake * 1.04 + vFlood, uFlakeHigh * mix(vec3(0.44, 0.49, 0.52), vec3(0.76, 0.81, 0.83), vId), vHigh);
  // under a dark sky the snow is the brightest thing in the air; against a bright one it stays grey
  col = mix(col, max(uVeil * mix(1.35, 1.9, vId), uFlake) + vFlood, vWhite * (1.0 - vHigh * smoothstep(0.48, 0.57, uVeil.g)));
  gl_FragColor = vec4(col, a);`,
    "varying float vA, vStretch, vHigh, vWhite;\nvarying vec2 vFlakeAxis;",
  );
}

function paintNearFlakes(m: THREE.ShaderMaterial): void {
  m.vertexShader = swap(
    m.vertexShader,
    "gl_PointSize = clamp(uScale * (0.05 + seed * 0.05) / max(d, 0.3), 1.0, 64.0);",
    "gl_PointSize = clamp(uScale * (0.024 + seed * 0.014) / max(d, 0.3), 1.0, uScale * 0.034);",
  );
  paint(
    m,
    `
  float a = dab(turned((gl_PointCoord - 0.5) * 2.0, vId * 6.2832), 0.6) * smoothstep(0.1, 0.5, vA);
  if (a < 0.22) discard;
  gl_FragColor = vec4(mix(uFlake, uFlakeHigh * 0.9, step(0.55, vId) * 0.6) + vFlood, a);`,
    "varying float vA;",
  );
}

const PUFF_F = `
float puff(vec2 c, float seed, float worn) {
  float r = length(c);
  float n = n2(c * 2.1 + seed) * 0.6 + n2(c * vec2(5.5, 3.5) + seed * 1.7) * 0.4;
  float body = 1.0 - r + (n - 0.5) * 0.75;
  float cut = mix(0.24, 0.86, worn);
  return smoothstep(cut, cut + 0.05, body) * (1.0 - smoothstep(0.93, 1.0, r));
}
`;

/** Chimney smoke in two tones. It thins by losing pieces, not by fading. */
function paintSmoke(m: THREE.ShaderMaterial): void {
  paint(
    m,
    `
  vec2 c = (gl_PointCoord - 0.5) * 2.0;
  float a = puff(c, vSeed, clamp(1.0 - vA * 1.05, 0.0, 1.0)) * 0.88;
  if (a < 0.22) discard;
  vec3 bulge = normalize(vec3(c.x, -c.y, sqrt(max(0.05, 1.0 - dot(c, c)))));
  float lit = smoothstep(0.02, 0.12, dot(bulge, vSun) + (n2(c * 3.0 + vSeed) - 0.5) * 0.7);
  float lamp = (1.0 - vLife) * (1.0 - vLife) * (0.35 + 0.65 * smoothstep(-0.1, 0.1, c.y));
  gl_FragColor = vec4(mix(uAirShade * vec3(0.66, 0.72, 0.75), uAirLit * 0.86, lit) + uLamp * vec3(0.3, 0.7, 1.0) * lamp, a);
  #include <fog_linear_fragment>`,
    `${PUFF_F}
uniform vec3 uLamp;
varying float vA, vLife, vSeed;
varying vec3 vSun;
#include <fog_pars_fragment>`,
  );
}

const SCRAP_PARS = "varying float vA;\n#include <fog_pars_fragment>";

/** Fine mist: thin washes that close up at the fan and come apart where the snow lands. The sizes fill no more of the picture than the game's own, near or far. */
function paintSnowCannon(m: THREE.ShaderMaterial): void {
  m.vertexShader = swap(m.vertexShader, "float size = 0.5 + life * 3.5;", "float size = 0.9 + life * 2.6;");
  m.vertexShader = swap(m.vertexShader, "float maxPx = 120.0;", "float maxPx = 112.0;");
  paint(
    m,
    `
  vec2 c = (gl_PointCoord - 0.5) * 2.0;
  float r = length(c);
  float a = 1.1 * vA * smoothstep(0.0, 0.85, (1.0 - r) * 1.15 + (n2(c * 2.3 + vId * 40.0) - 0.5) * 0.7) * (1.0 - smoothstep(0.7, 1.0, r));
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(uAirShade * 1.3, uAirLit * 2.0, smoothstep(0.8, -0.4, c.y)) + vFlood * 0.5, a);
  #include <fog_linear_fragment>`,
    SCRAP_PARS,
    "p.xz",
  );
  keepsTag(m);
}

/** A thin wash with a worn rim, so a face still shows behind it. */
function paintBreath(m: THREE.ShaderMaterial): void {
  m.vertexShader = swap(m.vertexShader, "uScale * aSize / d", "uScale * aSize * 0.85 / d");
  paint(
    m,
    `
  vec2 c = turned((gl_PointCoord - 0.5) * 2.0, vId * 6.2832);
  float worn = clamp(1.0 - vA * 3.0, 0.0, 1.0);
  float a = 0.4 * (1.0 - worn * worn) * smoothstep(0.0, 0.5, 1.0 - length(c) + (n2(c * 2.3 + vId * 40.0) - 0.6) * mix(0.5, 1.1, worn));
  if (a < 0.02) discard;
  gl_FragColor = vec4(uFlake * 1.25 + vFlood, a);
  #include <fog_linear_fragment>`,
    SCRAP_PARS,
  );
  keepsTag(m);
}

/** Clods of snow, shrinking as they fall apart. Light on the top and its own shade under it: over lying snow only the shade tells a clod from the ground. */
function paintSkiSpray(m: THREE.ShaderMaterial): void {
  const clods = Number(m.userData.clods);
  if (!(clods > 0)) throw new Error("painted: the ski spray does not say where its dust begins");
  m.vertexShader = swap(m.vertexShader, "varying float vA;", "varying float vA, vClod;");
  m.vertexShader = swap(
    m.vertexShader,
    "gl_PointSize = clamp(uScale * aSize / d, 0.0, 32.0);",
    `vClod = step(float(gl_VertexID), ${clods - 0.5});
          gl_PointSize = aAlpha > 0.0 ? clamp(uScale * aSize * mix(0.5, 1.1, smoothstep(0.0, 0.3, aAlpha)) / d, uScale * 0.005 * vClod, uScale * 0.065) : 0.0;`,
  );
  paint(
    m,
    `
  vec2 p = (gl_PointCoord - 0.5) * 2.0;
  float a = dab(turned(p, (vId - 0.5) * 2.4), 0.46) * smoothstep(0.0, 0.05, vA);
  if (a < 0.22) discard;
  float under = smoothstep(-0.1, 0.12, p.y + (vId - 0.5) * 0.4 + 0.25 * (1.0 - smoothstep(3.0, 9.0, vPx)));
  vec3 clod = mix(max(uAirLit * 1.5, uFlake * 0.85), uAirShade * vec3(0.6, 0.7, 0.8), under);
  gl_FragColor = vec4(mix(mix(uAirShade * 1.3, uAirLit, step(0.35, vId)), clod, vClod) + vFlood, a);
  #include <fog_linear_fragment>`,
    "varying float vA, vClod;\n#include <fog_pars_fragment>",
  );
}

function paintPuffs(m: THREE.ShaderMaterial): void {
  paint(
    m,
    `
  float a = dab(turned((gl_PointCoord - 0.5) * 2.0, vId * 6.2832), 0.68) * smoothstep(0.05, 0.4, vC.a);
  if (a < 0.22) discard;
  gl_FragColor = vec4(vC.rgb * mix(uAirShade, uAirLit, step(0.4, vId)), a);`,
    "varying vec4 vC;",
  );
}

function paintLight(m: THREE.ShaderMaterial, pars: string, light: string): void {
  Object.assign(m.uniforms, airLight, flood);
  m.vertexShader = vertexDab(m.vertexShader);
  m.fragmentShader = `${DAB_F}
${pars}
void main() {
  float a = dab(turned((gl_PointCoord - 0.5) * 2.0, 1.57 + (vId - 0.5) * 0.9), 0.5);
  if (a < 0.02) discard;
  gl_FragColor = vec4(${light}, a);
}`;
  keepsTag(m);
}

/** One program serves every puff, so all of them share these functions. */
const puffShader =
  (spray: boolean): THREE.Material["onBeforeCompile"] =>
  (shader) => {
    Object.assign(shader.uniforms, airLight, flood, { uSpray: { value: spray ? 1 : 0 } });
    const end = shader.vertexShader.lastIndexOf("}");
    shader.vertexShader = `${FLOOD_V}varying float vLump;\n${shader.vertexShader.slice(0, end)}  vFlood = floodAt(${NEAR_EYE});\n  vLump = rotation;\n}`;
    shader.fragmentShader = swap(
      swap(
        shader.fragmentShader,
        "void main() {",
        `#define vPx 1.0\n#define vId 0.5\n${DAB_F.replace("varying float vPx, vId;", "")}varying float vLump;\nuniform float uSpray;\nvoid main() {`,
      ),
      "#include <map_fragment>",
      `
  vec2 c = (vMapUv - 0.5) * 2.0;
  vec2 lump = turned(c, vLump * 9.0) + vLump * 5.0;
  float worn = clamp(1.0 - opacity * 1.9, 0.0, 1.0);
  float a = 0.88 * smoothstep(0.0, 0.07, 1.0 - length(c) + (n2(lump * 2.4) * 0.65 + n2(lump * 5.5) * 0.35 - 0.5) * 0.7 - mix(0.24, 0.86, worn));
  if (a < 0.22) discard;
  vec3 lump3 = mix(mix(uAirShade, uAirLit, 0.6) * 1.2, uAirLit * 1.4, smoothstep(-0.5, -0.4, turned(c, -vLump).y + (n2(c * 3.0) - 0.5) * 0.7));
  diffuseColor = vec4(mix(lump3, max(lump3, uFlake) * 1.55, uSpray) + vFlood, mix(a, max(a * min(opacity * 1.1, 0.55), 0.22), uSpray));`,
    );
  };

const looseDabs =
  (color: string): THREE.Material["onBeforeCompile"] =>
  (shader) => {
    Object.assign(shader.uniforms, airLight, flood);
    shader.vertexShader = vertexDab(shader.vertexShader);
    shader.fragmentShader = swap(
      swap(shader.fragmentShader, "void main() {", `${DAB_F}\nvoid main() {`),
      "#include <map_particle_fragment>",
      `
  float a = dab(turned((gl_PointCoord - 0.5) * 2.0, (vId - 0.5) * 2.4), 0.5);
  if (a < 0.22) discard;
  diffuseColor = vec4(${color} + vFlood, a);`,
    );
  };

/** Three strokes of gouache, one inside the other, redrawn ten times a second as in a drawn film. */
const PAINTED_FLAME: FlamePaint = {
  key: "-painted",
  beat: 10,
  code: `
  float grain = flameNoise( vec2( x * 5.0 + seed, up * tall * 1.6 - t * 1.9 ) ) - 0.5;
  float soft = max( fwidth( heat ), 0.02 );
  vec3 tone = mix( vec3( 0.74, 0.13, 0.025 ), vec3( 1.0, 0.36, 0.05 ), smoothstep( 0.0, soft, heat - 0.17 - 0.2 * up + grain * 0.12 ) );
  tone = mix( tone, vec3( 1.0, 0.76, 0.32 ), smoothstep( 0.0, soft, heat - 0.42 - 0.55 * up + grain * 0.12 ) );
  diffuseColor = vec4( tone, 0.96 * smoothstep( 0.0, soft, heat ) );
  if ( diffuseColor.a < 0.22 ) discard;`,
};

export const weather = {
  flames(m) {
    m.userData.flame = PAINTED_FLAME;
    hangs(m);
  },
  snowfall: paintFlakes,
  snowfallNear: paintNearFlakes,
  smoke: paintSmoke,
  cannonSpray: paintSnowCannon,
  breath: paintBreath,
  coldBreath(m) {
    m.visible = false;
  },
  skiSpray: paintSkiSpray,
  snowPuffs(m) {
    m.onBeforeCompile = puffShader(!!m.userData.spray);
    hangs(m);
  },
  looseSnow(m) {
    m.onBeforeCompile = looseDabs("mix(uAirShade * 1.3, uFlake, step(0.35, vId))");
    hangs(m);
  },
  waterDrops(m) {
    m.onBeforeCompile = looseDabs("mix(uAirShade * vec3(0.4, 0.55, 0.65), uFlake, step(0.75, vId))");
    m.customProgramCacheKey = () => "painted-drops";
    hangs(m);
  },
  spindrift(m) {
    m.fragmentShader = swap(
      m.fragmentShader,
      "gl_FragColor = vec4(uAmbient + uSun * (0.55 + 0.9 * glow), min(alpha, 0.85));",
      "gl_FragColor = vec4(uAmbient + uSun * 0.7, 0.75 * smoothstep(0.12, 0.2, alpha));",
    );
    keepsTag(m);
  },
  eventPuffs: paintPuffs,
  eventFlames(m) {
    paintLight(m, "varying vec4 vC;", "vC.rgb * vC.a");
  },
  /** Dabs that all lean the same way, as one hand would lay them. The show moves its sparks about in its list, so a dab cannot be turned by its number. */
  rocketSparks(m) {
    flatSparks(
      m,
      `float s = along().x;
      float a = spark( 0.85 + 0.15 * sin( s * 17.0 ) );
      gl_FragColor = vec4( vC * 1.05, a );`,
      { grow: 0.7, least: 0.0045 },
    );
    keepsTag(m);
  },
  rocketStreaks: (m) => void (m.visible = false),
  eventVeil(m) {
    repaint(m, (sh) => {
      sh.uniforms.uVeil = airLight.uVeil;
      sh.fragmentShader = swap(
        swap(sh.fragmentShader, "vec4 diffuseColor = vec4( diffuse, opacity );", "vec4 diffuseColor = vec4( uVeil, opacity );"),
        "void main() {",
        "uniform vec3 uVeil;\nvoid main() {",
      );
    });
    keepsTag(m);
  },
  lampHalos: keepsTag,
} satisfies ArtStyle["materials"];
