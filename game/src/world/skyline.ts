import * as THREE from "three";
import data from "../../../places/levi/skyline.json" with { type: "json" };

export const PLAIN = data.plain;
const BARE_LIFT = 0.4;
const RING_COUNT = data.rings.length;
const RING_RADIUS = data.rings.map((r) => (r.distance.reduce((sum, d) => sum + d, 0) / r.distance.length) * 100);

export function skylineStretch(metres: number): number {
  return 1.3 + 3.4 * THREE.MathUtils.smoothstep(metres, 5000, 32000);
}

const stretched = (height: number, metres: number) => PLAIN + (height - PLAIN + BARE_LIFT * Math.max(height - data.treeLine, 0)) * skylineStretch(metres);

export function makeSkylineTexture(): THREE.DataTexture {
  const n = data.rings[0].height.length;
  const px = new Uint16Array(n * RING_COUNT * 4);
  const half = THREE.DataUtils.toHalfFloat;
  data.rings.forEach((ring, row) => {
    const top = ring.height.map((h, i) => stretched(h, ring.distance[i] * 100));
    for (let i = 0; i < n; i++) {
      const metres = ring.distance[i] * 100;
      const across = (4 * Math.PI * metres) / n;
      const k = (row * n + i) * 4;
      px[k] = half(top[i]);
      px[k + 1] = half(metres / 1000);
      px[k + 2] = half(stretched(data.treeLine, metres));
      px[k + 3] = half((top[(i + 1) % n] - top[(i + n - 1) % n]) / across);
    }
  });
  const tex = new THREE.DataTexture(px, n, RING_COUNT, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Slope of the highest painted land in the direction (wayX, wayZ), a unit vector: what the shader below draws there. */
export function skylineSlope(x: number, y: number, z: number, wayX: number, wayZ: number): number {
  let best = -1;
  for (let i = 0; i < RING_COUNT; i++) {
    const ring = data.rings[i];
    const n = ring.height.length;
    const turn = Math.atan2(x + wayX * RING_RADIUS[i], -(z + wayZ * RING_RADIUS[i])) / (2 * Math.PI);
    const at = ((Math.round(turn * n - 0.5) % n) + n) % n;
    const metres = ring.distance[at] * 100;
    const range = Math.max(metres - (x * wayX + z * wayZ), 1500);
    best = Math.max(best, (stretched(ring.height[at], metres) - y) / range);
  }
  return best;
}

/** Needs the sky's `vnoise` and colour uniforms. `dir` is the view ray; returns the sky colour with the land painted over it. */
export const SKYLINE_GLSL = `
uniform sampler2D uSkyline;
uniform vec3 uEye;
const float SKYLINE_TOP = 0.25;
const float SKYLINE_PLAIN = ${PLAIN.toFixed(1)};
float farHaze(float range) {
  return 1.0 - exp(-range / 60000.0);
}
const int FELL_RINGS = ${RING_COUNT};
struct Fell {
  float top;
  float treeLine;
  float lean;
  float range;
  float turn;
  float radius;
};
// the land of one ring, 0 nearest, seen in the direction way
Fell fellAt(int i, vec2 way) {
  float radius = ${RING_RADIUS.slice(0, -1)
    .map((r, i) => `i == ${i} ? ${r.toFixed(1)} : `)
    .join("")}${RING_RADIUS[RING_COUNT - 1].toFixed(1)};
  vec2 at = uEye.xz + way * radius;
  float turn = atan(at.x, -at.y) / 6.2831853;
  vec4 s = texture2D(uSkyline, vec2(turn, (float(i) + 0.5) / ${RING_COUNT.toFixed(1)}));
  return Fell(s.r, s.b, s.a, max(s.g * 1000.0 - dot(uEye.xz, way), 1500.0), turn, radius);
}
// noise around the horizon that meets itself due south, where turn jumps from 0.5 to -0.5
float roundNoise(float turn, float cells, float row) {
  float here = vnoise(vec2(turn * cells, row));
  if (turn < 0.46) return here;
  return mix(here, vnoise(vec2((turn - 1.0) * cells, row)), smoothstep(0.46, 0.5, turn));
}
vec3 skyline(vec3 col, vec3 dir, vec2 way, vec3 haze) {
  float slope = dir.y / max(length(dir.xz), 1e-3);
  vec2 sunWay = normalize(uSunDir.xz + vec2(1e-4));
  float facing = -dot(way, sunWay);
  float across = dot(vec2(-way.y, way.x), sunWay);
  vec3 forest = mix(uMid, uZenith, 0.5) * vec3(0.44, 0.48, 0.42);
  vec3 snow = mix(uMid, uHorizon, 0.8) + vec3(0.02, 0.035, 0.07) * uMoonAmt * (1.0 - uSunAmt);
  vec3 sunlit = mix(snow, mix(vec3(1.0, 0.98, 0.95), uGlow, 0.35), min(uSunAmt, 1.0) * 0.9);
  vec3 plain = haze;
  if (slope < 0.0) {
    float reach = max(uEye.y - SKYLINE_PLAIN, 8.0) / -slope;
    vec2 at = uEye.xz + way * reach;
    float open = smoothstep(0.6, 0.8, vnoise(at * vec2(0.0013, 0.0019)) * 0.6 + vnoise(at * 0.0051) * 0.4);
    float stand = vnoise(at * vec2(0.0006, 0.0009) + 7.0);
    float fade = exp(-reach / 7000.0);
    open = mix(0.14, open * 0.6 + stand * 0.2, fade);
    plain = mix(mix(forest, mix(snow, sunlit, 0.5), open), haze, farHaze(reach) * 0.85 + 0.15);
  }
  for (int i = FELL_RINGS - 1; i >= 0; i--) {
    Fell f = fellAt(i, way);
    float range = f.range;
    float y = uEye.y + slope * range;
    float soft = range * 0.0011;
    float cover = 1.0 - smoothstep(f.top - soft, f.top + soft * 0.6, y);
    if (cover <= 0.0) continue;
    float rough = vnoise(vec2(f.turn * f.radius * 0.012, y * 0.008));
    float bare = smoothstep(-0.12, 0.12, (y - f.treeLine) / max(f.treeLine - SKYLINE_PLAIN, 1.0) + (rough - 0.5) * 0.5);
    float light = clamp(0.5 + 0.4 * facing - 1.6 * f.lean * across + (rough - 0.5) * 0.3, 0.0, 1.0);
    vec3 land = mix(forest * (0.85 + 0.3 * rough), mix(snow, sunlit, light), bare);
    float mist = farHaze(range);
    mist += (1.0 - mist) * 0.4 * exp(-max(y - SKYLINE_PLAIN, 0.0) / 220.0);
    land = mix(land, haze, mist);
    land = mix(plain, land, smoothstep(SKYLINE_PLAIN - 20.0, SKYLINE_PLAIN + 40.0, y));
    col = mix(col, land, cover * uRidge);
  }
  return col;
}
`;
