/** The moon as a round disc on the screen, also at the edge of the picture. `ray`, `moon` and `sun` are directions in view space, `r` the radius as a slope. Returns the place on the disc (1 at its rim), how far inside the sunlit part it lies, and whether the moon is in front of the camera. */
export const MOON_GLSL = `
// how far \`ray\` lies from the middle of a disc that is round on the screen, as a slope; both in view space
float offDisc(vec3 ray, vec3 at) {
  return at.z > -0.2 || ray.z > -0.05 ? 9.0 : length(ray.xy / -ray.z - at.xy / -at.z);
}
vec4 moonDisc(vec3 ray, vec3 moon, vec3 sun, float r) {
  if (moon.z > -0.2 || ray.z > -0.05) return vec4(9.0, 9.0, -9.0, 0.0);
  vec2 c = moon.xy / -moon.z;
  vec2 p = (ray.xy / -ray.z - c) / r;
  float full = -dot(sun, moon);
  vec3 across = sun - moon * dot(sun, moon);
  vec2 way = normalize(across.xy + c * across.z + vec2(1e-5));
  float lit = dot(p, way) * sqrt(max(1.0 - full * full, 0.0)) + sqrt(max(1.0 - dot(p, p), 0.0)) * full;
  return vec4(p, lit, 1.0);
}
// the dark seas as one sees them from the ground, turned towards us in every phase
float moonSeas(vec2 p) {
  float a = length((p - vec2(-0.34, 0.24)) * vec2(1.0, 0.8)) - 0.33;
  float b = length((p - vec2(0.27, 0.36)) * vec2(0.9, 1.2)) - 0.24;
  float c = length((p - vec2(0.44, -0.02)) * vec2(1.3, 0.9)) - 0.23;
  return min(a, min(b, c));
}
`;
