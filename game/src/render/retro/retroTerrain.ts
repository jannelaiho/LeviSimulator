export const RETRO_SURFACE = `
if (uIsBase > 0.5 && uDetailR > 0.0 && max(abs(vWPos.x - uOff.x), abs(vWPos.z - uOff.y)) < uDetailR - 6.0) discard;
float dist = length(vWPos.xz - cameraPosition.xz);
float rt = 0.125 * exp2(floor(log2(max(dist / 14.0, 1.0))));
vec2 tx = floor(vWPos.xz / rt);
vec2 wp = (tx + 0.5) * rt;
vec2 suv = (wp + uHalf) / (2.0 * uHalf);
vec4 sm = texture2D(uSurf, suv);
vec2 pdv = sm.rg * 2.0 - 1.0;
float h1 = rHash(vec3(tx, 1.0)), h2 = rHash(vec3(floor(tx / 3.0), 2.0));
float lake = step(0.5, texture2D(uLake, suv).r);
float pcov = step(0.54, length(pdv));
float road = sm.b;
float rmask = step(0.07, road + (h2 - 0.5) * 0.05) * (1.0 - lake);
float yard = texture2D(uYard, suv).r;
float slope = 1.0 - clamp(vWN.y, 0.0, 1.0);
vec3 surfN = vec3(0.0);
float drift = nz(wp / vec2(3.0, 11.0)) * 0.7 + nz(wp / 1.9) * 0.3;
vec3 col = vec3(0.70, 0.75, 0.76) * (drift > 0.6 ? 0.72 : 1.0);
float tread = step(0.62, yard * 0.6 + sm.a * 0.6 + h2 * 0.3);
col = mix(col, vec3(0.40, 0.38, 0.35), tread * 0.75);
if (pcov > 0.5) {
  float th = atan(pdv.y, pdv.x) * 0.5;
  float a = dot(vWPos.xz, vec2(-sin(th), cos(th)));
  float cord = step(0.62, fract(a / max(0.42, rt * 3.0)));
  float seam = step(fract(a / 5.4), 0.05);
  col = vec3(0.78, 0.82, 0.82) * (1.0 - 0.3 * cord * (1.0 - smoothstep(14.0, 50.0, dist))) * (1.0 - 0.45 * seam);
}
if (rmask > 0.5) {
  float rut = max(step(abs(road - 0.34), 0.08), step(abs(road - 0.72), 0.08));
  col = mix(vec3(0.36, 0.33, 0.30), vec3(0.15, 0.14, 0.14), rut);
}
if (lake > 0.5) col = vec3(0.26, 0.32, 0.36);
col = mix(col, vec3(0.20, 0.22, 0.24), step(0.42, slope) * (1.0 - pcov));
diffuseColor.rgb = col;
`;

export const RETRO_EMISSIVE = `
vec2 glow2 = texture2D(uGlowMap, suv).rg;
totalEmissiveRadiance += diffuseColor.rgb * villageLight(wp, uGlowStrength) * vec3(0.95, 0.5, 0.16) * (1.0 - lake);
float pool = floor(glow2.r * glow2.r * 5.0 + 0.35) / 5.0;
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.46, 0.09) * pool * uGlowStrength * 1.5;
vec2 mast = floor(wp / 42.0);
vec2 mastAt = (mast + 0.3 + 0.4 * vec2(rHash(vec3(mast, 4.0)), rHash(vec3(mast, 5.0)))) * 42.0;
float throwR = length((wp - mastAt) * vec2(1.0, 0.8)) / 27.0;
float flood = max(floor(glow2.g * glow2.g * 5.0 + 0.4) / 5.0, max(pcov, step(length(wp - vec2(-1377.0, -1540.0)), 95.0) * (1.0 - rmask)) * floor(clamp(1.25 - throwR, 0.0, 1.0) * 5.0 + 0.5) / 5.0 * 0.62);
flood = min(flood, 0.46);
totalEmissiveRadiance += diffuseColor.rgb * vec3(0.74, 0.92, 0.90) * flood * uGlowStrength * 1.3;
`;
