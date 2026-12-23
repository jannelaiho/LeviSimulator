import * as THREE from "three";
import { recast } from "../../npc/body/cast";
import { FEAT, type Look } from "../../npc/rigTypes";
import { glsl, INKS } from "./inks";

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Dyes that only clothes have, so that two people in different jackets never print alike. Soot is black cloth: the pen still shows on it. */
export const DYES = {
  soot: "#43454b",
  plum: "#6f5a8e",
  rose: "#cc7488",
  teal: "#3b8288",
  moss: "#8c9a4c",
  cobalt: "#3f7fb4",
  royal: "#2f4f94",
  cerise: "#a63c6a",
  camel: "#a98c62",
  flannel: "#6a6f76",
} as const;
const COLOURED = Object.values(DYES).filter((dye) => dye !== DYES.soot);

const DYE_GLSL = `
vec3 kuntaDye(vec3 linear) {
  vec3 pick = kuntaInk(linear);
  vec3 c = pow(clamp(linear, 0.0, 1.0), vec3(0.4545));
  const vec3 W = vec3(0.3, 0.55, 0.15);
  float g = dot(c, W);
  if (pick == ${glsl(INKS.line)}) return ${glsl(DYES.soot)};
  vec3 off = (c - g) - (pick - dot(pick, W));
  float best = (g - dot(pick, W)) * (g - dot(pick, W)) + 2.2 * dot(off, off);
  const vec3 dyes[${COLOURED.length}] = vec3[${COLOURED.length}](${COLOURED.map(glsl).join(", ")});
  for (int i = 0; i < ${COLOURED.length}; i++) {
    float k = dot(dyes[i], W);
    vec3 hue = (c - g) - (dyes[i] - k);
    float d = (g - k) * (g - k) + 2.2 * dot(hue, hue);
    if (d < best) { best = d; pick = dyes[i]; }
  }
  return pick;
}
`;

const VARY = "flat varying vec3 vKunta;\n#define BROW vKunta.x\n#define NOSE vKunta.y\n#define KID (vKunta.z > 0.5)\n";
const KID_KIND = "3.0";

/** Long heads, a nose that arrives first, narrow shoulders, big feet. Children are a round head on a small coat. */
const SHAPE = `
vKunta = vec3(skull.w, vWorn.x, step(abs(vPar.w - ${KID_KIND}), 0.5));
bool kid = KID;
if (show == 48 && hat != 1) rest.xz *= 1.07;
if (onHead) {
  vec3 h = (rest - vec3(0.0, NECK_Y, 0.0)) / HEAD;
  if (mat == 4) {
    float w = 1.0 - smoothstep(0.013, 0.036, length((h - vec3(0.0, 0.088, -0.1)) * vec3(1.15, 0.72, 0.5)));
    if (hat == 1) w *= smoothstep(0.106, 0.09, h.y); // the goggles sit on the bridge of the nose
    float own = kid ? 0.12 : 0.4 + 0.75 * clamp(vWorn.x, 0.0, 1.0) + 0.3 * (fract(vPar.x * 17.3) - 0.5);
    h.z -= 0.075 * w * own;
    h.y -= 0.03 * w * own * (0.4 + clamp(vWorn.y, -0.4, 1.0));
    h.x *= 1.0 + 0.55 * w * min(1.0, own);
  }
  if (mat == 11) {
    if (hat == 1) h = vec3(0.0, KEYE.y, 0.0);
    else h += vec3((abs(h.x) - KEYE.x) * sign(h.x) * step(KEYE.x, abs(h.x)), h.y - KEYE.y, 0.0) * 0.6 - vec3(0.0, 0.0, 0.005);
  }
  if (mat == 5 && show == 0) h = vec3(0.0, KEYE.y, 0.0);
  h *= kid ? vec3(1.12, 1.06, 1.1) : vec3(0.88, 1.2, 0.96);
  rest = h * HEAD + vec3(0.0, NECK_Y + 0.03 * smoothstep(-0.03, 0.02, h.y), 0.0);
} else {
  build.x *= build.x > 0.0 ? 1.5 : 1.0;
  rest.x -= sign(rest.x) * min(abs(rest.x), KSHOULDER) * 0.2;
  if (mat == 1 && outfit == 0) rest -= normal * 0.03 * smoothstep(HIP_Y - 0.36, HIP_Y - 0.26, rest.y);
  if (mat == 3) { rest.z = rest.z * 1.22 - 0.012; rest.x += sign(rest.x) * 0.02; }
}
`;

