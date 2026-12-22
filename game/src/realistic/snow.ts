export const SNOW_PARS = `
vec2 sHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
// value noise and its slope: x = height, yz = gradient
vec3 sNoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  i = mod(i, 4096.0);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = sHash(i).x, b = sHash(i + vec2(1, 0)).x, c = sHash(i + vec2(0, 1)).x, d = sHash(i + vec2(1, 1)).x;
  float k1 = b - a, k2 = c - a, k3 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k3 * u.x * u.y, du * vec2(k1 + k3 * u.y, k2 + k3 * u.x));
}
const mat2 S_ROT = mat2(0.8, 0.6, -0.6, 0.8);
vec2 snowSlope = vec2(0.0);
`;

export const SNOW_SURFACE = `
{
  float px = max(length(fwidth(wp)) * 0.7, 1.0e-4);
  float firm = clamp(yt + pm + pcov + rmask, 0.0, 1.0);
  float walked = clamp(yt + pm * 0.8, 0.0, 1.0) * (1.0 - pcov);
  vec3 g = vec3(0.0);
  float cavity = 0.0;
  // drifts, lumps, clods, crumbs: each octave stops where it would be smaller than a pixel
  vec2 q = wp;
  float size = 2.6, amp = 0.17;
  mat2 back = mat2(1.0);
  for (int i = 0; i < 7; i++) {
    float vis = 1.0 - smoothstep(0.3, 0.8, px / size);
    if (vis <= 0.0) break;
    vec3 n = sNoise(q / size);
    float clod = i > 1 ? walked : 0.0;
    float hgt = n.x - 0.5;
    vec2 gr = n.yz;
    if (clod > 0.0) { float s = sign(hgt); gr = mix(gr, -gr * s * 1.7, clod); hgt = mix(hgt, 0.25 - abs(hgt), clod); }
    float a = amp * (i > 1 ? mix(1.6, 5.5, walked) * mix(1.0, 0.4, pcov) : mix(1.0, 0.5, firm));
    g.yz += (gr * back) * (a / size) * vis;
    cavity += hgt * (a / size) * vis * (i > 1 ? 1.0 : 0.3);
    q = S_ROT * q + 17.3; back = S_ROT * back;
    size *= 0.44; amp *= 0.46;
  }
  snowSlope = g.yz * (1.0 - smoothstep(0.9, 2.4, length(g.yz)) * 0.45) * (1.0 - lake * 0.8) * (1.0 - rmask * 0.4);
  // fresh snow is close to white; dirt, ice and litter keep the tone the surface code gave them
  float lum0 = dot(col, vec3(0.3, 0.59, 0.11));
  float white = smoothstep(0.36, 0.52, lum0) * (1.0 - lake);
  vec3 clean = vec3(0.86, 0.875, 0.9) * mix(1.0, clamp(lum0 / 0.56, 0.75, 1.06), 0.5);
  clean *= mix(vec3(1.0), vec3(0.86, 0.85, 0.83), walked * (0.35 + 0.4 * smoothstep(0.45, 0.7, n3)));
  col = mix(col, clean, white);
  // light is trapped in the pockets between clods
  col *= clamp(1.0 + cavity * 1.0, 0.55, 1.08);
  // a working square in January: tyre ruts frozen in, sand thrown down against the ice, brown where boots bring it in
  if (uHiSquare.z > 0.0 && lake < 0.1) {
    vec2 c0 = wp - uHiSquare.xy;
    float near = 1.0 - smoothstep(26.0, 46.0, length(c0));
    float rut = 0.0, lug = 0.0;
    for (int k = 0; k < 3; k++) {
      float fk = float(k), an = 0.35 + fk * 1.15;
      vec2 dr = vec2(cos(an), sin(an)), nr = vec2(-dr.y, dr.x);
      float al = dot(c0, dr), ac = dot(c0, nr) - (7.5 - fk * 7.0) + 2.2 * sin(al / (8.0 + fk * 3.0) + fk);
      float e = abs(abs(ac) - 0.82);
      float in_ = 1.0 - smoothstep(0.09, 0.15, e + (n3 - 0.5) * 0.05);
      rut = max(rut, in_ * smoothstep(0.25, 0.5, nz(vec2(al / 9.0, fk * 0.31)) + 0.12));
      lug += in_ * step(0.5, fract((al + abs(e) * sign(ac) * 0.8) / 0.055)) * (1.0 - smoothstep(0.006, 0.025, px));
    }
    rut *= near; lug *= near;
    col *= 1.0 - rut * 0.16 - lug * 0.12;
    snowSlope *= 1.0 - rut * 0.7;
    float sand = smoothstep(0.42, 0.72, nz(wp / 7.0) * 0.6 + n1 * 0.4 + rut * 0.2) * max(near, walked) * (1.0 - pcov);
    col = mix(col, col * vec3(0.74, 0.66, 0.55), sand * 0.75);
    vec2 gp = mat2(0.8, 0.6, -0.6, 0.8) * wp * 38.0 + 1.7 * vec2(nz(wp * 9.0), nz(wp * 9.0 + 31.0)), cell = floor(gp), fc = fract(gp) - 0.5, js = sHash(cell), jp = sHash(cell + 71.0);
    float grit = step(1.0 - 0.4 * sand * sand, js.x) * (1.0 - smoothstep(0.5, 1.0, length(fc - (jp - 0.5) * 0.62) / (0.06 + 0.13 * js.y)));
    grit = mix(grit, 0.03 * sand, smoothstep(0.004, 0.012, px));
    col = mix(col, mix(vec3(0.15, 0.11, 0.085), vec3(0.3, 0.27, 0.25), js.y), grit * 0.9);
  }
  // trodden grit and spruce needles
  float bits = smoothstep(0.90, 0.95, sNoise(wp * 34.0).x * 0.75 + n3 * 0.35) * walked * nearF * (1.0 - smoothstep(0.004, 0.02, px));
  col = mix(col, vec3(0.12, 0.09, 0.06), bits * 0.6);
}
`;

export const SNOW_NORMAL = `
{
  vec2 broad = surfN.xz * 0.22;
#if NUM_DIR_LIGHTS > 0
  // even in shade the sky is brighter on the sun's side, which is what models the surface there
  vec2 toSun = transformDirectionByInverseViewMatrix(directionalLights[0].direction, viewMatrix).xz;
  diffuseColor.rgb *= clamp(1.0 - 0.5 * dot(snowSlope, toSun), 0.6, 1.25);
#endif
  normal = normalize(normal + mat3(viewMatrix) * vec3(broad.x - snowSlope.x, 0.0, broad.y - snowSlope.y));
}
`;
