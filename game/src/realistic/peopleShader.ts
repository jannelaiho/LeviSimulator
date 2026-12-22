export const DEPTH_SKIN = "real-depth";

export const PERSON_PARS_V = `
attribute vec4 aBone, aWeight, aTag;
attribute vec4 iJacket, iPants, iHat, iBoot, iSkin;
uniform highp sampler2D uBones;
varying vec3 vRest;
varying vec2 vDet;
varying vec4 vJacket, vPants, vHat, vBoot, vSkinC;
varying float vAO;
flat varying float vKind;
mat4 personBone(float b) {
  int y = int(iJacket.w + 0.5), x = int(b + 0.5) * 3;
  vec4 r0 = texelFetch(uBones, ivec2(x, y), 0), r1 = texelFetch(uBones, ivec2(x + 1, y), 0), r2 = texelFetch(uBones, ivec2(x + 2, y), 0);
  return mat4(r0.x, r1.x, r2.x, 0.0, r0.y, r1.y, r2.y, 0.0, r0.z, r1.z, r2.z, 0.0, r0.w, r1.w, r2.w, 1.0);
}
mat4 personSkin() {
  // byte weights rarely sum to exactly one, and crowds are drawn far from the origin, where that shows
  vec4 w = aWeight / dot(aWeight, vec4(1.0));
  return personBone(aBone.x) * w.x + personBone(aBone.y) * w.y + personBone(aBone.z) * w.z + personBone(aBone.w) * w.w;
}
vec3 personPlace() {
  vec3 p = position.xyz * 3.0;
  vRest = p;
  vDet = uv;
  vKind = aTag.x;
  vAO = aTag.z / 255.0;
  vJacket = iJacket; vPants = iPants; vHat = iHat; vBoot = iBoot; vSkinC = iSkin;
  if (aTag.y > 0.5 && abs(aTag.y - iPants.w) > 0.5) return vec3(0.0, -1.0e4, 0.0);
  return (personSkin() * vec4(p, 1.0)).xyz;
}
`;

export const FABRIC_PARS_F = `
varying vec3 vRest;
varying vec2 vDet;
varying vec4 vJacket, vPants, vHat, vBoot, vSkinC;
varying float vAO;
flat varying float vKind;
float ph(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float pn(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(ph(i), ph(i + vec3(1, 0, 0)), f.x), mix(ph(i + vec3(0, 1, 0)), ph(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(ph(i + vec3(0, 0, 1)), ph(i + vec3(1, 0, 1)), f.x), mix(ph(i + vec3(0, 1, 1)), ph(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// tilts the normal by a height given in metres
vec3 bumpBy(vec3 n, float h, float face) {
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
`;

