const HEAD = `
precision highp float;
uniform sampler2D tColor, tDepth, tStroke, tPaper, tScene;
uniform vec2 uRes;
uniform vec4 uProj;
uniform mat4 uCamWorld;
uniform vec3 uSun;
uniform float uNight, uTime;
varying vec2 vUv;
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float viewZ(float d) { return (uProj.z * uProj.w) / ((uProj.w - uProj.z) * d - uProj.w); }
vec3 viewRay(vec2 uv) { return vec3((uv * 2.0 - 1.0) * uProj.xy, -1.0); }
`;

export const PAINT_FS = `${HEAD}
float h11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }

float fell(float a, float s) {
  float h = 0.5 * sin(a * 3.0 + s) + 0.3 * sin(a * 7.0 + s * 2.3) + 0.17 * sin(a * 13.0 + s * 4.1) + 0.05 * sin(a * 29.0 + s * 1.7);
  return smoothstep(0.2, 0.75, h * 0.5 + 0.5);
}

vec3 paintSky(vec3 d, vec3 game) {
  float az = atan(d.x, -d.z);
  float el = d.y;
  vec2 q = vec2(az * 1.3 + el * 0.35, el * 2.3);
  vec4 st = texture2D(tStroke, q * 0.9);
  vec4 wide = texture2D(tStroke, q * 0.33 + 0.37);
  float e = clamp(el + (wide.a - 0.5) * 0.10 + (wide.r - 0.5) * 0.035 + (st.r - 0.5) * 0.045, 0.0, 1.0);

  vec3 day = mix(vec3(1.0, 0.90, 0.78), vec3(0.78, 0.89, 0.90), smoothstep(0.0, 0.15, e));
  day = mix(day, vec3(0.47, 0.72, 0.86), smoothstep(0.1, 0.32, e));
  day = mix(day, vec3(0.26, 0.49, 0.76), smoothstep(0.3, 0.8, e));
  vec3 night = mix(vec3(0.27, 0.42, 0.55), vec3(0.13, 0.24, 0.44), smoothstep(0.0, 0.2, e));
  night = mix(night, vec3(0.07, 0.10, 0.27), smoothstep(0.16, 0.7, e));
  vec3 c = mix(day, night, uNight);
  c *= 1.0 + (wide.a - 0.5) * mix(0.16, 0.5, uNight) + (st.b - 0.5) * 0.1;

  if (uNight < 0.98) {
    float dayK = 1.0 - uNight;
    vec2 cq = vec2(az * 0.62, el * 2.1 - 0.02);
    float cl = texture2D(tStroke, cq * 0.42 + vec2(uTime * 0.0004, 0.13)).a * 0.62 + texture2D(tStroke, cq * 1.1 + (st.rg - 0.5) * 0.05).a * 0.38;
    float band = smoothstep(0.04, 0.16, el) * (1.0 - smoothstep(0.5, 0.8, el));
    float puff = smoothstep(0.56, 0.6, cl * (0.65 + 0.35 * band)) * band;
    float under = smoothstep(0.56, 0.74, cl);
    vec3 cc = mix(vec3(0.78, 0.78, 0.90), vec3(1.0, 0.975, 0.93), under);
    c = mix(c, cc, puff * 0.88 * dayK);
    float sm = acos(clamp(dot(d, uSun), -1.0, 1.0)) + (wide.a - 0.5) * 0.05 + (st.r - 0.5) * 0.02;
    float up = step(0.0, uSun.y) * dayK;
    c = mix(c, vec3(1.0, 0.90, 0.80), up * 0.6 * (1.0 - smoothstep(0.13, 0.34, sm)));
    c = mix(c, vec3(1.0, 0.92, 0.72), up * 0.75 * (1.0 - smoothstep(0.085, 0.115, sm)));
    c = mix(c, vec3(1.0, 0.985, 0.88), up * (1.0 - smoothstep(0.045, 0.052, sm)));
  }
  if (uNight > 0.02) {
    vec3 au = vec3(0.0);
    float cover = 0.0;
    for (int i = 0; i < 3; i++) {
      float k = float(i);
      float t = uTime * 0.03 + k * 4.0;
      float base = 0.115 + 0.12 * k + 0.055 * sin(az * (2.1 + k * 0.6) + t + k * 2.0) + 0.025 * sin(az * 6.3 - t * 1.4 + k);
      float h = (el - base) / (0.30 - 0.04 * k);
      float ray = 0.45 + 0.55 * n1(az * 34.0 + k * 40.0 + sin(el * 6.0) * 0.8);
      ray *= 0.55 + 0.45 * n1(az * 9.0 + k * 11.0 + t);
      float a = smoothstep(-0.06, 0.04, h + (st.g - 0.5) * 0.09) * exp(-max(h, 0.0) * (2.0 + 2.2 * (1.0 - ray)));
      a *= ray * smoothstep(0.12, 0.5, n1(az * 1.4 + k * 7.0 + 1.5));
      vec3 ac = mix(vec3(0.62, 0.98, 0.66), vec3(0.25, 0.78, 0.74), smoothstep(0.05, 0.45, h));
      ac = mix(ac, vec3(0.80, 0.45, 0.78), smoothstep(0.42, 0.95, h));
      c = mix(c, ac, clamp(a * 1.75, 0.0, 0.93) * uNight * (0.8 + 0.4 * (st.b - 0.5)));
      cover = max(cover, a);
    }
    vec2 sq = vec2(az, el * 1.25) * 21.0;
    vec2 id = floor(sq), f = fract(sq) - 0.5;
    float s = h21(id);
    vec2 o = (vec2(h21(id + 3.7), h21(id + 9.1)) - 0.5) * 0.7;
    float rad = mix(0.035, 0.12, pow(h21(id + 5.5), 5.0));
    float r = length(f - o);
    float star = step(0.52, s) * (1.0 - smoothstep(rad * 0.75, rad, r));
    vec2 g = abs(f - o);
    star = max(star, step(0.965, s) * (1.0 - smoothstep(0.012, 0.03, min(g.x, g.y) + max(g.x, g.y) * 0.09)));
    c = mix(c, vec3(1.0, 0.97, 0.85), star * uNight * smoothstep(0.07, 0.16, el) * (1.0 - 0.7 * cover));
    c += clamp((game.r - game.b) * 1.3, 0.0, 1.0) * vec3(1.0, 0.74, 0.42) * uNight * 0.8;
  }
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float top = mix(0.10, 0.032, k * 0.5) * (0.3 + 0.7 * fell(az, 1.7 + k * 3.9)) + (st.r - 0.5) * 0.006;
    float in_ = 1.0 - smoothstep(top - 0.0015, top + 0.0015, el);
    vec3 far_ = mix(mix(vec3(0.72, 0.82, 0.90), vec3(0.55, 0.68, 0.84), k * 0.5), mix(vec3(0.21, 0.35, 0.52), vec3(0.13, 0.23, 0.42), k * 0.5), uNight);
    far_ = mix(far_, mix(vec3(1.0, 0.93, 0.88), vec3(0.36, 0.52, 0.66), uNight), smoothstep(top * 0.5, top, el) * 0.55);
    far_ *= 1.0 + (st.a - 0.5) * 0.18;
    c = mix(c, far_, in_);
  }
  return c;
}

void main() {
  float d0 = texture2D(tDepth, vUv).r;
  float z0 = -viewZ(d0);
  vec3 ray = viewRay(vUv);
  vec3 wdir = mat3(uCamWorld) * ray;
  vec3 P = uCamWorld[3].xyz + wdir * z0;
  vec3 N = normalize(cross(dFdx(P), dFdy(P)) + vec3(0.0, 1e-6, 0.0));
  bool sky0 = d0 >= 0.99999;

  vec2 q = abs(N.y) > 0.62 ? P.xz * vec2(1.0, 1.6) : vec2(dot(P.xz, normalize(vec2(-N.z, N.x) + 1e-4)), P.y);
  float lod = log2(max(z0, 0.6) / 2.4);
  float l0 = floor(lod);
  float size = exp2(l0) * 1.7;
  vec4 s0 = texture2D(tStroke, q / size), s1 = texture2D(tStroke, q / (size * 2.0));
  vec4 st = mix(s0, s1, smoothstep(0.15, 0.85, lod - l0));
  if (sky0) st = vec4(0.5);

  float near = 1.0 - smoothstep(2.0, 9.0, z0);
  float tag = texture2D(tScene, vUv).a;
  float person = step(0.4, tag) * step(tag, 0.6);
  float amp = mix(mix(mix(3.4, 2.0, smoothstep(14.0, 60.0, z0)), 2.4, near), 0.9, person);
  vec2 uv = vUv + (st.rg - 0.5) * 2.0 * amp / uRes;
  float d = texture2D(tDepth, uv).r;
  vec3 game = texture2D(tColor, uv).rgb;
  if (d >= 0.99999) {
    vec3 dir = normalize(mat3(uCamWorld) * viewRay(uv));
    gl_FragColor = vec4(paintSky(dir, game), 0.72);
    return;
  }
  float z = -viewZ(d);
  tag = texture2D(tScene, uv).a;
  person = step(0.4, tag) * step(tag, 0.6);
  float tree = step(0.15, tag) * step(tag, 0.35);
  vec3 c = game;
  float l = lum(c);
  vec2 bp = 3.5 / uRes;
  float lb = (texture2D(tColor, uv + bp).r + texture2D(tColor, uv - bp).r + texture2D(tColor, uv + vec2(bp.x, -bp.y)).r + texture2D(tColor, uv + vec2(-bp.x, bp.y)).r) * 0.25;
  float gl = lb * l / max(c.r, 0.02);
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float sat = (mx - mn) / max(mx, 0.04);

  float tone = l + ((st.b - 0.5) * 0.13 + (st.a - 0.5) * 0.13) * (1.0 - 0.6 * person) * smoothstep(0.02, 0.35, l);
  float steps = 5.0;
  float tq = tone * steps;
  float wash = (floor(tq) + smoothstep(0.36, 0.64, fract(tq))) / steps;
  float l2 = mix(l, wash, 0.72 - 0.42 * person);

  float snow = (1.0 - smoothstep(0.24, 0.5, sat)) * smoothstep(0.10, 0.34, mix(l, l * 2.4, uNight));
  snow *= 1.0 - tree * (1.0 - smoothstep(0.3, 0.5, l * (1.0 + uNight)));
  snow *= 1.0 - 0.45 * person;
  float wall = (1.0 - smoothstep(0.12, 0.45, abs(N.y))) * (1.0 - tree) * (1.0 - person);
  snow *= 1.0 - 0.72 * wall * smoothstep(0.03, 0.12, sat);
  vec3 inkDay = vec3(0.34, 0.37, 0.58), midDay = vec3(0.62, 0.755, 0.945), litDay = vec3(1.0, 0.975, 0.925);
  float ls = clamp(mix(gl, l, person), 0.0, 1.0) * mix(1.25, 2.1, uNight) + ((st.b - 0.5) * 0.16 + (st.a - 0.5) * 0.17) * (1.0 - 0.6 * person);
  float lq = ls * 5.0;
  ls = mix(ls, (floor(lq) + smoothstep(0.36, 0.64, fract(lq))) / 5.0, 0.7);
  float sl = clamp(ls, 0.0, 1.0);
  vec3 snowDay = sl < 0.62 ? mix(inkDay, midDay, sl / 0.62) : mix(midDay, litDay, smoothstep(0.62, 0.9, sl));
  float nl = clamp(ls, 0.0, 1.0);
  vec3 snowNight = nl < 0.5 ? mix(vec3(0.09, 0.13, 0.31), vec3(0.30, 0.42, 0.68), nl * 2.0) : mix(vec3(0.30, 0.42, 0.68), vec3(0.80, 0.84, 0.92), nl * 2.0 - 1.0);
  float warm = clamp((c.r - c.b) * 2.4 + 0.05, 0.0, 1.0);
  snowNight = mix(snowNight, vec3(0.98, 0.76, 0.46) * (0.45 + 0.75 * nl), warm);
  vec3 snowC = mix(snowDay, snowNight, uNight);

  vec3 body = c * (l2 + 0.02) / (l + 0.02);
  body = mix(vec3(lum(body)), body, mix(1.32 - 0.26 * person + 0.45 * wall, 0.92 + 0.3 * person, uNight));
  body *= mix(vec3(1.0), vec3(1.10, 1.0, 0.90), person * (1.0 - 0.5 * uNight));
  body += person * vec3(0.06, 0.035, 0.02) * (1.0 - uNight * 0.6);
  float shade = 1.0 - smoothstep(0.03, 0.34, l);
  body = mix(body, body * 0.72 + mix(vec3(0.115, 0.10, 0.20), vec3(0.03, 0.055, 0.16), uNight), shade);
  body = mix(body, body * vec3(1.07, 1.02, 0.90) + vec3(0.035, 0.025, 0.0), smoothstep(0.3, 0.8, l) * (1.0 - uNight));
  c = mix(body, snowC, snow * 0.86);
  float tl = l2 * mix(1.0, 2.2, uNight) * (1.0 - 0.3 * smoothstep(80.0, 700.0, z));
  vec3 treeDay = mix(mix(vec3(0.09, 0.26, 0.31), vec3(0.30, 0.54, 0.50), smoothstep(0.05, 0.42, tl)), snowC, smoothstep(0.46, 0.64, tl));
  vec3 treeNight = mix(mix(vec3(0.045, 0.11, 0.21), vec3(0.11, 0.27, 0.36), smoothstep(0.05, 0.4, tl)), snowNight, smoothstep(0.42, 0.7, tl));
  float bark = smoothstep(1.12, 1.4, game.r / max(game.g, 0.01)) * smoothstep(0.02, 0.05, game.r);
  vec3 trunk = mix(vec3(0.36, 0.23, 0.20), vec3(0.72, 0.50, 0.38), smoothstep(0.08, 0.45, tl)) * mix(vec3(1.0), vec3(0.42, 0.44, 0.68), uNight);
  c = mix(c, mix(mix(treeDay, treeNight, uNight), trunk, bark), tree * 0.85);

  c *= 1.0 + (st.b - 0.5) * 0.17;
  c += (st.a - 0.5) * mix(vec3(0.10, 0.02, -0.09), vec3(0.05, 0.03, 0.02), uNight);
  c += (st.r - 0.5) * vec3(-0.03, 0.02, 0.05);

  float air = 1.0 - exp(-max(z - 90.0, 0.0) / mix(1500.0, 1700.0, uNight));
  c = mix(c, mix(vec3(0.76, 0.86, 0.92), vec3(0.17, 0.28, 0.47), uNight), air * mix(0.8, 0.6, tree));
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), person > 0.5 ? mix(0.3, 0.55, near) : mix(mix(0.72, 0.4, smoothstep(14.0, 60.0, z)), 0.45, near));
}`;

