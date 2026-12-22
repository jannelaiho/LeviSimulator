/** Everything people wear, from beanie to boots, in the anime style. `stroke`, `jag`, `hardAo` and `A_INK` come from faces.ts. */
export const ANIME_CLOTH_GLSL = `
// a fold is a short fan of tapering pen strokes that leaves the inside of a bend
float folds(vec2 p, float seed, float size) {
  float k = 0.0;
  for (int i = 0; i < 3; i++) {
    float r = hash3(vec3(float(i) + 0.5, seed * 17.0, 3.0));
    vec2 from = vec2((r - 0.5) * 0.02, (float(i) - 1.0) * size * 0.34);
    vec2 to = from + size * vec2(0.6 + 1.0 * r, (float(i) - 1.0) * 0.3 + 0.28 * (r - 0.5));
    k = max(k, stroke(p, from, to, 0.0052 * (0.5 + 0.9 * r), 0.0002));
  }
  return k;
}

// fur is rows of flat tufts, each with a zigzag foot in a darker paint
float animeFur() {
  float around = atan(vB.x, vB.z) * 6.0, row = vB.y * 21.0;
  float k = floor(row + 0.35 * jag(around)), down = fract(row + 0.35 * jag(around + k * 0.5));
  return mix(0.45, 1.0, step(0.24, down));
}

// a drawn line that gets paler, not wider, once it is thinner than a pixel
float pen(float d, float w) { return line(d, w) * clamp(w / (gPx * 0.45), 0.0, 1.0); }

void animeCloth(inout vec3 col, inout float ro) {
  ro = 0.9;
  aPx = gPx;
  bool bare = vBits.z == 2 && (vMat == 1 || vMat == 15) || vBits.z != 0 && vMat == 2 || vMat == 16;
  if (bare && vMat != 1) col.b = min(col.b, max(col.r - 0.36, col.r * 0.45));
  float ink = 0.0, seed = vPar.x, side = vB.x < 0.0 ? -1.0 : 1.0, ax = abs(vB.x);
  vec2 arm = vec2(ax, vB.y) - SHOULDER;
  float s = dot(arm, ARM_DIR), across = dot(arm, vec2(-ARM_DIR.y, ARM_DIR.x));
  bool sleeve = arm.x > 0.012 && across > -0.09;
  if (!bare && (vMat == 0 || vMat == 15)) {
    if (sleeve) {
      ink = folds(vec2(vB.z + 0.034, s - UPPER_ARM), seed + side, 0.062);
      ink = max(ink, folds(vec2(-vB.z + 0.02, s - UPPER_ARM * 0.45), seed + side * 2.0, 0.04));
      if (vMat == 0) ink = max(ink, 0.9 * pen(s - ARM + 0.036, 0.0013));
    } else {
      float y = vB.y - TORSO_Y;
      // cloth hangs from the armpit and gathers above the hem
      ink = folds(vec2(0.128 - ax, NECK * 0.62 - y), seed + side, 0.07);
      ink = max(ink, folds(vec2(0.14 - ax, y - 0.05), seed + side * 3.0, 0.055));
      if (vMat == 0 && vBN.z < 0.0) ink = max(ink, pen(vB.x - 0.007, 0.0012));
    }
  } else if (!bare && vMat == 1) {
    float knee = HIP_Y * 0.53;
    ink = folds(vec2(0.03 - vB.z, vB.y - knee), seed + side, 0.06);
    ink = max(ink, folds(vec2(0.045 + vB.z, vB.y - 0.17), seed + side * 2.0, 0.055));
    ink = max(ink, folds(vec2(0.075 - ax, HIP_Y - 0.06 - vB.y), seed + side * 3.0, 0.06) * step(vBN.z, 0.2));
  } else if (vMat == 3) {
    ink = pen(vB.y - 0.027, 0.0014);
  } else if (vMat == 6 && vBits.y != 5 && vBits.y != 7) {
    vec3 h = vec3(vB.x, vB.y - NECK_Y + vB.z * 0.16, vB.z) / HEAD;
    float up = h.y - 0.15, around = atan(h.x, h.z - 0.012);
    ink = pen(up - 0.047, 0.0014);
    if (up < 0.044) ink = max(ink, 0.8 * step(0.8, jag(around * 5.5)) * step(0.008, up));
  }
  col = mix(col, A_INK, clamp(ink, 0.0, 1.0));
  col *= hardAo();
}
`;