export const FABRIC_F = `
{
  float k = vKind, h = 0.0;
  if (abs(vRest.x) < 0.0125 && vRest.z < -0.1 && vRest.y < 0.85 && (k < 0.5 || abs(k - 9.0) < 0.5)) discard;
  float px = max(length(fwidth(vRest)), 1.0e-5);
  float fine = 1.0 - smoothstep(0.0004, 0.0016, px), mid = 1.0 - smoothstep(0.003, 0.012, px);
  vec3 c = vec3(0.03);
  float rough = 0.7, metal = 0.0, snowy = 0.0;
  float grain = pn(vRest * 420.0);
  if (k < 0.5) {
    vec3 dark = vPants.rgb * 0.8 + 0.006;
    float pat = vBoot.w > 0.9 ? 0.95 : vBoot.w > 0.5 ? 0.3 : fract(vHat.w * 7.13);
    float yoke = vDet.y < 1.99 ? vDet.y - (1.335 + 0.035 * cos(vDet.x * 9.0)) : (vDet.y < 2.99 ? (2.075 - vDet.y) : (vDet.y < 3.9 ? 1.0 : -1.0));
    float sidep = vDet.y < 1.99 ? 0.035 - abs(abs(vDet.x) - 0.265) : -1.0;
    float d = pat < 0.7 ? yoke : (pat < 0.86 ? sidep : -1.0);
    c = mix(vJacket.rgb, vBoot.w > 0.9 ? vJacket.rgb : dark, smoothstep(-0.0006, 0.0006, d));
    float seam = exp(-pow(d / 0.0022, 2.0));
    float st = step(0.35, fract((vDet.x + vDet.y) * 260.0)) * (exp(-pow((d - 0.006) / 0.0007, 2.0)));
    h -= seam * 0.0011 * mid;
    c *= 1.0 - 0.35 * seam * mid;
    c = mix(c, c * 1.35 + 0.01, st * fine * 0.7);
    // crumpled shell fabric over the simulated folds
    float w1 = pn(vRest * vec3(17.0, 44.0, 17.0) + 3.0), w2 = pn(vRest * vec3(48.0, 96.0, 48.0));
    h += (w1 * 0.009 + w2 * 0.0026) * mid;
    c *= 0.86 + 0.2 * w1 + 0.08 * w2;
    h += sin(vDet.x * 5200.0) * sin(vDet.y * 5200.0) * 0.00005 * fine;
    rough = 0.56 + 0.12 * grain;
    c *= 0.94 + 0.1 * pn(vRest * 9.0);
  } else if (k < 1.5) {
    c = vPants.rgb;
    float w1 = pn(vRest * vec3(19.0, 34.0, 19.0) + 9.0), w2 = pn(vRest * vec3(50.0, 80.0, 50.0));
    h += (w1 * 0.009 + w2 * 0.0024) * mid;
    c *= 0.86 + 0.25 * w1;
    float seam = exp(-pow((abs(abs(vDet.x) - 0.133)) / 0.0016, 2.0));
    h -= seam * 0.0012 * mid;
    c *= 1.0 - 0.3 * seam * mid;
    h += sin((vDet.x + vDet.y) * 3600.0) * 0.00007 * fine;
    rough = 0.66 + 0.12 * grain;
    c *= 0.9 + 0.16 * pn(vRest * 11.0);
    snowy = vBoot.w > 0.5 && vBoot.w < 0.9 ? smoothstep(0.66, 0.2, vRest.y) * 0.85 : smoothstep(0.34, 0.1, vRest.y) * 0.55;
  } else if (k < 2.5) {
    // rib knit: each wale is a column of stacked V stitches
    float wales = vDet.x * 104.0, col = floor(wales), u = fract(wales) - 0.5;
    float row = (vDet.y - abs(u) * 0.0125) * 230.0;
    float v = fract(row) - 0.5;
    float rib = 0.5 + 0.5 * cos(wales * 3.14159);
    float yarn = (1.0 - pow(abs(u) * 2.0, 2.0)) * (0.6 + 0.4 * cos(v * 6.2832));
    float fk = 1.0 - smoothstep(0.0012, 0.004, px);
    h += (rib * 0.0022 + yarn * 0.0013) * fk + grain * 0.0003 * fine;
    c = vHat.rgb * mix(1.15, 0.7 + 0.95 * yarn * (0.55 + 0.45 * rib), fk);
    rough = 0.95;
    snowy = 0.12;
  } else if (k < 3.5) {
    c = vec3(0.022, 0.023, 0.026) * (0.8 + 0.5 * grain);
    float cr = abs(pn(vRest * vec3(150.0, 90.0, 150.0)) - 0.5);
    h += cr * 0.0016 * mid + grain * 0.0002 * fine;
    rough = 0.5 + 0.15 * grain;
  } else if (k < 4.5) {
    c = mix(vBoot.rgb, vec3(0.2, 0.115, 0.055), 0.65) * (0.75 + 0.45 * pn(vRest * 38.0));
    h += (pn(vRest * 260.0) * 0.0005 + abs(pn(vRest * 70.0) - 0.5) * 0.0014) * mid;
    rough = 0.72;
    snowy = 0.45;
  } else if (k < 5.5) {
    c = vec3(0.018); rough = 0.85; snowy = 0.75;
  } else if (k < 6.5) {
    float g = vDet.y - 8.0;
    c = mix(vec3(0.95, 0.42, 0.12), vec3(0.75, 0.2, 0.42), smoothstep(-0.035, 0.04, g)); rough = 0.09; metal = 0.92;
  } else if (k < 7.5) {
    c = vec3(0.02); rough = 0.42;
  } else if (k < 8.5) {
    c = vec3(0.035) * (0.7 + 0.6 * step(0.5, fract(vDet.x * 420.0))); rough = 0.85;
    h += sin(vDet.x * 2600.0) * 0.0002 * fine;
  } else if (k < 9.5) {
    float t = fract(vDet.y * 330.0), side = step(0.0, vDet.x) * 0.5;
    float tooth = step(fract(t + side), 0.55) * step(abs(vDet.x), 0.0024);
    c = mix(vec3(0.016), vec3(0.07), tooth); rough = 0.45; metal = 0.2 * tooth;
    h += tooth * 0.0009 * fine;
  } else if (k < 10.5) {
    c = mix(vec3(0.5, 0.5, 0.49), vBoot.rgb, 0.25) * (0.94 + 0.08 * pn(vRest * 30.0)); rough = 0.33;
    float line = exp(-pow((vRest.y - 0.112) / 0.0018, 2.0));
    h -= line * 0.0016 * mid; c *= 1.0 - 0.5 * line * mid; snowy = 0.3;
  } else if (k < 11.5) {
    c = vec3(0.42); rough = 0.35; metal = 0.9;
  } else {
    c = vec3(0.028, 0.03, 0.036) * (0.7 + 0.6 * grain); rough = 0.98; h += grain * 0.0006 * mid;
  }
  if (k > 5.5 && k < 8.5 && vRest.y > 1.5 && vPants.w < 1.5 && fract(vHat.w * 3.7) < 0.8) discard;
  if (k > 14.5) { c = vec3(0.022) * (0.7 + 0.6 * grain); rough = 0.95; }
  else if (k > 13.5) {
    // helmet shell from the hire fleet: dulled lacquer, scrapes through to the primer, one faded stripe
    float scr = smoothstep(0.74, 0.78, pn(vec3(vDet.x * 90.0, vDet.y * 620.0, 4.0)) * 0.5 + pn(vRest * 26.0) * 0.5);
    c = mix(vec3(0.46, 0.45, 0.41), vec3(0.13, 0.045, 0.035), smoothstep(0.0006, -0.0006, abs(abs(vDet.x - 0.408) - 0.022) - 0.008));
    c *= 0.86 + 0.2 * pn(vRest * 33.0);
    c = mix(c, vec3(0.14, 0.14, 0.13), scr * 0.55);
    rough = 0.34 + 0.4 * scr; h = -scr * 0.0004;
  }
  else if (k > 12.5) { c = mix(vec3(0.2, 0.18, 0.15), vec3(0.62, 0.6, 0.56), fract(vDet.x * 9.7)); rough = 0.6; h = 0.0; }
  // years of use: sun-bleached shoulders, grease at the cuffs, pockets and thighs, pale scuffs on the knees
  if (k < 1.5) {
    float wear = mix(0.45, 1.0, vBoot.w);
    float big = pn(vRest * 5.0 + vHat.w * 31.0), sml = pn(vRest * 23.0 + 7.0);
    float shoulder = k < 0.5 ? smoothstep(1.32, 1.46, vRest.y) : 0.0;
    c = mix(c, vec3(dot(c, vec3(0.33))) * 1.5 + 0.012, (0.35 * shoulder + 0.22 * big) * wear);
    float front = smoothstep(0.02, -0.08, vRest.z);
    float zone = k < 0.5 ? max(smoothstep(1.12, 0.92, vRest.y) * front, smoothstep(0.16, 0.24, abs(vRest.x)) * smoothstep(1.1, 0.98, vRest.y)) : front * smoothstep(0.42, 0.6, vRest.y) * smoothstep(0.92, 0.78, vRest.y);
    float grease = smoothstep(0.48, 0.66, big * 0.55 + sml * 0.35 + zone * 0.26) * zone * wear;
    float spot = smoothstep(0.80, 0.86, pn(vRest * 41.0 + 3.0)) * wear * front;
    c = mix(c, vec3(0.012, 0.011, 0.010), clamp(grease * 0.72 + spot * 0.5, 0.0, 0.85));
    rough = mix(rough, 0.42, grease * 0.6);
    float knee = k > 0.5 ? exp(-pow((vRest.y - 0.5) / 0.075, 2.0)) * front : 0.0;
    c = mix(c, vec3(0.16, 0.15, 0.14), knee * smoothstep(0.35, 0.7, sml) * 0.6 * wear);
    if (vBoot.w > 0.9) {
      float band = k < 0.5 ? (vDet.y < 1.99 ? 0.026 - abs(vDet.y - 1.17) : 0.022 - abs(vDet.y - 2.17)) : 0.024 - abs(vDet.y - 4.36);
      float tape = smoothstep(-0.0004, 0.0004, band);
      float weave = 0.92 + 0.08 * sin(vDet.x * 1400.0) * sin(vDet.y * 1400.0) * fine;
      float peel = smoothstep(0.62, 0.7, pn(vRest * 30.0 + 11.0));
      vec3 silver = vec3(0.36, 0.37, 0.36) * weave * (0.65 + 0.5 * sml) * (1.0 - 0.6 * grease);
      c = mix(c, mix(silver, c * 1.25, peel * 0.8), tape);
      rough = mix(rough, 0.38, tape * (1.0 - peel));
      float hem = exp(-pow((band - 0.002) / 0.0008, 2.0));
      h += tape * 0.0006 * mid; c *= 1.0 - 0.3 * hem * fine;
    }
  }
  if (k > 2.5 && k < 3.5 && vBoot.w > 0.5) { c = mix(vec3(0.2, 0.13, 0.07), vec3(0.03, 0.025, 0.02), smoothstep(0.35, 0.7, pn(vRest * 32.0) * 0.7 + grain * 0.3)); rough = 0.75; }
  float ao = mix(1.0, vAO, 0.9);
  normal = bumpBy(normal, h, faceDirection);
  // a dusting of snow where it would really settle: low on the legs, in the seams of the boots
  float sn = snowy * smoothstep(0.46, 0.78, pn(vRest * 46.0) * 0.55 + pn(vRest * 140.0) * 0.3 + (1.0 - smoothstep(0.02, 0.14, vRest.y)) * 0.35);
  c = mix(c, vec3(0.8, 0.83, 0.88), sn);
  rough = mix(rough, 0.9, sn);
  metal *= 1.0 - sn;
  if (!gl_FrontFacing) c *= 0.35;
  diffuseColor.rgb = c * mix(0.35 + 0.65 * ao, 1.0, 0.25);
  roughnessFactor = clamp(rough, 0.05, 1.0);
  metalnessFactor = metal;
}
`;