// Pen widths are in head units and never thinner than a pixel. kPx is measured across the face only: on the side of a long nose the depth runs away.
const DRAW = `
${DYE_GLSL}
bool kPenned = false;
float kPx = 1e-3;
float pen(float d, float w) { w = max(w, 0.55 * kPx); return 1.0 - smoothstep(w - 0.45 * kPx, w + 0.55 * kPx, abs(d)); }
void drawFace(inout vec3 col, vec3 h) {
  const vec3 INK = vec3(0.013);
  float hx = abs(h.x), near = 1.0 - smoothstep(0.0035, 0.006, kPx), mid = 1.0 - smoothstep(0.012, 0.018, kPx);
  float size = KID ? 0.35 : 0.65 + 0.5 * clamp(NOSE, 0.0, 1.0);
  float off = KID ? 0.0 : (fract(vPar.x * 5.3) - 0.5) * 0.014, my = 0.0425 + vFace.z * ((h.x - off) * (h.x - off) * 16.0 - 0.003) + (h.x - off) * (fract(vPar.x * 9.1) - 0.5) * 0.2;
  float mouth = pen(h.y - my, 0.0015) * step(abs(h.x - off), 0.017 + 0.007 * abs(vFace.z));
  if (on(7)) mouth = 1.0 - smoothstep(0.9, 1.1, length(vec2(h.x / 0.012, (h.y - 0.042) / 0.011)));
  col = mix(col, INK, mouth * mid);
  float tip = length((h.xy - vec2(0.0, 0.083)) * vec2(1.0, 0.92));
  col = mix(col, INK, pen(tip - 0.0165 * size - 0.004, 0.0011) * step(h.y, 0.084 + 0.006 * sign(h.x) * (vPar.x - 0.5)) * mid);
  if (KID) return;
  float lines = pen(segment(vec2(hx, h.y), vec2(0.036, 0.062), vec2(0.041, 0.047)), 0.0009) * step(0.5, AGE);
  vec2 e = vec2(hx, h.y) - vec2(EYE.x, EYE.y - NECK_Y) / HEAD;
  lines += pen(segment(e, vec2(-0.011, -0.025), vec2(0.014, -0.023)), 0.0009) * step(0.35, AGE);
  vec2 cell = vec2(h.x, h.y + h.x * 0.3) * 105.0, dot_ = fract(cell + vec2(0.5 * mod(floor(cell.y), 2.0), 0.0)) - 0.5;
  float jaw = step(h.y + hx * 0.1, 0.062) * step(0.008, h.y) * step(0.008, abs(h.y - my));
  lines += (1.0 - smoothstep(0.1, 0.2, length(dot_))) * step(0.45, hash3(vec3(floor(cell + vec2(0.5 * mod(floor(cell.y), 2.0), 0.0)), 7.0))) * jaw * step(0.35, vFace.w);
  col = mix(col, INK, clamp(lines, 0.0, 1.0) * 0.9 * near);
}
void drawEye(inout vec3 col) {
  const vec3 INK = vec3(0.013);
  vec2 e = (vec2(abs(vB.x), vB.y) - EYE.xy) / EYE_R;
  float side = sign(vB.x), px = kPx * HEAD / EYE_R / 1.6;
  float blink = step(0.975, fract(uNpcTime * 0.19 + vPar.x * 7.0));
  float open = KID ? 0.62 : 0.42 - 0.62 * LID;
  float lid = mix(open, -0.6, blink) + clamp(BROW, -0.7, 0.7) * 0.42 * e.x;
  vec2 look = vec2(0.18 + 0.16 * sin(floor(uNpcTime * 0.3 + vPar.x * 20.0) * 2.4) * side, KID ? -0.02 : min(open, 0.3) - 0.24);
  float ball = max(KID ? 0.3 : 0.24, 0.75 * px);
  col = vec3(0.93, 0.92, 0.87);
  if (length(e - look) < ball) col = INK;
  if (e.y > lid) col = vC1;
  if (abs(e.y - lid) < max(KID ? 0.06 : 0.09 + 0.07 * AGE, 0.6 * px)) col = INK;
}
void drawCloth(inout vec3 col) {
  const vec3 W = vec3(0.3, 0.59, 0.11);
  float own = max(dot(vC1, W), 1e-3), now = dot(col, W);
  vec3 hue = abs(col / max(now, 1e-3) - vC1 / own);
  float trim = max(dot(vC2, W), 1e-3);
  vec3 trimHue = abs(col / max(now, 1e-3) - vC2 / trim);
  if (now < own * 1.6 && max(hue.r, max(hue.g, hue.b)) < 0.35) col = vC1;
  else if (now > 0.03 && now < trim * 1.6 && max(trimHue.r, max(trimHue.g, trimHue.b)) < 0.35) col = vC2;
  else kPenned = now < 0.03 && own > 0.03;
  if (vMat != 0 || CLOTH != 3 && CLOTH != 4 || kPx > 0.006) return;
  // a quilted coat is a few short strokes, not a pattern
  float tall = CLOTH == 3 ? 0.058 : 0.105, at = (vB.y - TORSO_Y) / tall, row = floor(at + 0.5);
  float start = 0.045 + 0.05 * hash3(vec3(row, sign(vB.x), 4.0));
  float stroke = pen((at - row) * tall / HEAD, 0.0011) * step(start, abs(vB.x)) * step(abs(vB.x), start + 0.045);
  if (stroke > 0.5) { col = vec3(0.013); kPenned = true; }
}
void drawPerson(inout vec3 col, vec2 across) {
  kPx = max(across.x, across.y) / HEAD;
  vec3 h = vec3(vB.x, vB.y - NECK_Y, vB.z) / HEAD;
  if (vMat == 4 || vMat == 16) {
    col = vC1;
    if (vMat == 4 && h.z < -0.03) drawFace(col, h);
  } else if (vMat == 11) drawEye(col);
  else if (vMat == 5) {
    col = vC1;
    vec2 tuft = vec2(atan(h.x, -h.z) * 7.0, h.y * 30.0);
    tuft.y += 0.5 * mod(floor(tuft.x), 2.0);
    bool beard = h.y < 0.075 && h.z < 0.0 && kPx < 0.005;
    if (beard && abs(fract(tuft.x) - 0.5) < 0.09 && abs(fract(tuft.y) - 0.5) < 0.24) col = vec3(0.013);
  }
  else if (vMat == 3 && vB.y > 0.026) {
    bool buckle = on(17) && vBN.z < -0.15 && kPx < 0.012 && min(abs(vB.y - 0.056), abs(vB.y - 0.086)) < 0.004;
    col = buckle ? vec3(0.013) : vC1;
  }
  else if (vMat == 8) {
    vec2 q = vec2(vB.x, vB.y - EYE.y) / HEAD;
    bool lens = max(abs(q.y - 0.004) - 0.03 + 0.12 * max(0.0, abs(q.x) - 0.055), NOSE_ROOM(q)) < 0.0 && h.z < -0.045;
    float glare = abs(q.x + q.y * 0.7 + 0.03);
    col = !lens ? vec3(0.013) : glare < 0.007 ? vec3(0.93) : vec3(0.68, 0.36, 0.04);
  } else if (vMat != 9) drawCloth(col);
}
`;

