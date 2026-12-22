import * as THREE from "three";

const PARS = `
#ifdef USE_FOG
float rsHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float rsNoise(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rsHash(i), rsHash(i + vec3(1, 0, 0)), f.x), mix(rsHash(i + vec3(0, 1, 0)), rsHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(rsHash(i + vec3(0, 0, 1)), rsHash(i + vec3(1, 0, 1)), f.x), mix(rsHash(i + vec3(0, 1, 1)), rsHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
vec3 rsBump(vec3 n, vec3 p, float h, float face) {
  vec3 sx = dFdx(p), sy = dFdy(p);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  return normalize(abs(det) * n - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
}
#endif
`;

/** Weathers every plain painted surface: wood grain, stains and frost on walls, lumpy bright snow on snow. */
const SURFACE = `
#if defined(USE_FOG) && !defined(NO_WEATHER)
if (opacity > 0.99) {
  vec3 rp = vFogWorld, rn = transpose(mat3(viewMatrix)) * normal;
  float rd = distance(rp, cameraPosition);
  float rpx = max(length(fwidth(rp)), 1.0e-4);
  vec3 rc = diffuseColor.rgb;
  float hi = max(rc.r, max(rc.g, rc.b)), lo = min(rc.r, min(rc.g, rc.b));
  float isSnow = smoothstep(0.56, 0.74, lo) * (1.0 - smoothstep(0.16, 0.3, (hi - lo) / max(hi, 0.01)));
  float glowing = step(0.02, dot(totalEmissiveRadiance, vec3(1.0)));
  float h = 0.0;
  float f1 = 1.0 - smoothstep(0.04, 0.16, rpx), f2 = 1.0 - smoothstep(0.01, 0.045, rpx), f3 = 1.0 - smoothstep(0.002, 0.009, rpx);
  if (isSnow > 0.01) {
    float a = rsNoise(rp * 3.1), b = rsNoise(rp * 11.0 + 5.0), c = rsNoise(rp * 37.0);
    h = (a * 0.16 * f1 + b * 0.05 * f1 + c * 0.012 * f2) * isSnow;
    vec3 sc = vec3(0.86, 0.875, 0.9) * (0.9 + 0.14 * a * b * 2.0);
    rc = mix(rc, sc, isSnow);
  }
  if (isSnow < 0.99) {
    float k = 1.0 - isSnow;
    float wall = 1.0 - smoothstep(0.35, 0.6, abs(rn.y));
    vec3 t = normalize(vec3(rn.z, 0.0, -rn.x) + 1.0e-4);
    float u = dot(rp, t);
    float broad = rsNoise(vec3(u * 0.7, rp.y * 0.35, 2.0)), run = rsNoise(vec3(u * 5.0, rp.y * 0.5, 7.0));
    float grain = rsNoise(vec3(u * 90.0, rp.y * 5.0, u * 3.0)), fine = rsNoise(rp * 140.0), blot = rsNoise(rp * 6.0);
    float g2 = mix(blot, grain, wall);
    float l = dot(rc, vec3(0.3, 0.59, 0.11));
    rc = max(mix(vec3(l), rc, 0.6), 0.0);
    rc *= mix(1.0, 0.5 + 0.55 * broad + 0.45 * run, k * f1 * mix(0.6, 1.0, wall));
    rc *= mix(1.0, 0.6 + 0.8 * g2, k * f2);
    rc *= mix(1.0, 0.9 + 0.2 * fine, k * f3);
    h += (g2 * 0.004 * f2 + fine * 0.0004 * f3) * k;
    // frost clings to edges that look up, and drifts against surfaces in the cold shade
    float frost = smoothstep(0.35, 0.95, rn.y) * smoothstep(0.35, 0.75, blot * 0.6 + rsNoise(rp * 23.0) * 0.4) * (1.0 - glowing);
    rc = mix(rc, vec3(0.8, 0.83, 0.87), frost * 0.55 * k);
  }
  normal = rsBump(normal, -vViewPosition, h, faceDirection);
  diffuseColor.rgb = rc;
}
#endif
`;

export function patchSurfaces(): void {
  const chunks = THREE.ShaderChunk as Record<string, string>;
  chunks.real_surface = SURFACE;
  const lib = THREE.ShaderLib.lambert;
  lib.fragmentShader = lib.fragmentShader
    .replace("#include <clipping_planes_pars_fragment>", `#include <clipping_planes_pars_fragment>\n${PARS}`)
    .replace("#include <lights_lambert_fragment>", "#include <real_surface>\n\t#include <lights_lambert_fragment>");
}