/** Under a helmet only the tail shows; on foot the hair keeps the damp, flattened dents of one. */
export const HAIR_F = `
{
  if (vPants.w > 1.5 && vRest.y > 1.6 && abs(vRest.z + 0.09) > 0.035) discard;
  float g = dot(diffuseColor.rgb, vec3(0.4, 0.5, 0.1));
  if (vKind > 0.5 && vKind < 1.5 && diffuseColor.a < 0.4) discard;
  diffuseColor.rgb = mix(diffuseColor.rgb, g * vec3(2.0, 1.68, 1.28) + vec3(0.012, 0.01, 0.007), 0.85) * (0.75 + 0.4 * pn(vRest * vec3(60.0, 16.0, 60.0)));
}
`;

export const SKIN_F = `
{
  float px = max(length(fwidth(vRest)), 1.0e-5), fine = 1.0 - smoothstep(0.0003, 0.0014, px);
  float por = pn(vRest * 1500.0) * 0.6 + pn(vRest * 700.0) * 0.4;
  normal = bumpBy(normal, por * 0.00022 * fine, faceDirection);
  vec3 q = vRest - vec3(0.0, 1.615, -0.135);
  if (vBoot.w > 0.9) {
    // three days without shaving, and the grey sides of a haircut below the hat
    float jaw = smoothstep(1.612, 1.585, vRest.y) * smoothstep(1.50, 1.535, vRest.y) * smoothstep(0.01, -0.05, vRest.z);
    float sides = smoothstep(0.055, 0.068, abs(vRest.x)) * smoothstep(1.625, 1.645, vRest.y) * smoothstep(-0.075, -0.05, vRest.z);
    float bristle = smoothstep(0.42, 0.7, pn(vRest * vec3(1500.0, 700.0, 1500.0)));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.16, 0.14, 0.13), vec3(0.5, 0.48, 0.46), bristle), jaw * 0.38 + sides * 0.6);
  }
  if (vBoot.w > 0.5 && vBoot.w < 0.9) {
    // the helmet's pressure line across the forehead, and skin that has been out in the wind since morning
    float mark = exp(-pow((vRest.y - 1.703 - vRest.x * 0.06) / 0.0035, 2.0)) * smoothstep(-0.06, -0.09, vRest.z);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.95, 0.72, 0.68), mark * 0.7);
    float blotch = pn(vRest * 38.0) * 0.6 + pn(vRest * 95.0) * 0.4;
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.93, 0.76, 0.7), smoothstep(0.3, 0.75, blotch) * 0.85);
    float tired = exp(-(pow((abs(q.x) - 0.031) / 0.014, 2.0) + pow((vRest.y - 1.637) / 0.007, 2.0)));
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.78, 0.68, 0.72), tired * 0.8);
    float freckle = smoothstep(0.72, 0.8, pn(vRest * 420.0)) * smoothstep(0.075, 0.03, length(q * vec3(0.8, 1.6, 0.3)));
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.55, 0.45), freckle * 0.55);
  }
  // cold cheeks and nose
  float cold = exp(-dot(q * vec3(1.2, 1.0, 0.6), q * vec3(1.2, 1.0, 0.6)) / 0.0006) + 0.8 * exp(-(pow((abs(q.x) - 0.042) / 0.02, 2.0) + pow((q.y + 0.004) / 0.018, 2.0)));
  vec3 s = diffuseColor.rgb;
  float l = dot(s, vec3(0.3, 0.6, 0.1));
  s *= mix(vec3(1.0), vSkinC.rgb / vec3(0.88, 0.58, 0.41), vBoot.w > 0.5 ? 0.2 : 0.55);
  s = mix(s, s * vec3(1.08, 0.74, 0.7), clamp(cold, 0.0, 1.0) * (vBoot.w > 0.5 && vBoot.w < 0.9 ? 0.4 : 0.75));
  diffuseColor.rgb = s * (0.3 + 0.7 * vAO) * 0.9;
  roughnessFactor = 0.5 - 0.1 * clamp(cold, 0.0, 1.0) + 0.1 * por;
}
`;

