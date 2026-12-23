/** Clothes as an animator would paint them: flat colour, a second flat tone where a part turns under, and a few lines. */
export const DRAWN_CLOTHES = `
float gPen = 0.0;
float chance(float k) { return fract(sin(vPar.x * 917.3 + k * 78.233) * 43758.5453); }
void draw(float d, float w, float strength) {
  w = max(w, gPx * 0.55);
  gPen = max(gPen, strength * (1.0 - smoothstep(w - gPx * 0.4, w + gPx * 0.7, d)));
}
void fold(vec2 p, vec2 a, vec2 b, float bend, float w) {
  vec2 d = b - a;
  float l = length(d), t = clamp(dot(p - a, d) / (l * l), 0.0, 1.0);
  vec2 n = vec2(-d.y, d.x) / l;
  float swell = 4.0 * t * (1.0 - t);
  vec2 q = p - a - d * t - n * bend * swell;
  draw(length(q), w * (0.25 + 0.75 * sqrt(swell)), smoothstep(0.007, 0.0035, gPx));
}
vec3 inked(vec3 col, float ink) {
  float dark = 1.0 - smoothstep(0.012, 0.03, dot(col, vec3(0.3, 0.6, 0.1)));
  return mix(col, mix(col * vec3(0.36, 0.30, 0.32), col * 2.6 + vec3(0.02, 0.022, 0.026), dark), clamp(ink, 0.0, 1.0));
}
vec3 turned(vec3 col) { return col * vec3(0.70, 0.67, 0.72); }
float patchAt(vec3 p, float size, float amount) { return smoothstep(1.0 - amount, 1.03 - amount, grain(p / size + vPar.x * 40.0)); }
void grime(inout vec3 col, float where) { col = mix(col, col * 0.4 + vec3(0.03, 0.026, 0.02), step(0.3, DIRT) * where * patchAt(vB, 0.07, 0.36) * 0.55); }

void reflector(inout vec3 col, float d) {
  if (abs(d) < 0.025) col = vec3(0.60, 0.62, 0.10);
  if (abs(d) < 0.012) col = vec3(0.60, 0.62, 0.60);
}

void sleeveFolds(float s) {
  float z = vB.z, m = vB.x > 0.0 ? 0.012 : -0.008;
  vec2 q = vec2(z, s);
  fold(q, vec2(-0.062, UPPER_ARM - 0.035 + m), vec2(0.012, UPPER_ARM - 0.004), -0.008, 0.0021);
  fold(q, vec2(-0.066, UPPER_ARM + 0.026 + m), vec2(-0.004, UPPER_ARM + 0.012), 0.007, 0.0017);
  fold(q, vec2(0.058, UPPER_ARM + 0.045), vec2(0.018, UPPER_ARM + 0.066 + m), 0.006, 0.0015);
  fold(q, vec2(0.05, ARM - 0.105), vec2(-0.012, ARM - 0.078 + m), 0.006, 0.0016);
}
void trunkFolds(float y, bool front) {
  float m = chance(3.0) < 0.5 ? 1.0 : -1.0;
  vec2 q = vec2(vB.x * m, y);
  fold(q, vec2(0.150, 0.335), vec2(0.084, 0.262), 0.012, 0.0021);
  fold(q, vec2(-0.152, 0.325), vec2(-0.100, 0.288), 0.008, 0.0017);
  fold(q, vec2(0.168, 0.055), vec2(0.078, 0.012), -0.012, 0.0021);
  fold(q, vec2(-0.172, 0.10), vec2(-0.108, 0.072), -0.006, 0.0016);
  fold(q, vec2(-0.166, 0.018), vec2(-0.096, -0.004), 0.008, 0.0017);
  if (!front) fold(q, vec2(0.05, 0.36), vec2(-0.012, 0.16), 0.014, 0.0018);
}

void quilt(inout vec3 col, bool sleeve, float s, float y) {
  vec2 q = sleeve ? vec2(vB.z, s) : vec2(atan(vB.x, -vB.z) * 0.15, y);
  q = mat2(0.7071, 0.7071, -0.7071, 0.7071) * q / 0.062;
  vec2 g = abs(fract(q) - 0.5);
  draw((0.5 - max(g.x, g.y)) * 0.062, 0.0010, 0.62 * smoothstep(0.008, 0.004, gPx));
}
void puff(inout vec3 col, float at, float across) {
  float tall = 0.088, wave = sin(across * 41.0 + vPar.x * 9.0) * 0.0035;
  float u = fract((at + wave) / tall);
  col = mix(col, turned(col), (1.0 - smoothstep(0.20, 0.215, u)) * 0.75);
  draw(min(u, 1.0 - u) * tall, 0.0016, 0.9);
  float n = floor((at + wave) / tall), k = fract(sin(n * 12.9 + vPar.x * 60.0) * 43.7);
  if (k > 0.4) fold(vec2(across, u * tall), vec2(k * 0.4 - 0.28, 0.0), vec2(k * 0.4 - 0.274, 0.026), 0.002, 0.0013);
}

void tailored(inout vec3 col, bool sleeve, float s, float ax, float y) {
  bool chest = vBN.z < 0.0 && !sleeve;
  vec3 dark = vec3(0.035, 0.035, 0.04);
  if (CLOTH == 1) {
    if (sleeve ? s < 0.09 : y > NECK * 0.6) col *= 0.55;
    draw(abs(sleeve ? s - 0.09 : y - NECK * 0.6), 0.0012, 0.8);
    grime(col, sleeve ? smoothstep(0.24, 0.26, s) : smoothstep(0.2, 0.18, y));
    reflector(col, sleeve ? s - ARM * 0.62 : y - 0.13);
    if (chest) {
      float d = box(vec2(ax - 0.078, y - 0.25), vec2(0.036, 0.04), 0.004);
      draw(abs(d), 0.0013, 0.9);
      if (d < 0.0) draw(abs(y - 0.272), 0.0012, 0.9);
      draw(abs(vB.x), 0.0022, 1.0);
      draw(abs(vB.x - 0.02), 0.0009, 0.5);
    }
  } else if (CLOTH == 2) {
    float v = y - 0.2 - ax * 0.75;
    if (sleeve) { if (s < 0.3) col = vC2; if (s > 0.3 && s < 0.35) col = dark; if (s > 0.35 && s < 0.4) col = vC2.brg; }
    else { if (v > 0.0) col = vC2; if (v < 0.0 && v > -0.035) col = dark; if (v < -0.035 && v > -0.075) col = vC2.brg; }
    if (!sleeve && y < 0.02 && y > -0.025) { col = dark; if (chest && ax < 0.022) col = vec3(0.55); }
    if (chest && y < 0.42) draw(ax, 0.0018, 1.0);
  } else if (CLOTH == 3 || CLOTH == 4) {
    float across = sleeve ? vB.z : vB.x;
    if (CLOTH == 3) quilt(col, sleeve, s, y); else puff(col, sleeve ? s : y, across);
    if (chest) { draw(abs(vB.x), 0.0024, 1.0); if (CLOTH == 3) draw(abs(vB.x - 0.022), 0.0010, 0.7); }
    if (chest && CLOTH == 3) for (int i = 0; i < 4; i++) draw(length(vec2(vB.x - 0.011, y - 0.36 + float(i) * 0.13)), 0.0052, 0.9);
  } else if (CLOTH == 5) {
    grime(col, sleeve ? 0.6 : smoothstep(0.24, 0.22, y));
    if (chest) {
      float d = box(vec2(vB.x, y - 0.07), vec2(0.105, 0.07), 0.012);
      draw(abs(d), 0.0014, 0.9);
      if (d < 0.0) draw(abs(y - 0.115), 0.0013, 0.9);
      if (y > 0.24) draw(ax, 0.0022, 1.0);
      if (y > 0.30 && y < 0.40) draw(abs(ax - 0.030 - (0.40 - y) * 0.05), 0.0016, 0.9);
    }
    if (!sleeve) draw(abs(y + 0.05), 0.0014, 0.8);
  }
}

void jacket(inout vec3 col, inout float ro, bool sleeve, float s) {
  float ax = abs(vB.x), y = vB.y - TORSO_Y, yoke = NECK * 0.62;
  bool chest = vBN.z < 0.0 && !sleeve;
  if (on(0) && (sleeve ? s < 0.075 : y > yoke)) col = vC2;
  if (CLOTH != 0) {
    tailored(col, sleeve, s, ax, y);
    if (sleeve) sleeveFolds(s); else if (CLOTH < 3) trunkFolds(y, chest); else if (CLOTH == 5) trunkFolds(y - 0.02, chest);
    if (vPar.z < 0.5) return;
  }
  if (CLOTH == 0) {
    draw(abs(sleeve ? s - 0.075 : y - yoke), 0.0012, 0.75);
    if (sleeve) { draw(abs(s - ARM + 0.036), 0.0012, 0.75); sleeveFolds(s); } else trunkFolds(y, chest);
  }
  if (chest) {
    if (on(20)) { if (ax < 0.0042) col = vC2; } else draw(ax, 0.0022, 1.0);
    if (on(10)) {
      draw(segment(vec2(ax, y), vec2(0.118, -0.05), vec2(0.082, 0.075)), 0.0017, 0.95);
      draw(segment(vec2(vB.x, y), vec2(-0.052, NECK * 0.44), vec2(-0.052, NECK * 0.6)), 0.0015, 0.9);
    }
  }
  if (vPar.z > 0.5) {
    if (sleeve) flames(col, atan(vB.z, dot(vec2(ax, vB.y) - SHOULDER, vec2(-ARM_DIR.y, ARM_DIR.x))) * 1.6, ARM - 0.02 - s);
    else flames(col, atan(vB.x, vB.z) * 2.4, y + 0.21);
  }
  if (on(11) && abs(sleeve ? s - UPPER_ARM * 0.62 : y - NECK * 0.3) < 0.013) col = vec3(0.60, 0.62, 0.62);
  if (on(20) && sleeve && s > 0.075 && abs(vB.z) < 0.011) col = vC2;
  if (on(14) && chest) {
    float d = box(vec2(vB.x + 0.1, y + 0.02), vec2(0.022, 0.032), 0.005);
    if (d < 0.0) col = y > 0.0 ? vec3(0.12, 0.25, 0.42) : vec3(0.72, 0.70, 0.64);
    draw(abs(d), 0.0011, 0.9);
  }
}

void slimTop(inout vec3 col, inout float ro, bool sleeve, float s) {
  float y = vB.y - TORSO_Y, ax = abs(vB.x);
  if (vBits.z == 2) {
    if (vBN.z < 0.0 && !sleeve) {
      col = mix(col, col * vec3(0.8, 0.56, 0.5), step(length(vec2(ax - 0.066, y - 0.3)), 0.0095));
      draw(length(vec2(vB.x, y - 0.075)), 0.0028, 0.7);
      fold(vec2(ax, y), vec2(0.112, 0.262), vec2(0.03, 0.248), -0.012, 0.0014);
      fold(vec2(ax, y), vec2(0.012, 0.462), vec2(0.088, 0.442), 0.006, 0.0014);
      if (AGE > 0.45) fold(vec2(vB.x, y), vec2(-0.085, 0.052), vec2(0.085, 0.048), -0.012, 0.0015);
    }
    if (sleeve) fold(vec2(vB.z, s), vec2(-0.028, UPPER_ARM), vec2(0.006, UPPER_ARM + 0.004), 0.004, 0.0013);
    return;
  }
  if (on(0) && (sleeve ? s < 0.09 : y > NECK * 0.62)) col = vC2;
  float band = sleeve ? s - UPPER_ARM * 0.5 : y - 0.27;
  if (chance(11.0) > 0.55) { if (abs(band) < 0.024) col = vC2; if (abs(band) < 0.008) col = vC1; }
  bool rib = sleeve ? s > ARM - 0.05 : y < -0.08 || y > NECK * 0.93;
  if (rib) {
    float u = sleeve ? vB.z / 0.011 : atan(vB.x, vB.z) * 11.0;
    draw(abs(fract(u) - 0.5) * 0.011, 0.0008, 0.6 * smoothstep(0.004, 0.002, gPx));
  }
  draw(abs(sleeve ? s - ARM + 0.05 : min(abs(y + 0.08), abs(y - NECK * 0.93))), 0.0012, 0.8);
  if (sleeve) sleeveFolds(s); else trunkFolds(y, vBN.z < 0.0);
}

void trousers(inout vec3 col, inout float ro) {
  float side = sign(vB.x), out_ = abs(vB.x) - 0.1 - (HIP_Y - vB.y) * 0.09;
  if (vBits.z == 2) {
    float edge = vB.y - (HIP_Y - 0.33);
    if (abs(edge - 0.045) < 0.009) col *= vec3(0.55, 0.66, 0.85);
    fold(vec2(vB.x, vB.y - HIP_Y), vec2(0.12, 0.05), vec2(0.03, -0.12), 0.02, 0.0018);
    fold(vec2(vB.x, vB.y - HIP_Y), vec2(0.13, 0.0), vec2(0.075, -0.22), 0.02, 0.0016);
    return;
  }
  if (CLOTH == 1) { grime(col, smoothstep(0.30, 0.32, vB.y) + step(vB.y, 0.16)); reflector(col, vB.y - 0.3); }
  bool outer = vBN.x * vB.x > 0.0;
  if (CLOTH == 2) { float w = abs(vB.z) - 0.018 - (HIP_Y - vB.y) * 0.05; if (outer && w < 0.0) col = w > -0.012 ? vec3(0.035) : vC2; }
  if (vPar.z > 0.5) flames(col, atan(vB.z, abs(vB.x) - ANKLE_X) * 1.9, vB.y - 0.1);
  bool seam = outer && abs(vBN.x) > 0.62;
  if (on(20)) { if (seam && abs(vB.z) < 0.012) col = vC2; } else if (seam) draw(abs(vB.z), 0.0010, 0.6);
  if (on(21) && outer) {
    float py = vB.y - HIP_Y * 0.62, d = box(vec2(vB.z - 0.005, py), vec2(0.045, 0.055), 0.008);
    draw(abs(d), 0.0013, 0.9);
    if (d < 0.0) draw(abs(py - 0.03), 0.0012, 0.9);
  }
  if (on(16) && vB.y < HIP_Y * 0.27) { col = vC2 * 0.8; draw(abs(vB.y - HIP_Y * 0.27 + 0.004), 0.0014, 0.9); }
  float knee = HIP_Y - 0.42, m = side * 0.012;
  if (vBN.z < 0.35) {
    vec2 q = vec2(out_, vB.y - knee);
    fold(q, vec2(-0.052, 0.036 + m), vec2(0.004, 0.014), 0.008, 0.0021);
    fold(q, vec2(0.056, -0.022), vec2(0.004, -0.040 + m), -0.008, 0.0018);
    fold(q, vec2(-0.060, 0.330), vec2(0.022, 0.372 + m), -0.010, 0.0020);
    fold(q, vec2(-0.050, -0.262 + m), vec2(0.016, -0.282), 0.010, 0.0020);
    fold(q, vec2(0.054, -0.302), vec2(-0.012, -0.318 + m), -0.008, 0.0018);
  } else {
    vec2 q = vec2(out_, vB.y - knee);
    fold(q, vec2(-0.050, 0.022), vec2(0.040, 0.004 + m), -0.010, 0.0020);
    fold(q, vec2(0.046, -0.028 + m), vec2(-0.020, -0.034), 0.008, 0.0017);
    fold(q, vec2(-0.046, -0.285), vec2(0.036, -0.300 + m), -0.010, 0.0019);
  }
}

void boots(inout vec3 col, inout float ro) {
  if (vB.y < 0.026) { col = on(17) ? vec3(0.05) : vec3(0.075, 0.062, 0.05); return; }
  draw(abs(vB.y - 0.030), 0.0014, 0.9);
  float lx = abs(abs(vB.x) - ANKLE_X);
  if (on(17)) {
    if (vBN.z < -0.15 && vB.y > 0.045 && min(abs(vB.y - 0.056), abs(vB.y - 0.086)) < 0.0065) col = vec3(0.50, 0.50, 0.48);
    return;
  }
  if ((vBN.y > 0.25 || vBN.z < -0.55) && lx < 0.02 && vB.z > -0.12 && vB.y > 0.05) {
    float u = fract((vB.z + vB.y * 0.4) * 34.0 + lx * 6.0) - 0.5;
    if (abs(u) < 0.13) col = mix(col, vec3(0.62, 0.58, 0.48), 0.85);
  }
  if (vBN.z < 0.4) fold(vec2(vB.z, vB.y), vec2(-0.075, 0.074), vec2(-0.03, 0.05), -0.006, 0.0015);
}

void beanie(inout vec3 col, inout float ro) {
  vec3 h = vec3(vB.x, vB.y - NECK_Y + vB.z * 0.16, vB.z) / HEAD;
  float around = atan(h.x, h.z - 0.012), up = h.y - 0.15;
  if (vBits.z == 2) { fold(vec2(h.x, up), vec2(-0.05, 0.02), vec2(-0.01, 0.10), 0.008, 0.0014); return; }
  if (vBits.y == 5) {
    draw(abs(abs(h.x) - 0.036) * step(0.16, h.y) + step(h.y, 0.16), 0.0011, 0.8);
    if (h.z < -0.112) { col = turned(col); draw(abs(h.z + 0.114), 0.0016, 0.9); }
    float badge = box(vec2(h.x, h.y - 0.186), vec2(0.026, 0.014), 0.003);
    if (vB.z < -0.02 && badge < 0.0) col = vec3(0.62, 0.60, 0.52);
    if (vB.z < -0.02) draw(abs(badge), 0.0012, 0.9);
    return;
  }
  if (vBits.y == 7) { draw(abs(h.x) + step(h.z, -0.06), 0.0011, 0.7); return; }
  if (vBits.y == 6) {
    if (chance(12.0) > 0.5) { if (abs(h.y - 0.158) < 0.006) col = vec3(0.05); } else draw(abs(h.y - 0.172), 0.0011, 0.7);
    return;
  }
  bool cuff = up < 0.047;
  float ribs = cuff ? 5.6 : 2.2, u = around * ribs + (cuff ? 0.0 : 0.3), n = floor(u);
  float reach = fract(sin(n * 37.1 + vPar.x * 50.0) * 43.7);
  float along = cuff ? smoothstep(0.044, 0.030 + 0.01 * reach, up) : smoothstep(0.052, 0.060, up) * smoothstep(0.075 + 0.035 * reach, 0.065 + 0.02 * reach, up);
  draw(abs(fract(u) - 0.5) / ribs * 0.1, 0.0010 * along, 0.75 * step(0.05, along) * smoothstep(0.004, 0.002, gPx));
  if (on(20) && abs(up - 0.066) < 0.009 || vBits.y == 0 && up > 0.060 && up < 0.088 && chance(16.0) > 0.35) col = vC2;
  if (cuff) { if (chance(13.0) > 0.6 && abs(up - 0.022) < 0.008) col = mix(col, vec3(0.62, 0.58, 0.50), 0.75); }
  draw(abs(up - 0.047), 0.0016, 0.9);
  if (vPar.z > 0.5) flames(col, around * 2.4, max(up, 0.0) * 1.5);
}

void helmet(inout vec3 col, inout float ro) {
  if (abs(abs(vB.x) - 0.03 * HEAD) < 0.005 && vB.y > NECK_Y + 0.2 * HEAD) col = vec3(0.05, 0.052, 0.06);
  vec3 h = vec3(vB.x, vB.y - NECK_Y, vB.z) / HEAD;
  draw(abs(h.y - 0.158 + max(0.0, h.z) * 0.5), 0.0012, 0.6);
  if (!on(18)) return;
  vec2 q = vec2(h.z, h.y - 0.17);
  if (h.x > 0.0 && box(q, vec2(0.022, 0.015), 0.003) < 0.0) col = vec3(0.62, 0.48, 0.10);
  if (h.x < 0.0 && length(q - vec2(0.02, 0.0)) < 0.017) col = vec3(0.50, 0.16, 0.14);
}

void goggles(inout vec3 col, inout float ro) {
  vec2 q = vec2(vB.x, vB.y - EYE.y) / HEAD;
  float d = max(abs(q.y - 0.004) - 0.03 + 0.12 * max(0.0, abs(q.x) - 0.055), NOSE_ROOM(q));
  vec3 glass = chance(14.0) < 0.4 ? vec3(0.70, 0.36, 0.12) : chance(14.0) < 0.75 ? vec3(0.26, 0.42, 0.48) : vec3(0.68, 0.55, 0.20);
  float band = q.x + q.y * 0.8;
  if (band > 0.018 && band < 0.040 || band > 0.046 && band < 0.052) glass = glass * 1.25 + 0.08;
  col = d < 0.0 && vB.z < -0.045 * HEAD ? glass : vec3(0.05);
}

void backpack(inout vec3 col, inout float ro) {
  float y = vB.y - TORSO_Y;
  draw(abs(y - NECK * 0.52), 0.0015, 0.9);
  draw(abs(box(vec2(vB.x, y - 0.12), vec2(0.07, 0.055), 0.01)), 0.0014, 0.9);
  if (vB.z > 0.0 && abs(abs(vB.x) - 0.045) < 0.006 && y > 0.17 && y < NECK * 0.52) col = turned(col);
}

void muffler(inout vec3 col) {
  float y = vB.y - TORSO_Y, a = atan(vB.x, -vB.z);
  bool tail = y < 0.455 && vB.z < -0.1;
  if (chance(15.0) > 0.6 && (tail ? abs(y - 0.33) < 0.012 || abs(y - 0.37) < 0.012 : false)) col = mix(col, vec3(0.62, 0.58, 0.50), 0.8);
  if (tail) { if (y < 0.292) draw(abs(fract(vB.x / 0.010) - 0.5) * 0.010, 0.0010, 0.85); fold(vec2(vB.x, y), vec2(0.022, 0.44), vec2(0.036, 0.33), 0.004, 0.0015); return; }
  vec2 q = vec2(a * 0.12, y - 0.545 + 0.012 * cos(a));
  fold(q, vec2(-0.20, 0.010), vec2(0.06, -0.006), 0.016, 0.0021);
  fold(q, vec2(-0.03, -0.020), vec2(0.21, 0.012), -0.012, 0.0019);
  fold(q, vec2(-0.12, -0.022), vec2(-0.02, -0.014), 0.006, 0.0015);
}

void pelt(inout vec3 col) {
  float seen = smoothstep(0.007, 0.0035, gPx);
  vec2 q = vec2(atan(vB.x, vB.z) * 0.17, vB.y * 0.9 + vB.z * 0.35);
  for (int i = 0; i < 2; i++) {
    vec2 g = (q + float(i) * vec2(0.021, 0.033)) / vec2(0.052, 0.060), c = floor(g), u = (fract(g) - 0.5) * vec2(0.052, 0.060);
    float k = fract(sin(dot(c, vec2(12.9, 78.2)) + vPar.x * 60.0 + float(i) * 5.0) * 437.5), j = fract(k * 91.7);
    if (k < 0.42) continue;
    float lean = (j - 0.5) * 0.030, tall = 0.010 + 0.010 * j;
    vec2 foot = vec2(lean, -tall);
    fold(u, vec2(-0.010, tall * (0.4 + j)), foot, 0.003, 0.0014 * seen);
    fold(u, vec2(0.009, tall), foot + vec2(0.001, 0.0), -0.003, 0.0014 * seen);
    if (j > 0.55) fold(u, vec2(0.019, tall * 0.9), foot + vec2(0.012, 0.002), -0.002, 0.0011 * seen);
  }
  col = mix(col, turned(col), patchAt(vB, 0.045, 0.36) * 0.55);
}
`;

