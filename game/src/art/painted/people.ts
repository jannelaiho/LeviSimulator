import { DRAWN_CLOTH_NORMAL, DRAWN_CLOTHES } from "./clothes";

const HEAD_SCALE = 0.86;

/** Faces are drawn, not modelled: every person has their own eyes, brows, nose, mouth and years, taken from who they are. */
const DRAWN_FACE = `
#define STROKE(d, w) (1.0 - smoothstep((w) - px * 0.4, (w) + px * 0.8, (d)))
float taper(vec2 p, vec2 a, vec2 b, float bend, float w, float px) {
  vec2 d = b - a;
  float l = length(d), t = clamp(dot(p - a, d) / (l * l), 0.0, 1.0), swell = 4.0 * t * (1.0 - t);
  vec2 q = p - a - d * t - vec2(-d.y, d.x) / l * bend * swell;
  return STROKE(length(q), w * (0.2 + 0.8 * sqrt(swell)));
}

void face(inout vec3 col, inout float ro) {
  vec3 h = vec3(vB.x, vB.y - NECK_Y, vB.z) / HEAD;
  h.xy += sin(h.yx * 150.0 + vPar.x * 40.0) * 0.0005;
  float hx = abs(h.x), px = gPx / HEAD, side = sign(h.x);
  float fine = 1.0 - smoothstep(0.0014, 0.0030, px);
  float jaw = floor(vPar.w / 64.0) / 16.0 - 2.0, browTilt = mod(vPar.w, 64.0) / 16.0 - 2.0;
  float old = smoothstep(0.42, 0.85, AGE), young = 1.0 - smoothstep(0.05, 0.2, AGE);
  float tone = dot(vC1, vec3(0.3, 0.6, 0.1)), fair = smoothstep(0.12, 0.35, tone);
  vec3 grown = vC2 * 0.55;
  vec3 skin = col, under = skin * vec3(0.76, 0.66, 0.64), pen = skin * mix(vec3(0.24, 0.20, 0.22), vec3(0.34, 0.20, 0.18), fair);

  float goggles = smoothstep(px, -px, box(vec2(hx, h.y - 0.112), vec2(0.082, 0.034), 0.02)) * step(h.z, 0.01);
  if (fract(vWorn.w) > 0.4 && h.y > -0.01) col = mix(col * vec3(0.84, 0.70, 0.60), col, goggles);
  if (h.y < 0.012 && h.z > -0.075) col = under;
  float edge = 0.074 - hx * 0.22 + 0.10 * max(0.0, hx - 0.055) * 8.0 * 0.35 + sin(hx * 260.0 + vPar.x * 20.0) * 0.0012;
  bool rough = h.y > -0.004 && h.y < edge && h.z < 0.004 && length(vec2(h.x * 0.62, h.y - 0.047)) > 0.0095;
  if (rough && vFace.w > 0.28) col = mix(col, mix(col * 0.62, vec3(0.15, 0.145, 0.15), 0.35), clamp(vFace.w, 0.0, 1.0) * mix(0.7, 0.5, fair));
  if (h.z > -0.03) {
    vec2 q = (vec2(h.z, h.y) - vec2(0.012, 0.101)) / vec2(0.011, 0.019);
    float ear = hx > 0.076 ? STROKE(abs(length(q) - 1.0) * 0.012, 0.0009) * step(-0.75, q.x + q.y * 0.4) : 0.0;
    col = mix(col, pen, ear * 0.75 * fine);
    return;
  }

  float ink = 0.0;
  vec2 f = vec2(hx, h.y);
  vec2 at = vec2(0.0385 + (chance(31.0) - 0.5) * 0.006, 0.1005 + (chance(32.0) - 0.5) * 0.004 + side * (chance(33.0) - 0.5) * 0.0014);
  vec2 e = f - at;
  float slant = (chance(34.0) - 0.45) * 0.34 - 0.16 * old + 0.18 * min(browTilt, 0.0);
  e.y -= e.x * slant;
  float wide = (0.0168 + 0.0034 * (chance(35.0) - 0.5) + 0.0016 * young) * (1.0 - 0.12 * old);
  float blink = step(0.965, fract(uNpcTime * 0.27 + vPar.x * 7.0));
  float open = mix((0.0118 + 0.0022 * young) * (1.08 - LID * 0.98), 0.0, blink);
  float u = clamp(e.x / wide, -1.0, 1.0);
  float arch = 1.0 - u * u * (0.75 + 0.25 * u);
  float upper = open * arch - 0.0016, lower = -0.0052 * (1.0 - 0.35 * LID) * (1.0 - u * u) * (1.0 - blink) - 0.0016;
  float inside = step(abs(e.x), wide) * smoothstep(-px, px, upper - e.y) * smoothstep(-px, px, e.y - lower);
  float look = sin(uNpcTime * 0.35 + vPar.x * 30.0) * 0.0025;
  vec2 pupil = e - vec2(look * side, 0.0012);
  float kind = chance(36.0);
  vec3 iris = fair < 0.5 || kind < 0.38 ? vec3(0.075, 0.042, 0.026) : kind < 0.68 ? vec3(0.10, 0.155, 0.19) : kind < 0.85 ? vec3(0.11, 0.125, 0.075) : vec3(0.16, 0.095, 0.045);
  vec3 ball = mix(vec3(0.62, 0.60, 0.55), min(skin * 1.25 + 0.06, vec3(0.72)), 0.35);
  float r = length(pupil * vec2(1.0, 0.92));
  vec3 eye = mix(ball, iris, STROKE(r, 0.0079));
  eye = mix(eye, vec3(0.016, 0.013, 0.014), STROKE(r, 0.0037));
  eye = mix(eye, eye * 0.55, smoothstep(-px, px, e.y - upper + 0.0034) * fine);
  col = mix(col, eye, inside);

  float past = e.x > 0.0 ? 1.12 : 1.0;
  float lid = STROKE(abs(e.y - upper + max(0.0, abs(e.x) - wide) * 0.5), 0.0013 + 0.0009 * u + 0.0005 * LID) * step(abs(e.x), wide * past);
  ink = max(ink, lid);
  ink = max(ink, 0.55 * fine * STROKE(abs(e.y - lower), 0.0005) * step(-wide * 0.45, e.x) * step(e.x, wide * 0.85));
  float hood = chance(37.0);
  if (hood > 0.3 || old > 0.5) {
    float gap = mix(0.0062, 0.0030, LID) + 0.0016 * hood;
    ink = max(ink, (0.55 + 0.35 * old) * fine * taper(e, vec2(-wide * 0.8, upper * 0.0 + gap * 0.6), vec2(wide * (1.1 + 0.3 * old), gap * 0.4 - 0.004 * old), -open * 0.72 - 0.002, 0.0006 + 0.0003 * old, px));
  }

  float bushy = clamp((chance(38.0) - 0.25) * 1.2 + 0.45 * vFace.w + 0.35 * old, 0.0, 1.0);
  float browLong = 0.0195 + 0.006 * chance(39.0), browHigh = 0.0265 + 0.004 * chance(40.0) + 0.004 * clamp(-browTilt, 0.0, 1.0) - 0.0025 * bushy;
  vec2 b = e - vec2(0.0015, browHigh + side * (chance(41.0) - 0.5) * 0.0030);
  b.y += e.x * slant - b.x * clamp(browTilt, -0.8, 0.9) * 0.42 - b.x * 0.08;
  float bt = clamp(b.x / browLong, -1.0, 1.0);
  float browW = mix(0.0013, 0.0043, bushy) * (1.0 - 0.72 * smoothstep(0.1, 1.0, bt)) * (1.0 - 0.35 * smoothstep(-0.6, -1.0, bt));
  float ragged = (sin(b.x * 610.0 + vPar.x * 30.0) + sin(b.x * 1370.0)) * 0.00028 * bushy * fine;
  float brow = STROKE(abs(b.y + b.x * b.x * mix(6.0, 15.0, chance(42.0))) - ragged, browW) * step(abs(b.x), browLong);
  col = mix(col, fair < 0.5 ? max(grown, skin * 0.3) : min(grown, skin * 0.62), brow * 0.95);

  float big = clamp(vWorn.x, -0.2, 1.3), noseWide = 0.0095 + 0.0035 * big + 0.003 * (1.0 - fair), cut = chance(43.0);
  float turn = chance(44.0) < 0.5 ? -1.0 : 1.0;
  vec2 n = vec2(h.x * turn, h.y);
  float shadeUnder = step(n.y, 0.0735 - abs(n.x) * 0.35) * step(0.0625 + abs(n.x) * 0.25 - 0.002 * big, n.y) * step(abs(n.x - 0.001), noseWide * 0.85);
  col = mix(col, under, shadeUnder * 0.85);
  float nose = 0.0;
  if (cut < 0.42 || big > 0.65) {
    nose = taper(n, vec2(0.0065, 0.097), vec2(noseWide * 0.95, 0.0775), -0.0016, 0.0009, px) * (0.65 + 0.35 * step(0.4, big));
    nose = max(nose, taper(n, vec2(noseWide, 0.0775), vec2(0.0015, 0.0665), -0.0042, 0.0011, px));
  } else if (cut < 0.72) {
    nose = max(taper(n, vec2(-0.0065, 0.0675), vec2(0.0065, 0.0675), 0.0022, 0.0010, px), taper(vec2(hx, h.y), vec2(noseWide * 0.95, 0.0775), vec2(noseWide * 0.82, 0.0690), -0.0022, 0.0009, px));
  } else {
    nose = max(taper(n, vec2(noseWide * 0.8, 0.0735), vec2(-0.001, 0.0665), -0.0024, 0.0011, px), 0.55 * taper(n, vec2(0.0052, 0.106), vec2(0.0060, 0.088), 0.0008, 0.0007, px));
  }
  ink = max(ink, nose * 0.9);

  float curve = clamp(vFace.z, -0.8, 1.0), crooked = chance(45.0) - 0.5;
  float half_ = 0.0135 + 0.0060 * chance(46.0) + 0.003 * clamp(jaw, -0.5, 1.0) + 0.004 * max(curve, 0.0), my = 0.0462 + 0.002 * (chance(47.0) - 0.5);
  float mv = clamp(h.x / half_, -1.0, 1.0);
  float line_ = my + curve * 0.0034 * (mv * mv - 0.3) + mv * crooked * 0.0024 + 0.0007 * cos(mv * 9.4) * (1.0 - mv * mv);
  float full = clamp((chance(48.0) - 0.35) * 1.5 + 0.35 * (1.0 - fair) - 0.7 * old, 0.0, 1.0);
  float bow = (1.0 - mv * mv);
  if (hx < half_) {
    if (h.y > line_ && h.y < line_ + bow * (0.0018 + 0.0030 * full)) col = skin * vec3(0.72, 0.56, 0.53);
    if (h.y < line_ && h.y > line_ - bow * (0.0010 + 0.0050 * full)) col = skin * mix(vec3(0.95, 0.76, 0.72), vec3(0.86, 0.68, 0.64), fair);
  }
  float mouth = STROKE(abs(h.y - line_), 0.0008 + 0.0005 * (1.0 - abs(mv))) * step(hx, half_);
  if (on(7)) {
    float gape = length(vec2(h.x / 0.0098, (h.y - my + 0.0015) / 0.0072));
    col = mix(col, vec3(0.10, 0.030, 0.026), smoothstep(1.0 + px * 60.0, 1.0 - px * 60.0, gape));
    mouth = STROKE(abs(gape - 1.0) * 0.008, 0.0009);
  }
  ink = max(ink, mouth);
  ink = max(ink, (0.35 + 0.3 * full) * fine * taper(h.xy, vec2(-0.0065, my - 0.0092 - 0.003 * full), vec2(0.0055, my - 0.0092 - 0.003 * full), 0.0012, 0.0007, px));

  float worn = max(old, 0.75 * smoothstep(0.35, 0.55, AGE) * smoothstep(0.45, 0.65, LID));
  float bag = fine * taper(e, vec2(-wide * 0.75, -0.0098), vec2(wide * 0.75, -0.0088), -0.0032, 0.0007, px);
  ink = max(ink, bag * clamp(worn, 0.0, 0.8));
  float cheeky = smoothstep(0.03, 0.10, abs(jaw) * 0.12 + 0.04 * chance(49.0));
  float fold_ = taper(f, vec2(noseWide + 0.0065, 0.0730), vec2(half_ + 0.0085, 0.0480 - 0.004 * old), 0.0028, 0.0008 + 0.0003 * old, px);
  ink = max(ink, fold_ * max(0.8 * old, 0.45 * worn * cheeky));
  if (old > 0.0) {
    float lines = max(taper(e, vec2(wide * 1.25, 0.0025), vec2(wide * 1.25 + 0.0090, 0.0070), 0.0010, 0.0006, px), taper(e, vec2(wide * 1.3, -0.0015), vec2(wide * 1.3 + 0.0085, -0.0052), -0.0010, 0.0006, px));
    float w1 = 0.022 + 0.008 * chance(50.0);
    lines = max(lines, taper(h.xy, vec2(-w1, 0.1440), vec2(w1 * 0.8, 0.1452), 0.0022, 0.0007, px));
    lines = max(lines, taper(h.xy, vec2(-w1 * 0.7, 0.1505), vec2(w1, 0.1510), 0.0018, 0.0006, px));
    lines = max(lines, taper(f, vec2(half_ + 0.0040, 0.0400), vec2(half_ + 0.0052, 0.0270), 0.0010, 0.0007, px));
    if (chance(51.0) < 0.5) lines = max(lines, taper(f, vec2(0.0600, 0.0800), vec2(0.0480, 0.0560), -0.0040, 0.0009, px));
    ink = max(ink, lines * old * 0.7 * fine);
  }
  if (browTilt > 0.25) ink = max(ink, 0.6 * fine * taper(f, vec2(0.0058, 0.1300), vec2(0.0072, 0.1210), 0.0008, 0.0007, px));
  if (jaw > 0.25 && chance(52.0) < 0.5) ink = max(ink, 0.6 * fine * taper(h.xy, vec2(0.0004, 0.0275), vec2(0.0, 0.0205), 0.0, 0.0007, px));
  if (chance(53.0) < 0.16) ink = max(ink, STROKE(length(h.xy - vec2(turn * (0.030 + 0.022 * chance(54.0)), 0.052 + 0.026 * chance(55.0))), 0.0014));
  col = mix(col, pen, ink);
}

void eye(inout vec3 col, inout float ro) { ro = 1.0; }

void hair(inout vec3 col) {
  vec3 h = vec3(vB.x, vB.y - NECK_Y, vB.z) / HEAD;
  col = mix(col, vec3(dot(col, vec3(0.3, 0.6, 0.1))), 0.15);
  float px = gPx / HEAD, fine = smoothstep(0.0036, 0.0018, px);
  if (h.y < 0.092 && h.z < -0.02 && abs(h.x) < 0.084) {
    float u = h.x * 105.0 + h.y * 22.0 * sign(h.x), n = floor(u), k = fract(sin(n * 12.9 + vPar.x * 60.0) * 43.7);
    float along = smoothstep(0.014 + 0.02 * k, 0.026 + 0.02 * k, h.y) * smoothstep(0.066 + 0.01 * k, 0.050, h.y);
    draw(abs(fract(u) - 0.5) / 105.0 * HEAD, 0.0011 * along, 0.75 * fine * step(0.35, k) * step(0.05, along));
    return;
  }
  float part = chance(60.0) < 0.5 ? -1.0 : 1.0, slope = 9.0 * part;
  if (h.z < -0.035) {
    float u = h.x * 38.0 + vPar.x * 17.0, n = floor(u), k = fract(sin(n * 12.9 + vPar.x * 60.0) * 43.7);
    float up = h.y - 0.159 + 0.25 * (abs(h.x) - 0.03), notch = (0.009 + 0.016 * k) * (1.0 - 2.0 * abs(fract(u + up * 6.0 * part) - 0.5)) * step(0.3, k);
    if (up < notch - 0.002) { col = vC2 * vec3(0.86, 0.80, 0.80); return; }
    draw(abs(up - notch + 0.002) * HEAD * 0.7, 0.0011, 0.9 * fine * step(up, notch + 0.004) * step(0.004, notch));
  }
  float around = atan(h.x + 0.030 * part, h.z - 0.01), u = around * 3.6 + h.y * slope + 0.35 * sin(h.y * 34.0 + around * 2.0), n = floor(u);
  float k = fract(sin(n * 12.9 + vPar.x * 60.0) * 43.7), j = fract(k * 57.3), low = 0.085 + 0.09 * j, top = low + 0.035 + 0.05 * k;
  float along = smoothstep(low, low + 0.02, h.y) * smoothstep(top, top - 0.025, h.y);
  draw(abs(fract(u) - 0.3 - 0.4 * j) / 3.6 * 0.1 * HEAD, 0.0017 * along, 0.85 * fine * step(0.3, k) * step(0.05, along));
}

`;

