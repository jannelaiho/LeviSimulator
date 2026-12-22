export const RETRO_SURFACE = `
if (uIsBase > 0.5 && uDetailR > 0.0 && max(abs(vWPos.x - uOff.x), abs(vWPos.z - uOff.y)) < uDetailR - 6.0) discard;
float dist = length(vWPos.xz - cameraPosition.xz);
float rt = 0.125 * exp2(floor(log2(max(dist / 14.0, 1.0))));
vec2 tx = floor(vWPos.xz / rt);
vec2 wp = (tx + 0.5) * rt;
vec2 suv = (wp + uHalf) / (2.0 * uHalf);
vec4 sm = texture2D(uSurf, suv);
vec2 pdv = sm.rg * 2.0 - 1.0;
float h1 = rHash(vec3(tx, 1.0)), h2 = rHash(vec3(floor(tx / 3.0), 2.0)), h3 = rHash(vec3(floor(wp / 2.0), 3.0));
float lake = step(0.5, texture2D(uLake, suv).r);
float pcov = step(0.54, length(pdv) + (h2 - 0.5) * 0.1);
float road = sm.b;
float rmask = step(0.07, road + (h1 - 0.5) * 0.05) * (1.0 - lake);
float yard = texture2D(uYard, suv).r;
float fr = clamp(texture2D(uForest, suv).r * uForestGain, 0.0, 1.0);
float slope = 1.0 - clamp(vWN.y, 0.0, 1.0);
vec3 surfN = vec3(0.0);
vec3 cA = vec3(0.84, 0.85, 0.94), cB = vec3(0.36, 0.50, 0.88);
float pick = nz(wp / 9.0) * 0.6 + h1 * 0.28 + h2 * 0.2;
vec3 col = pick > 0.66 ? cB : pick > 0.52 ? mix(cA, cB, 0.4) : cA;
col = mix(col, vec3(0.34, 0.46, 0.80), 0.5 * step(0.42, fr + (h2 - 0.5) * 0.3) * (1.0 - pcov));
float tread = step(0.62, yard * 0.6 + sm.a * 0.6 + h2 * 0.35 + h1 * 0.12);
col = mix(col, vec3(0.50, 0.54, 0.70), tread * 0.7);
if (pcov > 0.5) {
  float th = atan(pdv.y, pdv.x) * 0.5;
  vec2 perp = vec2(-sin(th), cos(th));
  float a = dot(vWPos.xz, perp);
  float stripe = step(0.5, fract(a / (rt * 5.0)));
  float lane = step(0.5, fract(a / 9.0));
  col = mix(vec3(0.84, 0.87, 0.96), vec3(0.42, 0.56, 0.90), stripe * mix(0.5, 0.25, smoothstep(20.0, 90.0, dist))) * (0.94 + 0.08 * lane);
  float bumps = step(0.93, h2) * (1.0 - stripe);
  col = mix(col, vec3(1.0), bumps * 0.5);
}
if (rmask > 0.5) {
  float rut = max(step(abs(road - 0.34), 0.06), step(abs(road - 0.72), 0.06));
  col = mix(vec3(0.52, 0.53, 0.62), vec3(0.32, 0.31, 0.36), rut * step(0.25, h1));
  col *= 0.86 + 0.28 * floor(h2 * 4.0) / 3.0;
}
if (lake > 0.5) col = mix(vec3(0.30, 0.52, 0.78), vec3(0.62, 0.78, 0.95), step(0.55, nz(wp / 14.0) + (h2 - 0.5) * 0.25));
col = mix(col, vec3(0.24, 0.26, 0.36) * (0.8 + 0.4 * h2), step(0.42, slope + (h3 - 0.5) * 0.12) * (1.0 - pcov));
diffuseColor.rgb = col * mix(0.95, 0.72, clamp(directionalLights[0].color.g - 0.6, 0.0, 1.0));
`;

export const RETRO_EMISSIVE = `
vec2 glow2 = texture2D(uGlowMap, suv).rg;
totalEmissiveRadiance += diffuseColor.rgb * villageLight(wp, uGlowStrength) * (1.0 - lake);
float pool = floor(glow2.r * glow2.r * 6.0 + h1) / 6.0;
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.62, 0.26) * pool * uGlowStrength * 1.2;
totalEmissiveRadiance += diffuseColor.rgb * vec3(0.8, 0.9, 1.0) * glow2.g * glow2.g * uGlowStrength;
`;