export const KUWAHARA_FS = `${HEAD}
void main() {
  vec2 px = 1.0 / uRes;
  float R = max(1.6, texture2D(tColor, vUv).a * 5.6 * uRes.y / 900.0);
  vec3 m0 = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0), m3 = vec3(0.0);
  vec4 v = vec4(0.0), w = vec4(0.0);
  for (int j = -5; j <= 5; j++) for (int i = -5; i <= 5; i++) {
    vec2 o = vec2(float(i), float(j));
    float r = length(o) / R;
    if (r > 1.0) continue;
    vec3 c = texture2D(tColor, vUv + o * px).rgb;
    float g = 1.0 - 0.6 * r * r;
    float l = dot(c, c);
    vec2 ro = mat2(0.924, 0.383, -0.383, 0.924) * o;
    if (ro.x <= 0.0 && ro.y <= 0.0) { m0 += c * g; v.x += l * g; w.x += g; }
    if (ro.x >= 0.0 && ro.y <= 0.0) { m1 += c * g; v.y += l * g; w.y += g; }
    if (ro.x <= 0.0 && ro.y >= 0.0) { m2 += c * g; v.z += l * g; w.z += g; }
    if (ro.x >= 0.0 && ro.y >= 0.0) { m3 += c * g; v.w += l * g; w.w += g; }
  }
  m0 /= w.x; m1 /= w.y; m2 /= w.z; m3 /= w.w;
  v = v / w - vec4(dot(m0, m0), dot(m1, m1), dot(m2, m2), dot(m3, m3));
  vec4 k = 1.0 / (1.0 + pow(max(v, 0.0) * 900.0, vec4(4.0)));
  k += 1e-5;
  gl_FragColor = vec4((m0 * k.x + m1 * k.y + m2 * k.z + m3 * k.w) / (k.x + k.y + k.z + k.w), 1.0);
}`;