/** Haircuts from one cap of hair: cropped, a fringe, grown out, swept back or tight curls. */
const DRAWN_HEAD = `
  if (show == 5) {
    float cut = fract(sin(vPar.x * 917.3 + 21.0 * 78.233) * 43758.5453);
    float dusk = dot(cell(SKIN_CELL).rgb, vec3(0.3, 0.6, 0.1));
    bool tied = bit(vBits.x, 3) || bit(vBits.x, 4), bearded = bit(vBits.x, 1);
    if (vFace.y < 0.15 && cut > 0.5) cut = 0.3;
    if (vFace.y > 0.72 && cut < 0.4) cut = 0.8;
    float fore = smoothstep(-0.045, -0.07, h.z), rim = smoothstep(0.03, 0.0, h.y - (h.z < -0.02 ? 0.150 : 0.085));
    float behind = smoothstep(-0.03, 0.02, h.z);
    if (dusk < 0.16 && cut < 0.55 && !tied) {
      float curl = sin(h.x * 170.0) * sin(h.y * 170.0 + 1.0) * sin(h.z * 170.0 + 2.0);
      h = vec3(0.0, 0.12, 0.0) + (h - vec3(0.0, 0.12, 0.0)) * (1.07 + 0.05 * curl);
    } else if (cut < 0.22) {
      h.xz *= 0.965;
      h.y -= 0.006 * smoothstep(0.19, 0.24, h.y);
      if (vBits.y == 3) h.y += 0.012 * rim * behind;
    } else if (cut < 0.5) {
      h.y -= (0.017 + 0.007 * sin(h.x * 95.0 + vPar.x * 30.0)) * fore * smoothstep(0.182, 0.152, h.y);
      h.z -= 0.005 * fore;
      h.xz *= 1.02;
    } else if (cut < 0.76 && !bearded && !tied) {
      float drop = smoothstep(0.125, 0.07, h.y) * behind;
      h.y -= 0.060 * drop;
      h.x *= 1.05 + 0.05 * drop;
      h.z += 0.012 * drop;
    } else {
      h.y += 0.012 * rim * fore + 0.010 * smoothstep(0.18, 0.24, h.y);
      h.z += 0.004 * fore;
    }
  }
  if (show == 1 && h.y < 0.05) h.y -= (0.05 - h.y) * (0.95 * fract(vPar.x * 71.3) - 0.1);
  if (show == 2) {
    float walrus = fract(vPar.x * 37.7);
    h.x *= 0.85 + 0.5 * walrus;
    h.y -= max(0.0, ax - 0.008) * (0.9 * walrus - 0.1);
  }
`;

