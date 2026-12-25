import type { Joints } from "./mesh";

const TEXEL = 25 * 3;
const f = (n: number): string => n.toFixed(4);

/** A coat somebody sits on ends at the seat instead of hanging through it: any hem under the shortest coat's says that they sit. */
export const SAT_ON_HEM = 0.3;
const SHORTEST_COAT = 0.6;
/** metres: how far below the hip joint somebody who sits is flat against the seat */
export const SEAT_DEPTH = 0.08;
/** metres: from the underside of a car rider to the ceiling */
export const CAR_HEADROOM = 1.15;

// Slots after the bones: jacket, trousers, hat, gloves, boots, scarf, skin, accent, hair, then two of settings and four of the person's cast.
const vertexHead = (j: Joints): string => `
#define NECK_Y ${f(j.neckY)}
#define TORSO_Y ${f(j.torsoY)}
#define HIP_Y ${f(j.hipY)}
#define HEAD ${f(j.head)}
#define HIP_X ${f(j.hipAt[0])}
#define THIGH ${f(Math.hypot(j.knee[0] - j.hipAt[0], j.knee[1] - j.hipAt[1]))}
const vec2 KNEE = vec2(${f(j.knee[0])}, ${f(j.knee[1])});
#define COAT_ON_HIP 0.106
#define COAT_ON_KNEE 0.082
#define SHORTEST_COAT ${f(SHORTEST_COAT)}
#define SAT_ON_HEM ${f(SAT_ON_HEM)}
#define SEAT_DEPTH ${f(SEAT_DEPTH)}
#define CAR_HEADROOM ${f(CAR_HEADROOM)}
#define HAT_GIVE 0.05
#define ANKLE_X ${f(j.ankle[0])}
const vec2 WRIST = vec2(${f(j.wrist[0])}, ${f(j.wrist[1])});
const vec2 ALONG_ARM = vec2(${f(Math.sin(j.arm))}, ${f(-Math.cos(j.arm))});
const vec2 KNUCKLE = vec2(${f(j.fingers.knuckle)}, 0.003);
const vec2 MIDDLE = vec2(${f(j.fingers.middle)}, -0.008);
#define THUMB_Z ${f(j.fingers.thumb)}
attribute vec4 aBone;
attribute vec4 aWeight;
attribute vec4 aMeta;
attribute float aRow;
uniform highp sampler2D uBones;
uniform float uNpcTime;
varying vec4 vBody;
varying vec3 vBN;
flat varying vec4 vTint;
flat varying vec4 vWorn;
flat varying vec4 vFace;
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
bool shown(int show, int bits, int hat, int outfit, int extras) {
  if (show == 43 && !bit(extras, 0)) return false;
  if (show == 52) return bit(extras, 1);
  if (show == 40) return hat == 0 || hat == 4;
  if (show >= 49) return show - 44 == hat;
  if (show == 0) return true;
  if (show == 43 || show == 44) return outfit == 0;
  if (show == 45) return outfit > 0;
  if (show == 46) return outfit < 2;
  if (show == 47) return outfit == 2;
  if (show == 48) return hat == 1 || ((hat == 0 || hat == 4) && outfit == 0 && bit(bits, 9));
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
void bendAt(inout vec2 p, inout vec2 n, vec2 joint, float angle) {
  float a = angle * smoothstep(-0.006, 0.01, p.x - joint.x);
  mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
  p = joint + turn * (p - joint);
  n = turn * n;
}
void closeHand(inout vec3 p, inout vec3 n, bool mitten, float fist) {
  float side = sign(p.x);
  mat2 toHand = mat2(ALONG_ARM.x, -ALONG_ARM.y, ALONG_ARM.y, ALONG_ARM.x);
  vec2 q = toHand * (vec2(abs(p.x), p.y) - WRIST), m = toHand * vec2(n.x * side, n.y);
  if (p.z > THUMB_Z) {
    vec2 shorter = vec2(9.0 * (p.z + 0.01) * (p.z + 0.01), 0.0);
    bendAt(q, m, MIDDLE - shorter, fist * (mitten ? 0.9 : 1.35));
    bendAt(q, m, KNUCKLE - shorter, fist * 1.15);
  } else {
    float tip = smoothstep(0.035, 0.12, q.x) * fist;
    q -= vec2(0.012, 0.03) * tip;
    p.z += 0.03 * tip;
  }
  q = q * toHand;
  m = m * toHand;
  p.xy = WRIST * vec2(side, 1.0) + vec2(q.x * side, q.y);
  n.xy = vec2(m.x * side, m.y);
}
void skiBoot(inout vec3 p, int m) {
  float side = sign(p.x);
  if (m == 1) {
    vec2 leg = vec2(side * (ANKLE_X - (p.y - 0.083) * 0.09), 0.0);
    float low = smoothstep(0.24, 0.08, p.y);
    p.xz = leg + (p.xz - leg) * (1.0 + 0.16 * low);
    p.y += 0.045 * low;
    return;
  }
  float upper = smoothstep(0.02, 0.05, p.y);
  p.x = side * ANKLE_X + (p.x - side * ANKLE_X) * 1.17;
  p.z *= 1.05;
  p.y += upper * (0.016 + 0.014 * smoothstep(-0.03, -0.1, p.z));
}
/** Moves the cloth of a coat along its own normal until it is clear of a leg that has swung into it. */
vec3 clearOfLeg(vec3 at, vec3 facing, mat4 leg, float side) {
  mat4 toLeg = inverse(leg);
  vec3 hip = vec3(side * HIP_X, HIP_Y, 0.0);
  vec3 along = (vec3(side * KNEE.x, KNEE.y, 0.0) - hip) / THIGH;
  vec3 p = (toLeg * vec4(at, 1.0)).xyz - hip;
  vec3 n = normalize(mat3(toLeg) * facing);
  float s = dot(p, along);
  float r = mix(COAT_ON_HIP, COAT_ON_KNEE, clamp(s / THIGH, 0.0, 1.0)) * smoothstep(0.0, 0.06, s) * smoothstep(THIGH + 0.12, THIGH, s);
  vec3 u = p - along * s;
  vec3 m = n - along * dot(n, along);
  float mm = dot(m, m);
  float inside = r * r - dot(u, u);
  if (inside <= 0.0 || mm < 0.05) return at;
  float um = dot(u, m);
  return at + mat3(leg) * (m * min(0.16, (sqrt(um * um + inside * mm) - um) / mm));
}
float satOn(float hem) { return clamp((SHORTEST_COAT - hem) / (SHORTEST_COAT - SAT_ON_HEM), 0.0, 1.0); }
void shapeTrunk(inout vec3 p, int mat, int show, vec4 build, int cloth) {
  float y = p.y - TORSO_Y;
  float trunk = 1.0 - smoothstep(0.2, 0.26, abs(p.x) - 0.12 * smoothstep(-0.02, -0.12, y));
  if (show == 13) trunk *= mat == 9 ? smoothstep(0.03, -0.03, p.z) : 0.0;
  float up = (y - 0.05) / (y > 0.05 ? 0.2 : 0.15);
  float round = exp(-up * up * up * up) * trunk;
  p.x *= 1.0 + build.x * 0.13 * round;
  p.z -= build.x * 0.09 * round * smoothstep(0.06, -0.1, p.z);
  float sat = satOn(build.y) * trunk * smoothstep(0.04, -0.06, y);
  if (show == 13 && cloth == 4) p += mat == 13 ? vec3(0.0, 0.0, 0.02) : 0.022 * normalize((p - vec3(0.0, TORSO_Y + 0.24, 0.0)) * vec3(1.6, 1.0, 1.6));
  if (show != 44) {
    if (mat == 1) p.z = mix(p.z, min(p.z, 0.07), sat);
    return;
  }
  if (cloth == 4) p += normal * 0.02 * trunk * smoothstep(0.5, 0.4, y);
  float low = max(0.0, -0.02 - y) * trunk;
  p.y -= low * (build.y - 1.0);
  p.xz *= 1.0 + build.z * 1.3 * low;
  p.z = mix(p.z, min(p.z, 0.03), sat);
}
void shapeHead(inout vec3 p, int m, int show, vec4 skull, float ears) {
  vec3 h = (p - vec3(0.0, NECK_Y, 0.0)) / HEAD;
  float side = sign(h.x), ax = abs(h.x), front = smoothstep(0.0, -0.06, h.z);
  if (m == 4 || show == 2) {
    float w = (1.0 - smoothstep(0.012, 0.036, length((h - vec3(0.0, 0.094, -0.09)) * vec3(1.3, 0.85, 0.9)))) * (show == 2 ? 0.4 : 1.0);
    h += w * vec3(h.x * 0.9 * vWorn.x, -0.018 * vWorn.y, -0.026 * vWorn.x);
  }
  if (m == 4 || m == 5 && show > 0 && show < 3) {
    float low = (1.0 - smoothstep(0.045, 0.105, h.y)) * smoothstep(-0.015, 0.03, h.y);
    h.x *= 1.0 + skull.z * 0.24 * low;
    h.z -= skull.z * 0.014 * low * front;
  }
  if (m == 4 && ax > 0.084 && h.y > 0.06 && h.y < 0.14) {
    h.x += side * (ax - 0.084) * ears * 1.3;
    h.y = 0.1 + (h.y - 0.1) * (1.0 + ears * 0.3);
  }
  if (m == 5 && show == 0) h.y += (ax - 0.035) * 0.42 * skull.w - 0.005 - 0.006 * vFace.x + (h.y - 0.152) * 0.6 * vFace.y;
  float k = smoothstep(-0.02, 0.05, h.y);
  h *= vec3(1.0 + skull.x * k, 1.0 + skull.y * k, 1.0 + skull.x * 0.5 * k);
  p = h * HEAD + vec3(0.0, NECK_Y, 0.0);
}
`;