export const PAPER_FS = `${HEAD}
uniform float uSnow, uPage;
float wz(vec2 uv) { return 1.0 / -viewZ(texture2D(tDepth, uv).r); }
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  float s = uRes.y / 900.0;
  vec2 px = s / uRes;
  vec2 pp = vUv * uRes / s;
  vec4 paper = texture2D(tPaper, pp / 512.0);
  vec4 broad = texture2D(tPaper, pp / 1900.0 + 0.31);
  vec3 c = texture2D(tColor, vUv).rgb;

  vec3 bl = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785 + paper.g * 1.5;
    bl += texture2D(tColor, vUv + vec2(cos(a), sin(a)) * px * (i % 2 == 0 ? 6.0 : 13.0)).rgb;
  }
  bl /= 8.0;
  float lc = lum(c), lb = lum(bl);
  float pool = clamp((lb - lc) * 2.3, 0.0, 0.55);
  c = mix(c, bl, 0.2 * (1.0 - smoothstep(0.2, 0.75, lc)));
  c *= mix(vec3(1.0), vec3(0.62, 0.60, 0.72), pool);
  c += clamp(lc - lb, 0.0, 0.3) * 0.16;

  vec2 ju = vUv + (texture2D(tPaper, pp / 1500.0).rb - 0.5) * 3.2 * px;
  vec2 t = px * 1.25;
  float w0 = wz(ju), a0 = wz(ju - vec2(t.x, 0.0)), a1 = wz(ju + vec2(t.x, 0.0)), a2 = wz(ju - vec2(0.0, t.y)), a3 = wz(ju + vec2(0.0, t.y));
  float wm = max(w0, max(max(a0, a1), max(a2, a3)));
  float e = smoothstep(0.05, 0.2, (abs(a0 + a1 - 2.0 * w0) + abs(a2 + a3 - 2.0 * w0)) / wm);
  e *= 1.0 - smoothstep(40.0, 170.0, 1.0 / wm);
  float pencil = e * smoothstep(0.22, 0.62, paper.g + 0.22 * (broad.b - 0.3)) * (0.35 + 0.65 * smoothstep(0.35, 0.6, broad.b));
  c = mix(c, c * mix(vec3(0.42, 0.30, 0.34), vec3(0.30, 0.30, 0.45), uNight), pencil * 0.72);

  float pig = 1.0 - lum(c);
  c -= (0.5 - paper.r) * (0.05 + 0.2 * pig * (1.0 - 0.55 * pig));
  c *= 1.0 + (broad.b - 0.5) * 0.1;
  c = mix(c, c * vec3(1.0, 0.985, 0.945), 0.8);

  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float cell = 74.0 + 58.0 * k;
    vec2 g = pp + vec2(sin(uTime * 0.4 + k) * 14.0, uTime * (26.0 + 16.0 * k));
    vec2 id = floor(g / cell);
    vec2 o = (vec2(h21(id + k * 7.0), h21(id + 4.4)) - 0.5) * 0.7;
    float r = length((fract(g / cell) - 0.5 - o) * cell + (paper.rg - 0.5) * 2.5);
    float rad = (1.4 + 1.5 * k) * (0.6 + 0.8 * h21(id + 8.8));
    c = mix(c, vec3(1.0, 0.99, 0.965), step(0.45, h21(id + 1.3)) * (1.0 - smoothstep(rad - 0.7, rad + 0.7, r)) * 0.9 * uSnow);
  }

  vec2 ed = min(pp, uRes / s - pp);
  float edge = min(ed.x, ed.y) + (broad.b - 0.5) * 17.0 + (paper.b - 0.5) * 9.0 + (paper.r - 0.5) * 6.0;
  float m = smoothstep(15.0, 17.5, edge);
  float rimP = (1.0 - smoothstep(17.0, 25.0, edge)) * 0.22;
  vec3 page = vec3(0.985, 0.965, 0.92) - (0.5 - paper.r) * 0.06;
  c = mix(c, mix(page, c * (1.0 - rimP), m), uPage);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
