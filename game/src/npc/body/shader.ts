import type { Joints } from "./mesh";

const TEXEL = 25 * 3;
const f = (n: number): string => n.toFixed(4);

// Slots after the bones: jacket, trousers, hat, gloves, boots, scarf, skin, accent, hair, then two of settings.
const vertexHead = (j: Joints): string => `
#define NECK_Y ${f(j.neckY)}
#define TORSO_Y ${f(j.torsoY)}
#define HIP_Y ${f(j.hipY)}
#define HEAD ${f(j.head)}
attribute vec4 aBone;
attribute vec4 aWeight;
attribute vec4 aMeta;
attribute float aRow;
uniform highp sampler2D uBones;
uniform float uNpcTime;
varying vec3 vB;
varying vec3 vBN;
varying float vAo;
flat varying int vMat;
flat varying vec3 vC1;
flat varying vec3 vC2;
flat varying vec4 vPar;
flat varying ivec3 vBits;
vec4 cell(int i) { return texelFetch(uBones, ivec2(i, int(aRow + 0.5)), 0); }
mat4 boneAt(float index) {
  int b = int(index + 0.5) * 3;
  vec4 x = cell(b), y = cell(b + 1), z = cell(b + 2);
  return mat4(x.x, y.x, z.x, 0.0, x.y, y.y, z.y, 0.0, x.z, y.z, z.z, 0.0, x.w, y.w, z.w, 1.0);
}
bool bit(int m, int b) { return ((m >> b) & 1) == 1; }
bool shown(int show, int bits, int hat, int outfit) {
  if (show == 0) return true;
  if (show == 43 || show == 44) return outfit == 0;
  if (show == 45) return outfit > 0;
  if (show == 46) return outfit < 2;
  if (show == 47) return outfit == 2;
  if (show == 48) return hat == 1 || (hat == 0 && outfit == 0 && bit(bits, 9));
  if (show >= 40) return show - 40 == hat;
  return bit(bits, show);
}
int colorSlot(int m) {
  if (m == 0) return 0;
  if (m == 1) return 1;
  if (m == 2) return 3;
  if (m == 3) return 4;
  if (m == 4 || m == 11 || m == 16) return 6;
  if (m == 5) return 8;
  if (m == 12) return 5;
  if (m == 13) return 7;
  if (m == 15) return 0;
  return 2;
}
`;

// A crowd is drawn in world coordinates, kilometres from the origin: the first weight is whatever the others leave,
// because a sum of 0.999 would move a vertex by metres.
const SKIN = `
mat4 skin = boneAt(aBone.x) * (1.0 - aWeight.y - aWeight.z - aWeight.w);
if (aWeight.y > 0.0) skin += boneAt(aBone.y) * aWeight.y;
if (aWeight.z > 0.0) skin += boneAt(aBone.z) * aWeight.z;
if (aWeight.w > 0.0) skin += boneAt(aBone.w) * aWeight.w;
`;
const POSITION = `
vec3 rest = position;
int show = int(aMeta.y + 0.5);
vMat = int(aMeta.x + 0.5);
vAo = aMeta.z / 255.0;
vB = position;
vBN = normal;
vPar = cell(${TEXEL + 9});
vec4 wear = cell(${TEXEL + 10});
int bits = int(wear.x + 0.5), hat = int(wear.y + 0.5), outfit = int(wear.z + 0.5);
vBits = ivec3(bits, hat, outfit);
vC1 = cell(${TEXEL} + colorSlot(vMat)).rgb;
vC2 = cell(${TEXEL + 7}).rgb;
if (vMat == 10 && show == 12) vC1 = vec3(0.50, 0.42, 0.33);
if (show == 5 && hat != 3) {
  vec3 h = (rest - vec3(0.0, NECK_Y, 0.0)) / HEAD;
  rest = mix(rest, vec3(0.0, NECK_Y + 0.11 * HEAD, 0.012 * HEAD), 0.22 * smoothstep(0.137, 0.169, h.y + h.z * 0.16));
}
if (show == 48 && hat == 0) rest += vec3(0.0, 0.068, 0.0) * HEAD;
if (show == 3 || show == 4 || vMat == 14) {
  float loose = vMat == 14 ? 0.25 : clamp((NECK_Y + 0.1 * HEAD - rest.y) * 5.0, 0.0, 1.0);
  float ph = uNpcTime * 5.0 + vPar.x * 40.0;
  rest.x += sin(ph) * 0.014 * loose * (0.4 + vPar.y);
  rest.z += abs(cos(ph)) * 0.016 * loose * (0.2 + vPar.y);
}
if (outfit > 0) {
  float below = TORSO_Y - rest.y;
  if (show == 45 && outfit == 1) rest += normal * 0.024 * smoothstep(-0.04, 0.03, below);
  if (show == 45 && outfit == 2) rest -= normal * 0.04 * smoothstep(-0.03, 0.02, below);
  if (vMat == 16) rest -= normal * 0.035 * smoothstep(HIP_Y - 0.3, HIP_Y - 0.22, rest.y);
  if (show == 46 && vMat == 1) rest -= normal * 0.02 * smoothstep(HIP_Y - 0.12, HIP_Y - 0.05, rest.y);
  bool wasCovered = vMat == 2 || vMat == 4 && rest.y < NECK_Y + 0.02 * HEAD || vMat == 1 && show == 46 && rest.y > HIP_Y - 0.2;
  if (wasCovered) vAo = max(vAo, 0.88);
}
vec3 transformed = shown(show, bits, hat, outfit) ? (skin * vec4(rest, 1.0)).xyz : vec3(0.0);
`;