/** Light that enters the skin comes back out redder, a little past the shadow edge. */
export const SKIN_LIGHT_F = `
#if NUM_DIR_LIGHTS > 0
{
  float nl = dot(geometryNormal, directionalLights[0].direction);
  float wrap = smoothstep(-0.4, 0.12, nl) * (1.0 - smoothstep(0.12, 0.6, nl));
  reflectedLight.directDiffuse += directionalLights[0].color * material.diffuseColor * vec3(0.2, 0.05, 0.028) * wrap * RECIPROCAL_PI * vAO;
}
#endif
`;

/** The sky and the snow as seen in shiny things: a soft two-colour surround, so lenses and shells are not black. */
export const SURROUND_F = `
#if NUM_HEMI_LIGHTS > 0
{
  vec3 rd = reflect(-geometryViewDir, geometryNormal);
  float up = dot(rd, hemisphereLights[0].direction);
  float soft = mix(0.06, 1.0, material.roughness);
  vec3 sky = hemisphereLights[0].skyColor * mix(1.7, 0.8, smoothstep(0.0, 0.6, up));
  vec3 env = mix(hemisphereLights[0].groundColor, sky, smoothstep(-soft, soft, up)) * RECIPROCAL_PI;
  float fr = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 5.0) * (1.0 - material.roughness * 0.8);
  reflectedLight.indirectSpecular += env * mix(material.specularColor, vec3(1.0), fr) * mix(1.0, 0.35, material.roughness);
}
#endif
`;
