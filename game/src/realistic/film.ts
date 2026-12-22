import type * as THREE from "three";

/** How far the day has come, 0 at night to 1 in daylight; the sky sets it, the exposure follows it. */
export const DAY = { level: 1, cover: 0 };

export function filmBalance(out: THREE.Vector3, day: number, cover: number): void {
  const dim = 1 - day * day;
  const e = 1.95 + 0.35 * cover * day + dim * (cover > 0.5 ? 0.1 : -0.5);
  out.set(e * (1 - 0.08 * day * (1 - cover)), e * (1 + 0.02 * day), e * (1 + (0.08 - 0.06 * cover) * day));
}

/** A camera's response: AgX curve with a little contrast and colour put back, lens falloff and fine grain. */
export const FILM_GLSL = `
vec3 agxCurve(vec3 x) {
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 film(vec3 c, vec2 uv, float aspect, float time, vec3 balance) {
  const mat3 toRec = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
  const mat3 fromRec = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
  const mat3 inset = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
  const mat3 outset = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
  c *= balance;
  vec2 d = (uv - 0.5) * vec2(aspect, 1.0);
  c *= 1.0 / pow(1.0 + 0.16 * dot(d, d), 2.0);
  c = inset * (toRec * c);
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
  c = agxCurve(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = pow(max(c, 0.0), vec3(1.35));
  float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = l2 + (c - l2) * 1.28;
  c = clamp(fromRec * pow(max(outset * c, 0.0), vec3(2.2)), 0.0, 1.0);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(0.41666)) - 0.055, step(0.0031308, c));
  float n = fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) + fract(sin(dot(gl_FragCoord.xy + time, vec2(39.346, 11.135))) * 24634.6345) - 1.0;
  return c + n * mix(0.014, 0.005, l);
}
`;