/** A sleeve is a tube and a trunk a barrel to the light, so shade falls as one clean shape and not in crumbs. */
export const DRAWN_CLOTH_NORMAL = `
if (mat_ < 2 || mat_ > 14) {
  vec3 tube;
  float hold = 0.8;
  float side = position.x < 0.0 ? -1.0 : 1.0, ax = abs(position.x);
  if (mat_ == 0 || mat_ == 15) {
    vec2 q = vec2(ax, position.y) - SHOULDER;
    float s = dot(q, ARM_DIR), v = dot(q, vec2(-ARM_DIR.y, ARM_DIR.x));
    vec3 arm = normalize(vec3(-ARM_DIR.y * side * v, ARM_DIR.x * v, position.z + 1e-4));
    vec3 barrel = normalize(vec3(position.x * 0.8, 0.05, position.z * 1.2 + 1e-4));
    float onArm = smoothstep(0.015, 0.05, q.x) * step(-0.1, v);
    tube = normalize(mix(barrel, arm, onArm) + vec3(0.0, 1e-4, 0.0));
    hold *= smoothstep(NECK_Y + 0.02, NECK_Y - 0.06, position.y);
  } else tube = normalize(vec3(position.x - side * (0.1 + (HIP_Y - position.y) * 0.09), 0.0, position.z + 1e-4));
  drawnN = normalize(mix(normal, tube, hold));
}
`;