const PRINT = `
if (styleL.w > 0.5) {
  gl_FragColor.a = 1.0; // people keep their daytime colours at night, so that a face can be read anywhere
  vec3 own = pow(diffuseColor.rgb, vec3(0.4545));
  if (kSkin) gl_FragColor.rgb = dot(diffuseColor.rgb, vec3(1.0)) < 0.06 ? ${glsl(INKS.line)} : own;
  else gl_FragColor.rgb = kPenned || vMat == 5 || vMat == 8 || vMat == 9 ? kuntaInk(diffuseColor.rgb) : kuntaDye(diffuseColor.rgb);
}`;

function insert(code: string, from: string, to: string): string {
  if (!code.includes(from)) throw new Error(`kunta people: the shader has no "${from}"`);
  return code.replace(from, () => to);
}

export function drawBody(material: THREE.MeshStandardMaterial): void {
  const today = material.onBeforeCompile;
  material.onBeforeCompile = (sh: Shader, renderer) => {
    today.call(material, sh, renderer);
    const eye = /const vec3 EYE = vec3\(([^)]*)\)/.exec(sh.fragmentShader)?.[1];
    const shoulder = /const vec2 SHOULDER = vec2\(([\d.]+)/.exec(sh.fragmentShader)?.[1];
    if (!eye || !shoulder) throw new Error("kunta: the character shader has changed");
    const consts = `vec3 KEYE = (vec3(${eye}) - vec3(0.0, NECK_Y, 0.0)) / HEAD;\nfloat KSHOULDER = ${shoulder};`;
    sh.vertexShader = VARY + insert(sh.vertexShader, "if (onHead) shapeHead(", `${consts}\n${SHAPE}\nif (onHead) shapeHead(`);
    const shade = "shadeCharacter(diffuseColor.rgb, bodyRoughness);";
    const skin =
      "bool kSkin = vMat == 20 || vMat == 4 || vMat == 16 || vMat == 11 || vMat == 2 && (vBits.z > 0 || vC1.r > vC1.b * 1.8) || vBits.z == 2 && vMat == 15;";
    let fragment = insert(sh.fragmentShader, "void main() {", `${DRAW}\nvoid main() {\nvec2 kAcross = fwidth(vB.xy);`);
    fragment = insert(fragment, shade, `${shade}\nif (styleL.w > 0.5) drawPerson(diffuseColor.rgb, kAcross);\n${skin}`);
    sh.fragmentShader = VARY + insert(fragment, "#include <opaque_fragment>", `#include <opaque_fragment>${PRINT}`);
  };
  material.customProgramCacheKey = () => "kunta-body";
}