function swap(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`painted: the body shader changed near "${from}"`);
  return text.replace(from, () => to);
}

function between(text: string, from: string, to: string, put: string): string {
  const a = text.indexOf(from),
    b = text.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`painted: the body shader changed near "${from}"`);
  return text.slice(0, a) + put + text.slice(b);
}

const DRAWN_CHARACTER = `
void shadeCharacter(inout vec3 col, inout float ro) {
  gPx = max(length(fwidth(vB)), 1e-5);
  gFine = 0.0;
  vec2 fromShoulder = vec2(abs(vB.x), vB.y) - SHOULDER;
  float s = dot(fromShoulder, ARM_DIR);
  bool sleeve = fromShoulder.x > 0.012 && dot(fromShoulder, vec2(-ARM_DIR.y, ARM_DIR.x)) > -0.09;
  col = vC1;
  ro = 1.0;
  if (vMat == 0) jacket(col, ro, sleeve, s);
  else if (vMat == 1) trousers(col, ro);
  else if (vMat == 2) { if (vBits.z == 0) draw(abs(s - ARM - 0.022), 0.0014, 0.9); }
  else if (vMat == 3) boots(col, ro);
  else if (vMat == 4) face(col, ro);
  else if (vMat == 5) hair(col);
  else if (vMat == 6) beanie(col, ro);
  else if (vMat == 7) helmet(col, ro);
  else if (vMat == 8) goggles(col, ro);
  else if (vMat == 9) col = vec3(0.04, 0.042, 0.05);
  else if (vMat == 10) pelt(col);
  else if (vMat == 12) muffler(col);
  else if (vMat == 13) backpack(col, ro);
  else if (vMat == 15) slimTop(col, ro, sleeve, s);
  if (vMat < 4) col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, 0.9) * 0.97 + vec3(0.004, 0.005, 0.007);
  col = inked(col, gPen);
  bool bare = vMat == 4 || vMat == 2 && vBits.z > 0 || vBits.z == 2 && (vMat == 15 || vMat == 16);
  if (bare) col *= 1.3 / (1.0 + 0.3 * max(col.r, max(col.g, col.b)));
  if (vMat < 15 && vMat != 4) col *= mix(0.66, 1.0, smoothstep(0.5, 0.54, vAo));
}

`;

