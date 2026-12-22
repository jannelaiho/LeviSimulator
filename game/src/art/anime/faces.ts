import { KINDS } from "../../npc/body/cast";

type Kind = Exclude<(typeof KINDS)[number], "none" | "bobbleHat" | "plainHat">;

/** One drawn face. Sizes are in head units: a head is about 0.2 wide, and its eyes sit 0.036 from the middle. */
interface Face {
  /** Half the width of an eye, how far it opens, how much its outer corner rises, and its distance from the middle. */
  eye: [wide: number, open: number, tilt: number, apart: number];
  /** Thickness, how much the outer end rises, height above the eye, arch. */
  brow: [thick: number, rise: number, above: number, arch: number];
  /** Half width, curve (up is a smile), slant, height. */
  mouth: [wide: number, curve: number, slant: number, y: number];
  /** Wrinkles 0 to 1, stubble 0 to 1, hollow cheeks 0 to 1, which mark: see MARK. */
  skin: [lines: number, stubble: number, cheek: number, mark: number];
}
const MARK = { none: 0, freckles: 1, tan: 2, plaster: 3, liner: 4, mole: 5, scar: 6 } as const;

const PEOPLE: Record<Kind, Face> = {
  kid: { eye: [0.0145, 0.0125, 0.05, 0.037], brow: [0.0032, 0.1, 0.027, 0.3], mouth: [0.01, 0.35, 0.05, 0.054], skin: [0, 0, 0, MARK.plaster] },
  liftMechanic: { eye: [0.0165, 0.0052, -0.12, 0.036], brow: [0.0088, -0.24, 0.0155, 0.1], mouth: [0.021, -0.3, 0, 0.049], skin: [0.8, 1, 0.5, 0] },
  pensioner: { eye: [0.0125, 0.005, -0.2, 0.034], brow: [0.0026, -0.3, 0.026, 0.5], mouth: [0.013, 0.2, 0, 0.05], skin: [1, 0, 0.35, 0] },
  oldRacer: { eye: [0.02, 0.006, 0.16, 0.0375], brow: [0.0042, 0.34, 0.019, 0.35], mouth: [0.027, 0.32, 0.1, 0.05], skin: [0.65, 0, 0.8, MARK.tan] },
  teenager: { eye: [0.0185, 0.0058, -0.02, 0.0365], brow: [0.0042, 0.02, 0.0225, 0], mouth: [0.0105, -0.3, 0.12, 0.05], skin: [0, 0, 0, MARK.freckles] },
  tiredParent: { eye: [0.0175, 0.0062, -0.22, 0.036], brow: [0.0055, -0.42, 0.0215, 0.05], mouth: [0.0155, -0.35, -0.08, 0.05], skin: [0.45, 0.8, 0.25, 0] },
  sledGuide: { eye: [0.0175, 0.0042, 0.08, 0.037], brow: [0.0095, 0.2, 0.0145, 0.12], mouth: [0.018, 0.1, 0.1, 0.05], skin: [0.35, 0, 0, MARK.scar] },
  safariTourist: { eye: [0.0165, 0.0108, 0, 0.0355], brow: [0.0044, -0.1, 0.0265, 0.45], mouth: [0.022, 0.4, 0, 0.052], skin: [0.15, 0, 0, 0] },
  skiInstructor: { eye: [0.021, 0.0066, 0.12, 0.0365], brow: [0.0058, 0.22, 0.0185, 0.1], mouth: [0.021, 0.2, 0.18, 0.05], skin: [0.25, 0, 0.7, MARK.tan] },
  partyGoer: { eye: [0.02, 0.0072, 0.18, 0.036], brow: [0.0034, 0.38, 0.0225, 0.25], mouth: [0.0135, -0.12, -0.12, 0.05], skin: [0, 0, 0.45, MARK.liner] },
  dogWalker: { eye: [0.0165, 0.0075, 0.03, 0.036], brow: [0.0048, 0.05, 0.0235, 0.4], mouth: [0.019, 0.12, 0, 0.05], skin: [0.5, 0, 0, MARK.mole] },
  iceFisher: { eye: [0.0135, 0.0034, -0.16, 0.0345], brow: [0.0105, -0.2, 0.0175, 0.25], mouth: [0.017, 0.18, 0, 0.049], skin: [1, 0.9, 0.2, 0] },
};
/** For players and anyone who was not cast as somebody; the seed picks one. */
const ANYBODY: Face[] = [
  { eye: [0.0185, 0.0075, 0.06, 0.036], brow: [0.0052, 0.12, 0.0205, 0.1], mouth: [0.017, 0.05, 0.06, 0.05], skin: [0.1, 0, 0.3, 0] },
  { eye: [0.0165, 0.0085, -0.08, 0.0365], brow: [0.0036, -0.1, 0.025, 0.4], mouth: [0.014, -0.12, 0, 0.05], skin: [0.2, 0, 0, MARK.mole] },
  { eye: [0.0205, 0.0058, 0.14, 0.037], brow: [0.0072, 0.26, 0.0175, 0.05], mouth: [0.0215, -0.1, 0.1, 0.05], skin: [0.3, 0, 0.6, 0] },
  { eye: [0.0155, 0.0095, 0.02, 0.0345], brow: [0.0046, 0.02, 0.0245, 0.25], mouth: [0.0195, 0.22, 0, 0.052], skin: [0, 0, 0, MARK.freckles] },
  { eye: [0.018, 0.0055, -0.14, 0.036], brow: [0.0062, -0.18, 0.019, 0.2], mouth: [0.0165, 0.1, -0.1, 0.049], skin: [0.5, 0, 0.4, 0] },
];