// A crowd is drawn in world coordinates, kilometres from the origin: the first weight is whatever the others leave,
// because a sum of 0.999 would move a vertex by metres.
const SKIN = `
mat4 skin = boneAt(aBone.x) * (1.0 - aWeight.y - aWeight.z - aWeight.w);
if (aWeight.y > 0.0) skin += boneAt(aBone.y) * aWeight.y;
if (aWeight.z > 0.0) skin += boneAt(aBone.z) * aWeight.z;
if (aWeight.w > 0.0) skin += boneAt(aBone.w) * aWeight.w;
vec3 posed = position, posedNormal = normal;
if (int(aMeta.x + 0.5) == 2) {
  float fist = cell(${TEXEL} + (position.x < 0.0 ? 3 : 4)).a;
  if (fist > 0.0) closeHand(posed, posedNormal, int(aMeta.y + 0.5) == 15, fist);
}
`;
const POSITION = `
vec3 rest = posed;
int show = int(aMeta.y + 0.5);
int mat = int(aMeta.x + 0.5);
float ao = aMeta.z / 255.0;
vBN = normal;
vPar = cell(${TEXEL + 9});
vec4 wear = cell(${TEXEL + 10});
vec4 build = cell(${TEXEL + 11});
vec4 skull = cell(${TEXEL + 12});
vWorn = cell(${TEXEL + 13});
vFace = cell(${TEXEL + 14});
// exact already: above 2^23 a float has no room for the half, and adding it would turn on another feature
int bits = int(wear.x), hat = int(wear.y + 0.5), outfit = int(wear.z + 0.5), extras = int(wear.w + 0.5);
vBits = ivec3(bits, hat, outfit);
vec3 tint = cell(${TEXEL} + colorSlot(mat)).rgb;
vec4 accent = cell(${TEXEL + 7});
vC2 = accent.rgb;
if (mat == 10 && show == 12) tint = vec3(0.50, 0.42, 0.33);
if (show == 5 && hat != 3 && hat < 6) {
  vec3 h = (rest - vec3(0.0, NECK_Y, 0.0)) / HEAD;
  rest = mix(rest, vec3(0.0, NECK_Y + 0.11 * HEAD, 0.012 * HEAD), 0.22 * smoothstep(0.137, 0.169, h.y + h.z * 0.16));
}
if (show == 5 && (hat < 3 || hat == 4)) {
  vec3 h = (rest - vec3(0.0, NECK_Y, 0.0)) / HEAD;
  rest.z += 0.05 * HEAD * smoothstep(-0.03, -0.07, h.z);
}
if (mat == 4 && hat != 3 && hat < 6) {
  vec3 centre = vec3(0.0, NECK_Y + 0.12 * HEAD, 0.01 * HEAD);
  rest = mix(rest, centre, 0.12 * smoothstep(0.165, 0.19, (rest.y - NECK_Y) / HEAD));
}
if (show == 48 && hat != 1) rest += vec3(0.0, 0.068, 0.0) * HEAD;
if (show == 3 || show == 4 || mat == 14) {
  float loose = mat == 14 ? 0.25 : clamp((NECK_Y + 0.1 * HEAD - rest.y) * 5.0, 0.0, 1.0);
  float ph = uNpcTime * 5.0 + vPar.x * 40.0;
  rest.x += sin(ph) * 0.014 * loose * (0.4 + vPar.y);
  rest.z += abs(cos(ph)) * 0.016 * loose * (0.2 + vPar.y);
}
vec2 swing = vec2(cell(${TEXEL + 5}).a, cell(${TEXEL + 6}).a) - 1.0;
if (mat == 12) {
  float hang = max(0.0, TORSO_Y + 0.47 - rest.y) * smoothstep(-0.07, -0.1, rest.z);
  mat4 trunk = boneAt(1.0);
  vec3 down = -normalize(vec3(trunk[0].y, trunk[1].y, trunk[2].y));
  rest.x += hang * clamp(down.x + swing.x, -0.6, 0.6);
  rest.z += hang * min(0.0, down.z - abs(swing.y));
}
if (show == 13) rest.y += 0.02 * swing.y;
if (show == 44) rest.x += 0.25 * swing.x * max(0.0, HIP_Y + 0.05 - rest.y);
if (bit(bits, 17) && (mat == 3 || show == 46 && rest.y < 0.24)) skiBoot(rest, mat);
if (outfit > 0) {
  float below = TORSO_Y - rest.y;
  if (show == 45 && outfit == 1) rest += normal * 0.024 * smoothstep(-0.04, 0.03, below);
  if (show == 45 && outfit == 2 && abs(rest.x) < 0.25) {
    rest -= normal * 0.04 * smoothstep(-0.03, 0.02, below);
    // what the towel covers folds away into it, or the back would show through when somebody sits
    rest.xz = mix(vec2(0.0, -0.09 * satOn(build.y)), rest.xz, smoothstep(-0.03, 0.08, rest.y - HIP_Y));
    rest.y = max(rest.y, HIP_Y + 0.03);
  }
  if (show == 46 && mat == 1) rest -= normal * 0.02 * smoothstep(HIP_Y - 0.12, HIP_Y - 0.05, rest.y);
  bool wasCovered = mat == 2 || mat == 4 && rest.y < NECK_Y + 0.02 * HEAD || mat == 1 && show == 46 && rest.y > HIP_Y - 0.2;
  if (wasCovered) ao = max(ao, 0.88);
}
bool onHead = mat == 4 || mat == 5 || mat == 6 || mat == 7 || mat == 8 || mat == 11 || mat == 14 || mat == 10 && show != 12 || mat == 9 && show != 13;
if (onHead) shapeHead(rest, mat, show, skull, build.w);
else shapeTrunk(rest, mat, show, build, int(vWorn.w));
vBody = vec4(position, ao);
vTint = vec4(tint, float(mat));
bool pomless = mat == 14 && hat == 4;
#ifdef BODY_SHADOW
bool ownEyes = false;
#else
bool ownEyes = onHead && bit(extras, 2);
#endif
vec3 transformed = !pomless && !ownEyes && shown(show, bits, hat, outfit, extras) ? (skin * vec4(rest, 1.0)).xyz : vec3(0.0);
if (show == 44 && rest.y < HIP_Y && satOn(build.y) == 0.0) {
  vec3 facing = mat3(skin) * normal;
  transformed = clearOfLeg(transformed, facing, boneAt(7.0), -1.0);
  transformed = clearOfLeg(transformed, facing, boneAt(10.0), 1.0);
}
if (mat == 1 || show == 44 || show == 45) {
  mat4 hips = boneAt(0.0);
  vec3 up = hips[1].xyz;
  float under = -SEAT_DEPTH - dot(transformed - (hips * vec4(0.0, HIP_Y, 0.0, 1.0)).xyz, up) / dot(up, up);
  transformed += up * max(0.0, under) * satOn(build.y) * smoothstep(HIP_Y - 0.3, HIP_Y - 0.18, rest.y);
}
if (accent.a > 0.0) {
  mat4 hips = boneAt(0.0);
  float tall = length(hips[1].xyz);
  vec3 up = hips[1].xyz / tall;
  float drop = max(accent.a - 1.0, 0.0);
  float over = dot(transformed - (hips * vec4(0.0, HIP_Y, 0.0, 1.0)).xyz, up) + SEAT_DEPTH * tall - CAR_HEADROOM + drop + HAT_GIVE;
  if (over > 0.0) transformed -= up * (over - HAT_GIVE * (1.0 - exp(-over / HAT_GIVE))) * min(accent.a, 1.0);
}
`;