const fragmentHead = (j: Joints): string => `
varying vec3 vB;
varying vec3 vBN;
varying float vAo;
flat varying int vMat;
flat varying vec3 vC1;
flat varying vec3 vC2;
flat varying vec4 vPar;
flat varying ivec3 vBits;
uniform float uNpcGlow;
uniform float uNpcTime;
const float TORSO_Y = ${f(j.torsoY)};
const float HIP_Y = ${f(j.hipY)};
const float NECK_Y = ${f(j.neckY)};
const float NECK = ${f(j.neck)};
const float HEAD = ${f(j.head)};
const vec2 SHOULDER = vec2(${f(j.shoulder[0])}, ${f(j.shoulder[1])});
const vec2 ARM_DIR = vec2(${f(Math.sin(j.arm))}, ${f(-Math.cos(j.arm))});
const float UPPER_ARM = ${f(j.ua)};
const float ARM = ${f(j.ua + j.fa)};
const vec3 EYE = vec3(${j.eye.map(f).join(", ")});
const float EYE_R = ${f(j.eyeR)};
const float ANKLE_X = ${f(j.ankle[0])};
float gPx = 1e-3;
float gFine = 1.0;
float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float grain(vec3 p) {
  vec3 i = floor(p), k = fract(p);
  k = k * k * (3.0 - 2.0 * k);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), k.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), k.x), k.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), k.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), k.x), k.y), k.z);
}
bool on(int b) { return ((vBits.x >> b) & 1) == 1; }
float line(float d, float w) { return 1.0 - smoothstep(w - gPx * 0.5, w + gPx, abs(d)); }
float box(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float segment(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }

void flames(inout vec3 col, float across, float above) {
  col = vec3(0.012, 0.009, 0.007);
  float i = floor(across), u = fract(across) - 0.5;
  float tall = 0.11 + 0.07 * fract(sin(i * 12.9 + 4.0) * 43.7);
  float k = above / tall;
  float wide = 0.62 * (1.0 - k) * (0.75 + 0.5 * sin(k * 3.1));
  float d = abs(u - 0.16 * k * sin(i * 2.4)) - wide;
  if (k < 1.0 && d < 0.0) col = mix(vec3(0.98, 0.52, 0.02), vec3(0.72, 0.03, 0.01), smoothstep(-0.12, -0.2, d) * (1.0 - k * 0.6));
  if (above < 0.012) col = vec3(0.5, 0.02, 0.01);
}

void jacket(inout vec3 col, inout float ro, bool sleeve, float s) {
  float ax = abs(vB.x), y = vB.y - TORSO_Y;
  bool chest = vBN.z < 0.0 && !sleeve;
  float yoke = NECK * 0.62;
  if (on(0) && (sleeve ? s < 0.075 : y > yoke)) col = vC2;
  float seam = line(sleeve ? s - 0.075 : y - yoke, 0.0016);
  if (sleeve) seam += line(s - ARM + 0.036, 0.0016) + line(s + 0.004, 0.0012);
  col *= 1.0 - 0.45 * clamp(seam, 0.0, 1.0) * gFine;
  if (chest) {
    float teeth = step(0.5, fract(vB.y * 160.0));
    col *= 1.0 - 0.35 * line(ax - 0.017, 0.0011) * gFine;
    col = mix(col, on(20) ? vC2 * mix(0.55, 1.0, teeth) : mix(vec3(0.05), vec3(0.32), teeth * gFine), line(vB.x, 0.0042));
    if (on(10)) {
      float d = min(segment(vec2(ax, y), vec2(0.118, -0.05), vec2(0.082, 0.075)), segment(vec2(vB.x, y), vec2(-0.052, NECK * 0.44), vec2(-0.052, NECK * 0.6)));
      col = mix(col, vec3(0.05), 1.0 - smoothstep(0.003, 0.003 + gPx, d));
      col *= 1.0 - 0.3 * line(d - 0.0095, 0.001) * gFine;
    }
  }
  if (vPar.z > 0.5) {
    if (sleeve) flames(col, atan(vB.z, dot(vec2(ax, vB.y) - SHOULDER, vec2(-ARM_DIR.y, ARM_DIR.x))) * 1.6, ARM - 0.02 - s);
    else flames(col, atan(vB.x, vB.z) * 2.4, y + 0.21);
  }
  if (on(11)) {
    float r = line(sleeve ? s - UPPER_ARM * 0.62 : y - NECK * 0.3, 0.013);
    col = mix(col, vec3(0.8, 0.84, 0.88), r);
    ro = mix(ro, 0.3, r);
  }
  if (on(20) && sleeve) col = mix(col, vC2, line(vB.z, 0.011) * step(0.075, s));
  if (on(14) && chest) {
    float d = box(vec2(vB.x + 0.1, y + 0.02), vec2(0.022, 0.032), 0.005);
    if (d < 0.0) col = d > -0.003 ? vec3(0.1, 0.25, 0.5) : vec3(0.85);
  }
  col *= 1.0 + (grain(vB * 420.0) - 0.5) * 0.13 * gFine;
  ro = min(ro, 0.7);
}

void slimTop(inout vec3 col, inout float ro, bool sleeve, float s) {
  float y = vB.y - TORSO_Y;
  if (vBits.z == 2) {
    col *= 1.0 + (grain(vB * 200.0) - 0.5) * 0.05 * gFine;
    float ax = abs(vB.x);
    if (vBN.z < 0.0 && !sleeve) {
      float nipple = length(vec2(ax - 0.066, y - 0.3));
      col = mix(col, col * vec3(0.8, 0.52, 0.48), 1.0 - smoothstep(0.009, 0.0115, nipple));
      col *= 1.0 - 0.3 * (1.0 - smoothstep(0.003, 0.007, length(vec2(vB.x, y - 0.075))));
    }
    ro = 0.55;
    return;
  }
  if (on(0) && (sleeve ? s < 0.09 : y > NECK * 0.62)) col = vC2;
  float around = sleeve ? vB.z * 300.0 : atan(vB.x, vB.z) * 34.0;
  float along = sleeve ? s : y;
  bool rib = sleeve ? s > ARM - 0.05 : y < -0.08 || y > NECK * 0.93;
  float knit = rib ? 0.72 + 0.28 * abs(sin(around)) : 0.8 + 0.2 * abs(sin(along * 420.0 + abs(fract(around * 0.32) - 0.5) * 5.0));
  col *= mix(0.92, knit, gFine);
  ro = 0.95;
}

void trousers(inout vec3 col, inout float ro) {
  ro = 0.88;
  if (vBits.z == 2) {
    float edge = vB.y - (HIP_Y - 0.33);
    col *= 0.9 + 0.2 * grain(vB * 520.0) * gFine;
    col = mix(col, col * vec3(0.55, 0.66, 0.85), line(edge - 0.045, 0.009));
    return;
  }
  float outer = step(0.3, smoothstep(0.55, 0.8, abs(vBN.x)) * step(0.0, vB.x * vBN.x));
  if (vPar.z > 0.5) flames(col, atan(vB.z, abs(vB.x) - ANKLE_X) * 1.9, vB.y - 0.1);
  if (on(20)) col = mix(col, vC2, line(vB.z, 0.012) * outer);
  else col *= 1.0 - 0.35 * line(vB.z, 0.0012) * outer * gFine;
  if (on(21) && vBN.x * vB.x > 0.0) {
    float py = vB.y - HIP_Y * 0.62, d = box(vec2(vB.z - 0.005, py), vec2(0.045, 0.055), 0.008);
    col *= 1.0 - 0.4 * line(d, 0.0016) - 0.35 * line(py - 0.03, 0.0014) * step(d, 0.0);
    if (d < 0.0) col *= 0.92;
  }
  col *= 1.0 + (grain(vB * 380.0) - 0.5) * 0.16 * gFine;
  if (on(16) && vB.y < HIP_Y * 0.27) col = vC2 * 0.8;
}

void boots(inout vec3 col, inout float ro) {
  float soleTop = 0.026;
  ro = on(17) ? 0.32 : 0.7;
  if (vB.y < soleTop) { col = vec3(0.045); ro = 0.9; return; }
  if (on(17)) {
    float b = line(min(abs(vB.y - 0.062), abs(vB.y - 0.1)), 0.0055) * step(vBN.z, -0.15) * step(0.045, vB.y);
    col = mix(col, vec3(0.72), b);
    ro = mix(ro, 0.25, b);
    return;
  }
  if (vBN.y > 0.25 || vBN.z < -0.55) {
    float lx = abs(abs(vB.x) - ANKLE_X);
    float lace = line((fract((vB.z + vB.y * 0.4) * 34.0 + lx * 6.0) - 0.5) / 34.0, 0.0032) * step(lx, 0.02) * step(-0.12, vB.z);
    col = mix(col, vec3(0.85, 0.82, 0.74), lace * step(0.05, vB.y));
  }
  if (vB.y < soleTop + 0.012) col *= 0.62;
}

void face(inout vec3 col, inout float ro) {
  vec3 h = vec3(vB.x, vB.y - NECK_Y, vB.z) / HEAD;
  float hx = abs(h.x);
  ro = 0.55;
  vec2 cheek = vec2(hx, h.y) - vec2(0.05, 0.076), nose = vec2(h.x, h.y - 0.088);
  float cold = exp(-dot(cheek, cheek) / 0.00033) * smoothstep(0.0, -0.05, h.z) + 1.1 * exp(-dot(nose, nose) / 0.00011) * step(h.z, -0.06) + 0.7 * smoothstep(0.09, 0.098, hx);
  col = mix(col, col * vec3(1.06, 0.62, 0.56), clamp(cold, 0.0, 1.0) * 0.62);
  if (h.z < -0.05) {
    vec2 e = vec2(hx, h.y) - vec2(EYE.x, EYE.y - NECK_Y) / HEAD;
    col *= 1.0 - 0.2 * smoothstep(0.005, 0.0, abs(length(e * vec2(1.0, 1.25)) - EYE_R / HEAD));
    float smile = on(6) ? 1.0 : 0.0;
    float my = 0.0525 + smile * (h.x * h.x * 14.0 - 0.002);
    float mouth = (1.0 - smoothstep(0.0011, 0.0024, abs(h.y - my))) * (1.0 - smoothstep(0.0229, 0.026, hx));
    if (on(7)) mouth = 1.0 - smoothstep(0.85, 1.05, length(vec2(h.x / 0.0105, (h.y - 0.0515) / 0.012)));
    col = mix(col, vec3(0.16, 0.05, 0.045), mouth * 0.9);
  }
  col *= 1.0 + (grain(vB * 260.0) - 0.5) * 0.06 * gFine;
}

void eye(inout vec3 col, inout float ro) {
  float side = sign(vB.x);
  vec2 e = (vec2(abs(vB.x), vB.y) - EYE.xy) / EYE_R;
  e.x -= sin(uNpcTime * 0.7 + vPar.x * 30.0) * 0.1 * side;
  vec2 g = e + vec2(0.02, 0.0);
  float r = length(g);
  const float IRIS = 0.66;
  vec3 iris = mix(vec3(0.13, 0.27, 0.36), vec3(0.23, 0.13, 0.06), step(0.45, fract(vPar.x * 7.7)));
  vec3 lidColor = vC1 * vec3(0.97, 0.86, 0.82);
  float blink = step(0.965, fract(uNpcTime * 0.27 + vPar.x * 7.0));
  float upper = mix(0.84, -0.7, blink) - e.x * e.x * 0.25, lower = -0.72 + e.x * e.x * 0.2;
  col = mix(vec3(0.94, 0.93, 0.91), iris * (0.65 + 0.9 * smoothstep(0.0, IRIS, r)), 1.0 - smoothstep(IRIS - 0.05, IRIS, r));
  col = mix(col, vec3(0.012), 1.0 - smoothstep(IRIS * 0.44, IRIS * 0.52, r));
  col = mix(col, vec3(1.0), 1.0 - smoothstep(0.08, 0.14, length(g - vec2(-0.18 * side, 0.22))));
  col *= 0.55 + 0.45 * smoothstep(0.0, 0.35, upper - e.y);
  ro = 0.12;
  if (e.y > upper || e.y < lower) { col = lidColor; ro = 0.55; }
  col = mix(col, vec3(0.05, 0.03, 0.03), (1.0 - smoothstep(0.03, 0.12, abs(e.y - upper))) * 0.9);
}

void beanie(inout vec3 col, inout float ro) {
  vec3 h = vec3(vB.x, vB.y - NECK_Y + vB.z * 0.16, vB.z) / HEAD;
  ro = 0.95;
  if (vBits.z == 2) { col *= 0.86 + 0.28 * grain(vB * 300.0) * gFine; return; }
  float around = atan(h.x, h.z - 0.012), up = h.y - 0.15;
  bool cuff = up < 0.047;
  float ribs = cuff ? 30.0 : 22.0;
  float rib = abs(sin(around * ribs)), stitch = abs(sin(h.y * 520.0 + (fract(around * ribs / 3.14159) - 0.5) * 5.0));
  col *= mix(0.9, (0.66 + 0.34 * rib) * (0.84 + 0.16 * stitch), gFine);
  if (on(20)) col = mix(col, vC2 * (0.7 + 0.3 * rib), line(up - 0.066, 0.008));
  if (cuff) col *= 0.88;
  if (vPar.z > 0.5) flames(col, around * 2.4, max(up, 0.0) * 1.5);
}

void helmet(inout vec3 col, inout float ro) {
  ro = 0.26;
  col = mix(col, vec3(0.04), line(abs(vB.x) - 0.03 * HEAD, 0.004) * step(NECK_Y + 0.2 * HEAD, vB.y));
  if (!on(18)) return;
  vec2 q = vec2(vB.z, vB.y - NECK_Y - 0.17 * HEAD) / HEAD;
  if (vB.x > 0.0 && box(q, vec2(0.022, 0.015), 0.003) < 0.0) col = vec3(0.85, 0.68, 0.1);
  if (vB.x < 0.0 && length(q - vec2(0.02, 0.0)) < 0.017) col = vec3(0.8, 0.2, 0.42);
}

void goggles(inout vec3 col, inout float ro) {
  vec2 q = vec2(vB.x, vB.y - EYE.y) / HEAD;
  float lens = 1.0 - smoothstep(-0.001, 0.0015, abs(q.y - 0.004) - 0.03 + 0.12 * max(0.0, abs(q.x) - 0.055));
  lens *= step(vB.z, -0.045 * HEAD);
  float sky = clamp((q.y + 0.03) / 0.06, 0.0, 1.0) + abs(q.x) * 2.0;
  col = mix(vec3(0.05), mix(vec3(0.95, 0.42, 0.08), vec3(0.32, 0.12, 0.42), sky), lens);
  ro = mix(0.6, 0.08, lens);
}

void backpack(inout vec3 col, inout float ro) {
  float y = vB.y - TORSO_Y;
  float l = line(y - NECK * 0.52, 0.002) + line(box(vec2(vB.x, y - 0.12), vec2(0.07, 0.055), 0.01), 0.0018);
  col *= 1.0 - 0.5 * clamp(l, 0.0, 1.0);
  ro = 0.75;
}

void shadeCharacter(inout vec3 col, inout float ro) {
  float pixel = length(fwidth(vB));
  gPx = max(pixel, 1e-5);
  gFine = clamp(1.0 - pixel * 260.0, 0.0, 1.0);
  vec2 fromShoulder = vec2(abs(vB.x), vB.y) - SHOULDER;
  float s = dot(fromShoulder, ARM_DIR);
  bool sleeve = fromShoulder.x > 0.012 && dot(fromShoulder, vec2(-ARM_DIR.y, ARM_DIR.x)) > -0.09;
  col = vC1;
  ro = 0.82;
  if (vMat == 0) jacket(col, ro, sleeve, s);
  else if (vMat == 1) trousers(col, ro);
  else if (vMat == 2) {
    ro = 0.75;
    if (vBits.z == 0) { col *= 1.0 + (grain(vB * 300.0) - 0.5) * 0.2 * gFine; if (s - ARM < 0.022) col *= 0.6; }
  }
  else if (vMat == 3) boots(col, ro);
  else if (vMat == 4) face(col, ro);
  else if (vMat == 5) { col *= 0.72 + 0.5 * grain(vec3(vB.x * 260.0, vB.y * 26.0, vB.z * 260.0)); ro = 0.6; }
  else if (vMat == 6) beanie(col, ro);
  else if (vMat == 7) helmet(col, ro);
  else if (vMat == 8) goggles(col, ro);
  else if (vMat == 9) { col = vec3(0.04, 0.042, 0.05); ro = 0.6; }
  else if (vMat == 10) { col *= 0.62 + 0.75 * grain(vB * vec3(240.0, 90.0, 240.0)); ro = 1.0; }
  else if (vMat == 11) eye(col, ro);
  else if (vMat == 12) { col *= mix(0.9, 0.72 + 0.32 * abs(sin(vB.y * 330.0 + vB.x * 90.0)), gFine); ro = 0.95; }
  else if (vMat == 13) backpack(col, ro);
  else if (vMat == 15) slimTop(col, ro, sleeve, s);
  else if (vMat == 16) ro = 0.55;
  else { col *= 0.7 + 0.6 * grain(vB * 320.0); ro = 1.0; }
  if (vMat < 4) col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, 0.93);
  col *= mix(1.0, vAo, 0.9);
}
`;

interface Shader {
  uniforms: Record<string, unknown>;
  vertexShader: string;
  fragmentShader: string;
}
type Uniforms = Record<string, { value: unknown }>;

export function surfacePatch(sh: Shader, uniforms: Uniforms, j: Joints): void {
  Object.assign(sh.uniforms, uniforms);
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", `#include <common>\n${vertexHead(j)}`)
    .replace("#include <beginnormal_vertex>", `${SKIN}vec3 objectNormal = mat3(skin) * normal;`)
    .replace("#include <begin_vertex>", POSITION);
  sh.fragmentShader = sh.fragmentShader
    .replace("void main() {", `${fragmentHead(j)}\nvoid main() {\nfloat bodyRoughness = 0.8;`)
    .replace("#include <color_fragment>", "shadeCharacter(diffuseColor.rgb, bodyRoughness);")
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = bodyRoughness;")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uNpcGlow;");
}

export function depthPatch(sh: Shader, uniforms: Uniforms, j: Joints): void {
  Object.assign(sh.uniforms, uniforms);
  sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${vertexHead(j)}`).replace("#include <begin_vertex>", SKIN + POSITION);
}