/** Skis, poles, whatever hands hold, and people too far away for a body: the same dyes, readable at night. */
export function drawCrowd(material: THREE.MeshStandardMaterial): void {
  const today = material.onBeforeCompile;
  material.onBeforeCompile = (sh: Shader, renderer) => {
    today.call(material, sh, renderer);
    const fragment = insert(sh.fragmentShader, "void main() {", `${DYE_GLSL}\nvoid main() {`);
    const print = "if (styleL.w > 0.5) gl_FragColor = vec4(kuntaDye(vColor.rgb), 1.0);";
    sh.fragmentShader = insert(fragment, "#include <opaque_fragment>", `#include <opaque_fragment>\n${print}`);
  };
  material.customProgramCacheKey = () => "kunta-crowd";
}

/** Places in the peopleParts list, which is indexed by PART in npc/rig.ts; a style must not import the rig. */
export const PRINTED = { shovel: 20, farFigure: 27 } as const;
const OWN_COLOR = 1;
const HIP = 0.8;
const CHIN = 1.62;
const HAT_BRIM = 1.81;
const SHAFT_R = 0.03;
const BANDS = 7;

const linear = (hex: string): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** Far figures get a face under a dark hat, and legs that reach the coat. */
function faceFar(part: THREE.BufferGeometry): void {
  const [at, color, tone] = ["position", "color", "npcTone"].map((name) => part.getAttribute(name));
  for (let i = 0; i < at.count; i++) {
    if (color.getX(i) < 0.9 && at.getY(i) > HIP && at.getY(i) < CHIN) at.setY(i, at.getY(i) + 0.15);
    if (at.getY(i) < CHIN || color.getX(i) > 0.9) continue;
    color.setXYZ(i, ...linear(at.getY(i) > HAT_BRIM ? DYES.soot : INKS.putty));
    tone.setX(i, OWN_COLOR);
  }
}

/** Every snow shovel has a shaft in red and white bands, for measuring. */
function bandShaft(part: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = part.index ? part.toNonIndexed() : part;
  const at = g.getAttribute("position");
  const shaft: number[] = [];
  const blade: number[] = [];
  for (let i = 0; i < at.count; i += 3) {
    const thin = [i, i + 1, i + 2].every((k) => Math.hypot(at.getX(k), at.getZ(k)) < SHAFT_R);
    (thin ? shaft : blade).push(i, i + 1, i + 2);
  }
  if (!shaft.length) return part;
  const ys = shaft.map((i) => at.getY(i));
  const low = Math.min(...ys);
  const band = (Math.max(...ys) - low) / BANDS;
  const order = [...blade, ...Array.from({ length: BANDS }, () => shaft).flat()];
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const n = a.itemSize;
    const to = new Float32Array(order.length * n);
    order.forEach((i, k) => {
      for (let c = 0; c < n; c++) to[k * n + c] = a.array[i * n + c];
    });
    out.setAttribute(name, new THREE.BufferAttribute(to, n));
  }
  const [pos, color, tone] = ["position", "color", "npcTone"].map((name) => out.getAttribute(name));
  for (let k = blade.length; k < order.length; k++) {
    const b = Math.floor((k - blade.length) / shaft.length);
    pos.setY(k, low + (b + (pos.getY(k) - low) / (band * BANDS)) * band);
    color.setXYZ(k, ...linear(b % 2 ? INKS.paper : INKS.brick));
    tone.setX(k, OWN_COLOR);
  }
  out.setIndex(order.map((_, k) => k));
  return out;
}

export function printParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  faceFar(parts[PRINTED.farFigure]);
  parts[PRINTED.shovel] = bandShaft(parts[PRINTED.shovel]);
  return parts;
}

/** The municipality's snow master: a long ochre coat, no hat in any weather, and a nose for snow. */
export function snowMaster(look: Look): Look {
  const c = (hex: string) => new THREE.Color(hex);
  return recast(
    {
      ...look,
      jacket: c(INKS.ochre),
      pants: c(INKS.concrete),
      glove: c(INKS.putty),
      hair: c(INKS.bark),
      hatType: 0,
      stoop: 0,
      bulk: 0.95,
      limb: 0.9,
      feat: FEAT.HAIR | FEAT.MITTEN | FEAT.POCKETS | FEAT.LACES,
    },
    {
      hat: 3,
      hem: 2.1,
      flare: 0.3,
      cloth: 0,
      belly: -0.1,
      headLong: 0.12,
      nose: 1,
      noseDrop: 0.2,
      lid: 0.5,
      brow: 0.3,
      age: 0.6,
      mouth: -0.4,
      scarf: 0,
      glasses: 0,
      stubble: 0,
    },
  );
}