export function drawnPeople(fragment: string): string {
  const flames = between(fragment, "void grime(", "void shadeCharacter(", DRAWN_CLOTHES + DRAWN_FACE);
  return between(flames, "void shadeCharacter(", "void main() {", DRAWN_CHARACTER);
}

/** The bones' measures, which only the fragment code knows by name. */
function measures(fragment: string): string {
  return ["vec2 SHOULDER", "vec2 ARM_DIR"]
    .map((name) => {
      const line = fragment.match(new RegExp(`const ${name} = [^;]+;`))?.[0];
      if (!line) throw new Error(`painted: the body shader has no "${name}"`);
      return line;
    })
    .join("\n");
}

/** Without the fragment code, only the shape: that is all a shadow needs. */
export function drawnPeopleVertex(vertex: string, fragment?: string): string {
  const slots = vertex.match(/cell\((\d+) \+ colorSlot\(mat\)\)/)?.[1];
  if (!slots) throw new Error("painted: the body shader keeps its colours elsewhere");
  let v = vertex;
  if (fragment) {
    v = swap(v, "vec4 cell(int i)", `${measures(fragment)}\nvec4 cell(int i)`);
    v = swap(
      v,
      "vec3 objectNormal = mat3(skin) * posedNormal;",
      `vec3 drawnN = posedNormal;
int mat_ = int(aMeta.x + 0.5);
if (mat_ == 4) drawnN = normalize(mix(normal, normalize(position - vec3(0.0, NECK_Y + 0.1 * HEAD, 0.02)), mix(0.5, 0.95, smoothstep(0.080, 0.086, abs(position.x) / HEAD))));
if (mat_ == 5 || mat_ == 6 || mat_ == 10 && int(aMeta.y + 0.5) != 12) drawnN = normalize(mix(normal, normalize(position - vec3(0.0, NECK_Y + 0.13 * HEAD, 0.015)), mat_ == 5 ? 0.4 : 0.8));
${DRAWN_CLOTH_NORMAL}vec3 objectNormal = mat3(skin) * drawnN;`,
    );
  }
  v = swap(v, "  if (m == 4 || show == 2) {", `${DRAWN_HEAD.replace("SKIN_CELL", `${+slots + 6}`)}  if (m == 4 || show == 2) {`);
  v = swap(v, "if (show == 48 && hat != 1) ", "if (show == 48 && hat != 1) rest.xz *= 1.04;\nif (show == 48 && hat != 1) ");
  v = swap(v, "shapeHead(rest, mat, show, skull, build.w);", "shapeHead(rest, mat, show, skull * vec4(1.5, 1.5, 1.4, 1.0), build.w);");
  v = swap(
    v,
    "vec3 transformed =",
    `if (mat == 4 || mat == 5) vC2 = cell(mat == 4 ? ${+slots + 8} : ${+slots + 6}).rgb;
vPar.w = floor(clamp(skull.z + 2.0, 0.0, 3.9) * 16.0) * 64.0 + floor(clamp(skull.w + 2.0, 0.0, 3.9) * 16.0);
vec3 transformed =`,
  );
  v = swap(v, "p = h * HEAD + vec3(0.0, NECK_Y, 0.0);", `p = h * HEAD * ${HEAD_SCALE.toFixed(2)} + vec3(0.0, NECK_Y, 0.0);`);
  return swap(v, "bool pomless = mat == 14 && hat == 4;", "bool pomless = mat == 14 || mat == 11 || mat == 5 && show == 0;");
}