const fragmentHead = (j: Joints): string => `
varying vec4 vBody;
varying vec3 vBN;
flat varying vec4 vTint;
flat varying vec4 vWorn;
flat varying vec4 vFace;
#define vB vBody.xyz
#define vAo vBody.w
#define vC1 vTint.rgb
#define vMat int(vTint.w + 0.5)
#define CLOTH int(vWorn.w)
#define DIRT vWorn.z
#define LID vFace.x
#define AGE vFace.y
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
#define NOSE_ROOM(q) (0.026 - length(vec2(q.x, (q.y + 0.032) * 0.75)))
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

void grime(inout vec3 col, float where) {
  float g = grain(vB * 21.0) * 0.6 + grain(vB * 58.0) * 0.4;
  col = mix(col, vec3(0.022, 0.02, 0.018), DIRT * where * smoothstep(0.48, 0.72, g) * 0.4);
}
void reflector(inout vec3 col, inout float ro, float d) {
  col = mix(col, vec3(0.75, 0.8, 0.12), line(d, 0.026));
  float r = line(d, 0.013);
  col = mix(col, vec3(0.78, 0.8, 0.82), r);
  ro = mix(ro, 0.3, r);
}
void baffles(inout vec3 col, float at, float tall) {
  float u = abs(fract(at / tall) - 0.5) * 2.0;
  col *= mix(0.42, 1.08, sqrt(clamp(1.0 - u * u, 0.0, 1.0)));
}
void tailored(inout vec3 col, inout float ro, bool sleeve, float s, float ax, float y) {
  bool chest = vBN.z < 0.0 && !sleeve;
  vec3 dark = vec3(0.035, 0.035, 0.04);
  if (CLOTH == 1) {
    if (sleeve ? s < 0.09 : y > NECK * 0.6) col *= 0.5;
    reflector(col, ro, sleeve ? s - ARM * 0.62 : y - 0.13);
    if (chest) {
      float d = box(vec2(ax - 0.078, y - 0.25), vec2(0.036, 0.04), 0.004);
      col *= 1.0 - 0.5 * line(d, 0.0018) - 0.35 * line(y - 0.272, 0.0015) * step(d, 0.0);
      col = mix(col, vec3(0.8), line(vB.x, 0.004) * step(0.5, fract(vB.y * 90.0)) * 0.5);
    }
    grime(col, sleeve ? smoothstep(0.2, 0.45, s) : smoothstep(0.25, 0.0, y));
  } else if (CLOTH == 2) {
    vec3 body = col;
    float v = y - 0.2 - ax * 0.75;
    if (sleeve) { if (s < 0.3) col = vC2; if (s > 0.3 && s < 0.35) col = dark; if (s > 0.35 && s < 0.4) col = vC2.brg; }
    else { if (v > 0.0) col = vC2; if (v < 0.0 && v > -0.035) col = dark; if (v < -0.035 && v > -0.075) col = vC2.brg; }
    if (!sleeve && y < 0.02 && y > -0.025) { col = dark; if (chest && ax < 0.022) col = vec3(0.7); }
    if (chest && y < 0.42) col = mix(col, vec3(0.75), line(vB.x, 0.0035));
    ro = 0.5;
  } else if (CLOTH == 3 || CLOTH == 4) {
    baffles(col, sleeve ? s : y, CLOTH == 3 ? 0.058 : 0.105);
    if (chest) col = mix(col, dark, line(vB.x, 0.005));
    ro = CLOTH == 3 ? 0.6 : 0.38;
  } else if (CLOTH == 5) {
    if (chest) {
      float d = box(vec2(vB.x, y - 0.07), vec2(0.105, 0.07), 0.012);
      col *= 1.0 - 0.5 * line(d, 0.002);
      col *= 1.0 - 0.4 * line(y - 0.115, 0.002) * step(d, 0.0);
      col = mix(col, dark, line(vB.x, 0.005) * step(0.24, y));
    }
    if (!sleeve) col *= 1.0 - 0.5 * line(y + 0.05, 0.003);
    grime(col, sleeve ? 0.6 : 0.35);
    ro = 0.9;
  }
}

void jacket(inout vec3 col, inout float ro, bool sleeve, float s) {
  float ax = abs(vB.x), y = vB.y - TORSO_Y;
  bool chest = vBN.z < 0.0 && !sleeve;
  float yoke = NECK * 0.62;
  if (on(0) && (sleeve ? s < 0.075 : y > yoke)) col = vC2;
  if (CLOTH != 0) {
    tailored(col, ro, sleeve, s, ax, y);
    if (vPar.z < 0.5) { col *= 1.0 + (grain(vB * 420.0) - 0.5) * 0.13 * gFine; return; }
  }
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
  if (CLOTH == 1) { reflector(col, ro, vB.y - 0.3); grime(col, smoothstep(0.2, 0.5, vB.y) + step(vB.y, 0.16)); }
  if (CLOTH == 2) { float w = abs(vB.z) - 0.018 - (HIP_Y - vB.y) * 0.05; if (vBN.x * vB.x > 0.0 && w < 0.0) col = w > -0.012 ? vec3(0.035) : vC2; ro = 0.5; }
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
    float b = line(min(abs(vB.y - 0.056), abs(vB.y - 0.086)), 0.0055) * step(vBN.z, -0.15) * step(0.045, vB.y);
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
  vec2 nose = vec2(h.x, h.y - 0.088);
  float cold = exp(-dot(nose, nose) / 0.00016) * step(h.z, -0.06) * (0.3 + 0.5 * fract(vPar.x * 13.1)) + 0.5 * smoothstep(0.09, 0.098, hx);
  col = mix(col, col * vec3(1.04, 0.66, 0.6), clamp(cold, 0.0, 1.0) * 0.6);
  float tan = step(0.4, fract(vWorn.w)) * step(-0.01, h.y);
  float goggles = smoothstep(0.004, -0.004, box(vec2(hx, h.y - 0.112), vec2(0.082, 0.034), 0.02)) * step(h.z, 0.01);
  col = mix(col, col * vec3(0.78, 0.56, 0.44), tan * (1.0 - goggles) * 0.8);
  float blotch = grain(vB * 34.0);
  col *= 1.0 - (0.05 + 0.13 * AGE) * smoothstep(0.45, 0.8, blotch);
  float beard = smoothstep(0.088, 0.066, h.y + hx * 0.1) * smoothstep(0.0, 0.02, h.y) * smoothstep(0.03, -0.01, h.z);
  col = mix(col, vec3(0.16, 0.15, 0.15), beard * vFace.w * (0.22 + 0.4 * step(0.6, grain(vB * 520.0)) * gFine));
  if (h.z < -0.03) {
    vec2 e = vec2(hx, h.y) - vec2(EYE.x, EYE.y - NECK_Y) / HEAD;
    float ball = EYE_R / HEAD;
    float under = smoothstep(ball * 1.75, ball * 1.05, length(e * vec2(0.85, 1.0) + vec2(0.0, 0.004))) * smoothstep(0.0, -0.01, e.y);
    col = mix(col, col * vec3(0.66, 0.54, 0.6), under * (0.2 + 0.75 * AGE * LID + 0.15 * LID));
    float crease = line(segment(vec2(hx, h.y), vec2(0.0165, 0.082), vec2(0.031, 0.05)), 0.0009);
    crease += line(length(e * vec2(0.82, 1.0) + vec2(0.0, -0.001)) - ball * 1.5, 0.0008) * step(e.y, -0.006);
    crease += line(segment(e, vec2(0.024, 0.003), vec2(0.036, 0.009)), 0.0008) + line(segment(e, vec2(0.025, -0.002), vec2(0.037, -0.005)), 0.0008);
    col *= 1.0 - clamp(crease, 0.0, 1.0) * 0.5 * smoothstep(0.25, 0.9, AGE);
    float curve = vFace.z, crooked = fract(vPar.x * 31.7) - 0.5;
    float my = 0.0515 + curve * (h.x * h.x * 15.0 - 0.003) + h.x * crooked * 0.16;
    float half_ = 0.019 + 0.006 * abs(curve);
    float mouth = (1.0 - smoothstep(0.0009, 0.0021, abs(h.y - my))) * (1.0 - smoothstep(half_ - 0.003, half_, hx));
    if (on(7)) mouth = 1.0 - smoothstep(0.85, 1.05, length(vec2(h.x / 0.0105, (h.y - 0.0515) / 0.012)));
    col = mix(col, vec3(0.16, 0.05, 0.045), mouth * 0.85);
    col *= 1.0 - 0.22 * line(h.y - 0.043, 0.002) * step(hx, 0.013);
  }
  col *= 1.0 + (grain(vB * 260.0) - 0.5) * 0.06 * gFine;
}

void eye(inout vec3 col, inout float ro) {
  float side = sign(vB.x);
  vec2 e = (vec2(abs(vB.x), vB.y) - EYE.xy) / EYE_R;
  e.x -= sin(uNpcTime * 0.7 + vPar.x * 30.0) * 0.1 * side;
  vec2 g = e + vec2(0.02, 0.0);
  float r = length(g);
  const float IRIS = 0.52;
  vec3 iris = mix(vec3(0.13, 0.27, 0.36), vec3(0.23, 0.13, 0.06), step(0.45, fract(vPar.x * 7.7)));
  vec3 lidColor = vC1 * vec3(0.97, 0.86, 0.82);
  float blink = step(0.965, fract(uNpcTime * 0.27 + vPar.x * 7.0));
  float upper = mix(0.72 - LID * 0.78, -0.55, blink) - e.x * e.x * (0.2 + 0.3 * AGE) - max(0.0, e.x) * 0.22 * AGE, lower = -0.62 + LID * 0.28 + e.x * e.x * 0.2;
  col = mix(mix(vec3(0.86, 0.85, 0.83), vec3(0.8, 0.68, 0.62), 0.5 * AGE), iris * (0.65 + 0.9 * smoothstep(0.0, IRIS, r)), 1.0 - smoothstep(IRIS - 0.05, IRIS, r));
  col = mix(col, vec3(0.012), 1.0 - smoothstep(IRIS * 0.44, IRIS * 0.52, r));
  col = mix(col, vec3(1.0), 1.0 - smoothstep(0.05, 0.1, length(g - vec2(-0.16 * side, 0.12))));
  col *= 0.55 + 0.45 * smoothstep(0.0, 0.35, upper - e.y);
  ro = 0.2;
  if (e.y > upper || e.y < lower) { col = lidColor * (1.0 - 0.3 * line(e.y - upper - 0.24, 0.05) * step(upper, e.y)); ro = 0.55; }
  col = mix(col, vec3(0.05, 0.03, 0.03), (1.0 - smoothstep(0.03, 0.12, abs(e.y - upper))) * 0.9);
}

void beanie(inout vec3 col, inout float ro) {
  vec3 h = vec3(vB.x, vB.y - NECK_Y + vB.z * 0.16, vB.z) / HEAD;
  ro = 0.95;
  if (vBits.z == 2) { col *= 0.86 + 0.28 * grain(vB * 300.0) * gFine; return; }
  if (vBits.y == 5) {
    float front = step(vB.z, -0.02);
    col *= 1.0 - 0.3 * line(abs(h.x) - 0.036, 0.0012) * step(0.16, h.y);
    if (h.z < -0.112) col *= 0.8;
    float badge = box(vec2(h.x, h.y - 0.186), vec2(0.026, 0.014), 0.003);
    if (front > 0.5 && badge < 0.0) col = badge > -0.002 ? vec3(0.1) : vec3(0.72, 0.7, 0.64);
    ro = 0.85;
    return;
  }
  if (vBits.y == 7) { col *= 0.92 + 0.12 * grain(vB * 300.0) * gFine; return; }
  if (vBits.y == 6) { col = mix(col, vec3(0.04), line(h.y - 0.158, 0.004)); col *= 0.9 + 0.1 * abs(sin(h.y * 700.0)); return; }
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
  float lens = 1.0 - smoothstep(-0.001, 0.0015, max(abs(q.y - 0.004) - 0.03 + 0.12 * max(0.0, abs(q.x) - 0.055), NOSE_ROOM(q)));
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
    .replace("#include <beginnormal_vertex>", `${SKIN}vec3 objectNormal = mat3(skin) * posedNormal;`)
    .replace("#include <begin_vertex>", POSITION);
  sh.fragmentShader = sh.fragmentShader
    .replace("void main() {", `${fragmentHead(j)}\nvoid main() {\nfloat bodyRoughness = 0.8;`)
    .replace("#include <color_fragment>", "shadeCharacter(diffuseColor.rgb, bodyRoughness);")
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = bodyRoughness;")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uNpcGlow;");
}

export function depthPatch(sh: Shader, uniforms: Uniforms, j: Joints): void {
  Object.assign(sh.uniforms, uniforms);
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", `#include <common>\n#define BODY_SHADOW\n${vertexHead(j)}`)
    .replace("#include <begin_vertex>", SKIN + POSITION);
}
