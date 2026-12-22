export const HEAD_SCALE = 0.86;

/** Faces are drawn, not modelled: a few pencil strokes on flat skin. */
export const DRAWN_FACE = `
void face(inout vec3 col, inout float ro) {
  vec3 h = vec3(vB.x, vB.y - NECK_Y, vB.z) / HEAD;
  float hx = abs(h.x), px = gPx / HEAD;
  ro = 1.0;
  vec3 pen = col * vec3(0.30, 0.20, 0.20);
  float goggles = smoothstep(0.004, -0.004, box(vec2(hx, h.y - 0.112), vec2(0.082, 0.034), 0.02)) * step(h.z, 0.01);
  col = mix(col, col * vec3(0.86, 0.68, 0.58), step(0.4, fract(vWorn.w)) * step(-0.01, h.y) * (1.0 - goggles) * 0.7);
  float beard = smoothstep(0.088, 0.066, h.y + hx * 0.1) * smoothstep(0.0, 0.02, h.y) * smoothstep(0.03, -0.01, h.z);
  col = mix(col, vec3(0.34, 0.31, 0.30), step(0.5, beard) * vFace.w * 0.35);
  if (h.z > -0.03) return;
  #define STROKE(d, w) (1.0 - smoothstep((w) - px * 0.4, (w) + px * 0.8, (d)))
  float side = sign(h.x);
  vec2 at = vec2(0.0385, 0.1);
  vec2 e = vec2(hx, h.y) - at;
  float blink = step(0.965, fract(uNpcTime * 0.27 + vPar.x * 7.0));
  float open = mix(0.0105 * (1.0 - LID * 0.55), 0.0, blink);
  float arch = 1.0 - pow(abs(e.x) / 0.0175, 2.0);
  float upper = open * arch - 0.0035 * smoothstep(0.0, 0.02, e.x) - 0.001, lower = -0.0062 * arch * (1.0 - blink) - 0.001;
  float inside = step(abs(e.x), 0.0165) * smoothstep(-px, px, upper - e.y) * smoothstep(-px, px, e.y - lower);
  float look = sin(uNpcTime * 0.35 + vPar.x * 30.0) * 0.0025;
  float iris = length((e - vec2(look * side, 0.0008)) * vec2(1.0, 0.86));
  vec3 eye = mix(vec3(0.80, 0.78, 0.72), vec3(0.10, 0.075, 0.06), STROKE(iris, 0.0088));
  eye = mix(eye, vec3(0.95), STROKE(length(e - vec2(look * side - 0.003 * side, 0.004)), 0.0016));
  col = mix(col, eye, inside);
  float lid = STROKE(abs(e.y - upper), 0.0014 + 0.0011 * smoothstep(-0.015, 0.016, e.x)) * step(abs(e.x), 0.0185);
  float ink = lid;
  ink = max(ink, 0.5 * STROKE(abs(e.y - lower), 0.0005) * step(abs(e.x + 0.002), 0.010));
  ink = max(ink, 0.45 * STROKE(abs(e.y - upper - 0.0065 + e.x * 0.05), 0.0004) * step(abs(e.x), 0.0145));
  vec2 b = e - vec2(0.001, 0.0305 + 0.006 * vFace.y);
  float browW = 0.0034 * (1.0 - smoothstep(0.004, 0.024, b.x)) + 0.0008;
  float brow = STROKE(abs(b.y + b.x * b.x * 9.0 - b.x * 0.08), browW) * step(-0.021, b.x) * step(b.x, 0.025);
  col = mix(col, vC1 * 0.42, brow * 0.9);
  float nose = STROKE(segment(vec2(h.x, h.y), vec2(0.0085, 0.069), vec2(0.0125, 0.0735)), 0.0009);
  nose = max(nose, STROKE(segment(vec2(h.x, h.y), vec2(-0.004, 0.0675), vec2(0.0065, 0.0665)), 0.0008));
  ink = max(ink, nose * 0.85);
  float older = smoothstep(0.35, 0.9, AGE);
  float lines = STROKE(segment(vec2(hx, h.y), vec2(0.0195, 0.068), vec2(0.0275, 0.052)), 0.0005);
  lines = max(lines, STROKE(segment(e, vec2(0.0225, 0.001), vec2(0.0305, 0.005)), 0.0004));
  lines = max(lines, STROKE(segment(e, vec2(0.0225, -0.002), vec2(0.030, -0.005)), 0.0004));
  lines = max(lines, STROKE(segment(e, vec2(-0.009, -0.0125), vec2(0.007, -0.0145)), 0.0004));
  ink = max(ink, lines * older * 0.6);
  float curve = vFace.z, crooked = fract(vPar.x * 31.7) - 0.5;
  float my = 0.0455 + curve * (h.x * h.x * 11.0 - 0.002) + h.x * crooked * 0.12;
  float mouth = STROKE(abs(h.y - my), 0.0011) * step(hx, 0.0165);
  if (on(7)) mouth = STROKE(length(vec2(h.x / 0.8, h.y - 0.0455)), 0.008);
  ink = max(ink, mouth);
  ink = max(ink, 0.35 * STROKE(abs(h.y - 0.0375), 0.0005) * step(hx, 0.006));
  col = mix(col, pen, ink);
}

void eye(inout vec3 col, inout float ro) { ro = 1.0; }
`;

export function drawnPeople(fragment: string): string {
  const from = fragment.indexOf("void face(");
  const to = fragment.indexOf("void beanie(");
  if (from < 0 || to < 0) throw new Error("painted: the body shader changed");
  return (fragment.slice(0, from) + DRAWN_FACE + fragment.slice(to))
    .replace("gFine = clamp(1.0 - pixel * 260.0, 0.0, 1.0);", "gFine = 0.0;")
    .replace("col *= mix(1.0, vAo, 0.9);", "col *= vMat == 4 ? 1.0 : mix(0.66, 1.0, smoothstep(0.5, 0.54, vAo));")
    .replace(
      "col *= 0.72 + 0.5 * grain(vec3(vB.x * 260.0, vB.y * 26.0, vB.z * 260.0));",
      "col *= mix(0.78, 1.0, smoothstep(0.42, 0.46, grain(vec3(vB.x * 90.0, vB.y * 9.0, vB.z * 90.0))));",
    );
}

export function drawnPeopleVertex(vertex: string): string {
  return vertex
    .replace(
      "vec3 objectNormal = mat3(skin) * normal;",
      `vec3 drawnN = normal;
if (int(aMeta.x + 0.5) == 4) drawnN = normalize(mix(normal, normalize(position - vec3(0.0, NECK_Y + 0.1 * HEAD, 0.02)), 0.92));
vec3 objectNormal = mat3(skin) * drawnN;`,
    )
    .replace("p = h * HEAD + vec3(0.0, NECK_Y, 0.0);", `p = h * HEAD * ${HEAD_SCALE.toFixed(2)} + vec3(0.0, NECK_Y, 0.0);`)
    .replace("bool pomless = mat == 14 && hat == 4;", "bool pomless = mat == 14 && hat == 4 || mat == 11 || mat == 5 && show == 0;");
}