const FACES = [...KINDS.map((k) => (k in PEOPLE ? PEOPLE[k as Kind] : ANYBODY[0])), ...ANYBODY];
const table = (name: string, row: (f: Face) => number[]): string =>
  `const vec4 ${name}[${FACES.length}] = vec4[${FACES.length}](${FACES.map(
    (f) =>
      `vec4(${row(f)
        .map((n) => n.toFixed(4))
        .join(", ")})`,
  ).join(", ")});\n`;
const kind = (name: (typeof KINDS)[number]): number => KINDS.indexOf(name);

/** Skin, eyes and hair of the character body in the anime style. The names used here come from npc/body/shader.ts. */
export const ANIME_FACES_GLSL = `
${table("A_EYE", (f) => f.eye)}${table("A_BROW", (f) => f.brow)}${table("A_MOUTH", (f) => f.mouth)}${table("A_SKIN", (f) => f.skin)}
const vec3 A_INK = vec3(0.010, 0.011, 0.014);
float aPx = 0.001;
float fill(float d) { return 1.0 - smoothstep(-aPx, aPx, d); }
// a pen stroke from a to b that goes from one half-width to another; thinner than a pixel it gets paler, not wider
float stroke(vec2 p, vec2 a, vec2 b, float wa, float wb) {
  vec2 d = b - a;
  float t = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0), w = mix(wa, wb, t);
  return (1.0 - smoothstep(max(w, aPx * 0.6) - aPx * 0.6, max(w, aPx * 0.6) + aPx * 0.6, length(p - a - d * t))) * clamp(w / (aPx * 0.45), 0.0, 1.0);
}
float jag(float x) { return abs(fract(x) - 0.5) * 2.0; }

// the baked soft darkening at the end of shadeCharacter is taken out here and put back with a hard edge
float hardAo() { return mix(0.34, 1.0, smoothstep(0.5, 0.52, vAo)) / mix(1.0, vAo, 0.9); }

void animeEye(inout vec3 col, inout float ro) { ro = 0.9; }

void animeFace(inout vec3 col, inout float ro) {
  ro = 0.9;
  // skin this pale would count as a white thing and get a blue shadow
  col.b = min(col.b, max(col.r - 0.36, col.r * 0.45));
  vec3 skin = col, hair = vC2;
  vec3 h = vec3(vB.x, vB.y - NECK_Y, vB.z) / HEAD;
  aPx = max(gPx / HEAD, 1e-5) * 0.8;
  float ax = abs(h.x), side = h.x < 0.0 ? -1.0 : 1.0, seed = vPar.x;
  int kind = int(vPar.w + 0.5), hat = vBits.y;
  bool longHair = on(3) || on(4);
  int row = kind > 2 && kind < ${KINDS.length} ? kind : ${KINDS.length} + int(fract(seed * 23.7) * ${ANYBODY.length}.0);
  vec4 E = A_EYE[row], W = A_BROW[row], M = A_MOUTH[row], S = A_SKIN[row];
  if (kind == ${kind("kid")}) S.w = seed < 0.3 ? ${MARK.plaster}.0 : seed < 0.65 ? ${MARK.freckles}.0 : 0.0;
  if (longHair) { S.y = 0.0; W.x *= 0.7; }

  // the back and sides of the head are painted as hair, which is all that shows of it below a hat
  float edge = 0.012 * jag(h.y * 62.0 + seed * 9.0);
  float temple = h.z + 0.022 - edge - (kind == ${kind("teenager")} ? 0.0 : 0.02 * smoothstep(0.14, 0.09, h.y));
  float nape = 0.06 + (0.011 * jag(atan(h.x, h.z) * 1.7 + seed * 3.0) + 0.007 * jag(atan(h.x, h.z) * 4.3)) - h.y;
  float bare = max(-temple, nape);
  bare = max(bare, 0.012 - length(vec2(h.y - 0.1, h.z - 0.012) * vec2(0.4, 0.55)) - step(ax, 0.06));
  // a fringe falls in locks of uneven length, all combed the same way
  float comb = seed > 0.5 ? 1.0 : -1.0, lock = h.x * 21.0 + (0.16 - h.y) * 16.0 * comb + seed * 5.0;
  float fall = (0.008 + 0.022 * hash3(vec3(floor(lock), 5.0, seed))) * (1.0 - jag(lock)) * smoothstep(-0.08, 0.03, h.x * comb);
  float fringe = hat == 3 || hat == 7 ? 0.158 - fall : 0.166;
  bool shaved = !on(5);
  bare = shaved ? max(bare, h.y - 0.15) : min(bare, fringe - h.y);
  // no blending: half skin, half grey hair would count as a white thing and get a pale shadow
  bool ring = shaved && hat == 3 && kind == ${kind("kid")};
  if ((!shaved || kind > 0) && !ring && bare < 0.0) col = hair;

  if (h.z < -0.005) {
    float ink = 0.0;
    float jaw = max(h.y - 0.071 - 0.32 * max(0.0, ax - 0.03) + 0.004 * jag(h.x * 90.0), 0.02 - h.y);
    jaw = max(jaw, 0.0135 - length(vec2(h.x * 0.62, h.y - M.w)));
    if (S.y > 0.0) col = mix(col, mix(skin, min(hair, vec3(0.22)), 0.45 * S.y), fill(jaw));
    if (int(S.w) == ${MARK.tan}) col = mix(skin * vec3(0.7, 0.5, 0.4), skin, max(fill(box(vec2(ax, h.y - 0.11), vec2(0.078, 0.029), 0.02)), fill(0.026 - h.y)));

    vec2 e = vec2(ax - E.w, h.y - 0.1065);
    e.y -= E.z * e.x;
    float u = e.x / E.x, beat = floor(uNpcTime * 0.6 + seed * 50.0);
    float blink = step(0.965, fract(uNpcTime * 0.27 + seed * 7.0));
    float open = E.y * (1.0 - blink) * (1.0 - 0.3 * step(0.95, vFace.z));
    float bow = max(0.0, 1.0 - u * u);
    float top = open * (pow(bow, 0.6) - 0.12 * u) - 0.001, bottom = -E.y * 0.62 * bow;
    if (blink > 0.5) top = bottom;
    float inside = max(max(e.y - top, bottom - e.y), (abs(u) - 1.0) * E.x);
    float look = (fract(sin(beat * 12.9) * 43.7) - 0.5) * 0.4 * E.x;
    float iris = length(vec2(e.x - look * side, (e.y - 0.0008) * 0.82)) - min(0.0082, E.y * 0.45 + 0.0048);
    vec3 irisCol = fract(seed * 7.7) > 0.45 ? vec3(0.07, 0.035, 0.018) : vec3(0.10, 0.17, 0.17);
    vec3 ball = mix(vec3(0.78, 0.75, 0.62), irisCol, fill(iris));
    ball = mix(ball, A_INK, fill(iris + min(0.0082, E.y * 0.45 + 0.0048) * 0.5));
    col = mix(col, ball, fill(inside) * (1.0 - blink));
    float lash = (int(S.w) == ${MARK.liner} ? 0.0034 : longHair ? 0.0028 : 0.0021) * mix(0.55, 1.25, smoothstep(-1.0, 0.8, u));
    float reach = step(-1.02, u) * step(u, 1.0);
    ink = max(ink, (1.0 - smoothstep(lash - aPx * 0.5, lash + aPx * 0.5, abs(e.y - top))) * reach);
    ink = max(ink, stroke(e, vec2(E.x * 0.86, 0.0), vec2(E.x * (longHair ? 1.36 : 1.2), longHair ? 0.0035 : -0.001), lash * 0.8, 0.0003));
    ink = max(ink, 0.8 * (1.0 - smoothstep(0.0007, 0.0007 + aPx, abs(e.y - bottom))) * step(0.05, u) * step(u, 0.95));
    ink = max(ink, 0.75 * stroke(e, vec2(-E.x * 0.5, top + 0.0045 + E.y * 0.25), vec2(E.x * 1.0, E.y * 0.6 + 0.0035), 0.0003, 0.0009) * step(0.2, S.x + step(E.y, 0.0065)));

    float bx = clamp((ax - 0.0125) / 0.046, 0.0, 1.0);
    float by = 0.1065 + W.z + W.y * (ax - 0.034) + W.w * 0.012 * (1.0 - 4.0 * (bx - 0.45) * (bx - 0.45)) + (hash3(vec3(seed * 91.0, side, 2.0)) - 0.5) * 0.004;
    float bushy = W.x > 0.008 ? 0.0028 * jag(ax * 210.0) : 0.0;
    float brow = max(abs(h.y - by) - W.x * 0.5 * (1.0 - 0.72 * bx * bx) - bushy, abs(ax - 0.0355) - 0.023);
    vec3 browCol = min(hair, skin * 0.55 + step(0.45, hair.b) * 2.0);
    float browInk = max(abs(h.y - by + W.x * 0.55) - 0.0007, abs(ax - 0.0355) - 0.021);
    col = mix(col, browCol, fill(brow));
    ink = max(ink, fill(browInk) * step(0.25, browCol.r));

    ink = max(ink, stroke(h.xy, vec2(0.0085, 0.0995), vec2(0.0118, 0.0885), 0.0002, 0.0011));
    ink = max(ink, stroke(h.xy, vec2(0.0118, 0.0885), vec2(0.0, 0.0795), 0.0013, 0.0021));
    ink = max(ink, stroke(h.xy, vec2(0.0, 0.0795), vec2(-0.0085, 0.082), 0.0021, 0.0003));

    float smile = step(0.95, vFace.z);
    float mx = h.x / M.x;
    float my = M.w + mix(M.y, 0.55, smile) * 0.011 * (mx * mx - 0.4) + M.z * h.x;
    if (on(7)) {
      float hole = length(vec2(h.x / 0.0115, (h.y - M.w) / 0.0125)) - 1.0;
      col = mix(col, vec3(0.09, 0.014, 0.012), fill(hole * 0.011));
      ink = max(ink, 1.0 - smoothstep(0.0009, 0.0009 + aPx, abs(hole * 0.011)));
    } else {
      ink = max(ink, (1.0 - smoothstep(0.0011, 0.0011 + aPx, abs(h.y - my))) * step(abs(mx), 1.0));
      ink = max(ink, stroke(vec2(ax, h.y - M.z * h.x), vec2(M.x, M.w + mix(M.y, 0.55, smile) * 0.0066), vec2(M.x + 0.0025, M.w + mix(M.y, 0.55, smile) * 0.0066 - 0.0024), 0.0013, 0.0004));
    }
    ink = max(ink, 0.8 * stroke(h.xy, vec2(-0.006, M.w - 0.0105), vec2(0.0065, M.w - 0.0098), 0.0004, 0.0008));

    vec2 f = vec2(ax, h.y);
    if (S.x > 0.3) {
      float k = smoothstep(0.2, 0.8, S.x);
      ink = max(ink, k * stroke(f, vec2(0.018, 0.083), vec2(0.0295, 0.06), 0.0011, 0.0004));
      ink = max(ink, k * stroke(e, vec2(-E.x * 0.7, -E.y - 0.0055), vec2(E.x * 0.55, -E.y - 0.0085), 0.0004, 0.001));
    }
    if (S.x > 0.6) {
      ink = max(ink, stroke(e, vec2(E.x + 0.004, 0.003), vec2(E.x + 0.0125, 0.0075), 0.0009, 0.0003));
      ink = max(ink, stroke(e, vec2(E.x + 0.004, -0.0015), vec2(E.x + 0.0135, -0.003), 0.0009, 0.0003));
      ink = max(ink, stroke(f, vec2(0.0, 0.147), vec2(0.03, 0.149), 0.0009, 0.0003));
    }
    if (S.x > 0.9) ink = max(ink, stroke(f, vec2(0.052, 0.074), vec2(0.047, 0.056), 0.0009, 0.0003));
    if (S.z > 0.4) {
      ink = max(ink, stroke(f, vec2(0.071, 0.081), vec2(0.052, 0.063), 0.0022 * S.z, 0.0003));
      ink = max(ink, stroke(f, vec2(0.073, 0.074), vec2(0.059, 0.061), 0.0016 * S.z, 0.0003));
    }
    int mark = int(S.w);
    if (mark == ${MARK.freckles}) {
      vec2 g = vec2(ax, h.y - 0.0865) * 130.0;
      vec2 i = floor(g);
      float dot_ = length(fract(g) - 0.5 - (vec2(hash3(vec3(i, side)), hash3(vec3(i.yx, side + 3.0))) - 0.5) * 0.6) - 0.16;
      col = mix(col, skin * vec3(0.55, 0.36, 0.28), fill(dot_ / 130.0) * step(abs(h.y - 0.0855), 0.0085) * step(abs(ax - 0.036), 0.019) * step(0.4, hash3(vec3(i, side + 7.0))));
    }
    if (mark == ${MARK.plaster}) {
      vec2 q = vec2(h.x - 0.043, h.y - 0.081);
      q = vec2(q.x * 0.94 + q.y * 0.34, q.y * 0.94 - q.x * 0.34);
      float d = box(q, vec2(0.0125, 0.0045), 0.003);
      col = mix(col, vec3(0.75, 0.52, 0.3), fill(d));
      ink = max(ink, 1.0 - smoothstep(0.0006, 0.0006 + aPx, abs(d)));
    }
    if (mark == ${MARK.mole}) ink = max(ink, fill(length(h.xy - vec2(0.024, 0.0615)) - 0.0019));
    if (mark == ${MARK.scar}) ink = max(ink, stroke(h.xy, vec2(-0.05, 0.128), vec2(-0.043, 0.084), 0.0004, 0.0013) * step(0.004, abs(h.y - 0.1065)));
    col = mix(col, A_INK, clamp(ink, 0.0, 1.0));
  }
  col *= hardAo();
}

void animeHair(inout vec3 col, inout float ro) {
  ro = 0.9;
  vec3 h = vec3(vB.x, vB.y - NECK_Y, vB.z) / HEAD;
  aPx = max(gPx / HEAD, 1e-5) * 0.8;
  float a = atan(h.x, h.z - 0.01), n = a * 3.2 + h.y * 16.0;
  float strand = abs(fract(n) - 0.5), id = floor(n);
  float from = 0.1 + 0.1 * hash3(vec3(id, 3.0, vPar.x)), len = 0.03 + 0.03 * hash3(vec3(id, 9.0, vPar.x));
  float w = 0.0014 * (1.0 - abs(h.y - from) / len);
  col = mix(col, col * 0.2 + A_INK * 0.6, (1.0 - smoothstep(w, w + aPx, strand / 3.2 * 0.1)) * step(0.0, w) * clamp(w / (aPx * 0.4), 0.0, 1.0));
  col *= hardAo();
}
`;
