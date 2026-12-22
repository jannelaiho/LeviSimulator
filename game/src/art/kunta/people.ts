import type * as THREE from "three";
import type { Look, Pose } from "../../npc/rig";
import type { Cast } from "../../npc/body/cast";
import { glsl, INKS } from "./inks";

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Long heads, a nose that arrives first, narrow shoulders, big feet. */
const SHAPE = `
if (onHead) {
  vec3 h = (rest - vec3(0.0, NECK_Y, 0.0)) / HEAD;
  if (mat == 4) {
    float w = 1.0 - smoothstep(0.013, 0.036, length((h - vec3(0.0, 0.088, -0.1)) * vec3(1.15, 0.72, 0.5)));
    float own = (0.4 + 0.65 * fract(vPar.x * 17.3)) * (0.35 + 0.65 * smoothstep(0.0, 0.3, vFace.y));
    h.z -= 0.075 * w * own;
    h.y -= 0.024 * w * own;
    h.x *= 1.0 + 0.55 * w;
  }
  if (mat == 11) h += vec3((abs(h.x) - KEYE.x) * sign(h.x) * step(KEYE.x, abs(h.x)), h.y - KEYE.y, 0.0) * 0.6 - vec3(0.0, 0.0, 0.005);
  if (mat == 5 && show == 0) h += vec3(0.0, 0.018, -0.006);
  h *= vec3(0.88, 1.2, 0.96);
  rest = h * HEAD + vec3(0.0, NECK_Y + 0.03 * smoothstep(-0.03, 0.02, h.y), 0.0);
} else {
  rest.x -= sign(rest.x) * min(abs(rest.x), KSHOULDER) * 0.2;
  if (mat == 1 && outfit == 0) rest -= normal * 0.03 * smoothstep(HIP_Y - 0.36, HIP_Y - 0.26, rest.y);
  if (mat == 3) { rest.z = rest.z * 1.22 - 0.012; rest.x += sign(rest.x) * 0.02; }
}
`;

const DRAW = `
void drawPerson(inout vec3 col) {
  const vec3 W = vec3(0.3, 0.59, 0.11);
  const vec3 INK = vec3(0.013);
  float own = max(dot(vC1, W), 1e-3), now = dot(col, W);
  vec3 h = vec3(vB.x, vB.y - NECK_Y, vB.z) / HEAD;
  if (vMat == 4 || vMat == 16) {
    col = vC1;
    if (vMat == 4 && h.z < -0.03) {
      float off = (fract(vPar.x * 5.3) - 0.5) * 0.014;
      float m = segment(h.xy, vec2(-0.02 + off, 0.043), vec2(0.019 + off, 0.0445 + 0.004 * (fract(vPar.x * 9.1) - 0.4)));
      col = mix(col, INK, line(m, 0.0016));
      col = mix(col, INK, 0.9 * line(segment(vec2(abs(h.x), h.y), vec2(0.036, 0.062), vec2(0.041, 0.047)), 0.001) * step(0.5, AGE));
      float tip = length((h.xy - vec2(0.0, 0.083)) * vec2(1.0, 0.92));
      col = mix(col, INK, line(tip - 0.0165, 0.0011) * step(h.y, 0.086 + 0.006 * sign(h.x) * (vPar.x - 0.5)));
      vec2 e = vec2(abs(h.x), h.y) - vec2(EYE.x, EYE.y - NECK_Y) / HEAD;
      col = mix(col, INK, 0.9 * line(segment(e, vec2(-0.011, -0.025), vec2(0.014, -0.023)), 0.001) * step(0.35, AGE));
    }
  } else if (vMat == 11) {
    vec2 e = (vec2(abs(vB.x), vB.y) - EYE.xy) / EYE_R;
    float side = sign(vB.x);
    float blink = step(0.975, fract(uNpcTime * 0.19 + vPar.x * 7.0));
    float lid = mix(0.2 - 0.25 * LID, -0.6, blink);
    vec2 look = vec2(0.18 + 0.16 * sin(floor(uNpcTime * 0.3 + vPar.x * 20.0) * 2.4) * side, lid - 0.24);
    col = vec3(0.93, 0.92, 0.87);
    if (length(e - look) < 0.24) col = INK;
    if (e.y > lid) col = vC1;
    if (abs(e.y - lid) < 0.1) col = INK;
  } else if (vMat == 5 || vMat == 3 && vB.y > 0.026) col = vC1;
  else if (vMat != 8 && vMat != 9) {
    vec3 hue = abs(col / max(now, 1e-3) - vC1 / own);
    if (now < own * 1.6 && max(hue.r, max(hue.g, hue.b)) < 0.35) col = vC1;
  }
}
`;

export function drawBody(material: THREE.MeshStandardMaterial): void {
  const today = material.onBeforeCompile;
  material.onBeforeCompile = (sh: Shader, renderer) => {
    today.call(material, sh, renderer);
    const eye = /const vec3 EYE = vec3\(([^)]*)\)/.exec(sh.fragmentShader)?.[1];
    const shoulder = /const vec2 SHOULDER = vec2\(([\d.]+)/.exec(sh.fragmentShader)?.[1];
    if (!eye || !shoulder) throw new Error("kunta: the character shader has changed");
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\n")
      .replace(
        "vBody = vec4(position, ao);",
        `vec3 KEYE = (vec3(${eye}) - vec3(0.0, NECK_Y, 0.0)) / HEAD;\nfloat KSHOULDER = ${shoulder};\n${SHAPE}\nvBody = vec4(position, ao);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("void main() {", `${DRAW}\nvoid main() {`)
      .replace(
        "shadeCharacter(diffuseColor.rgb, bodyRoughness);",
        (line) =>
          `${line}\ndrawPerson(diffuseColor.rgb);\nbool kSkin = vMat == 4 || vMat == 16 || vMat == 11 || vMat == 2 && vBits.z == 0 && vC1.r > vC1.b * 1.8;`,
      )
      .replace(
        "#include <opaque_fragment>",
        `#include <opaque_fragment>\ngl_FragColor.a = 1.0; // people keep their daytime colours at night, so that a face can be read anywhere\nif (kSkin) gl_FragColor.rgb = dot(diffuseColor.rgb, vec3(1.0)) < 0.06 ? ${glsl(INKS.line)} : pow(diffuseColor.rgb, vec3(0.4545));`,
      );
  };
  material.customProgramCacheKey = () => "kunta-body";
}

const HEM = 1.75;
const COAT = Number.parseInt(INKS.ochre.slice(1), 16);
const snowMaster = (coat: THREE.Color): Cast => ({
  kind: 0,
  belly: -0.3,
  hem: HEM,
  flare: 0.3,
  headWide: -0.05,
  headLong: 0.1,
  jaw: -0.35,
  nose: 0.6,
  noseDrop: 0.2,
  ears: 0.9,
  lid: 0.55,
  brow: 0,
  age: 0.33,
  mouth: 0,
  stubble: 0,
  goggleTan: 0,
  dirt: 0,
  glasses: 0,
  scarf: 0,
  cloth: 0,
  hat: 3,
  slump: 0,
  leanBack: 0.3,
  wide: 0,
  stance: 0,
  shuffle: 0,
  jacketTint: coat.r + coat.g * 2 + coat.b * 4,
  hatTint: -1,
});

/** The acting snow master: 41, on the third fixed-term contract, bareheaded because hats are next year's budget. */
export function dressPlayer(look: Look): void {
  if (look.cast?.hem === HEM && look.jacket.getHex() === COAT) return;
  const set = (k: "jacket" | "pants" | "hat" | "glove" | "boot" | "scarf" | "skin", hex: string) => {
    look[k] = look[k].clone().set(hex);
  };
  set("jacket", INKS.ochre);
  set("pants", INKS.concrete);
  set("hat", INKS.bark);
  set("glove", INKS.putty);
  set("boot", INKS.line);
  set("scarf", INKS.wine);
  set("skin", "#efc3a2");
  look.accent = look.jacket.clone().set(INKS.bark);
  look.hair = look.jacket.clone().set(INKS.bark);
  look.gear = look.gear.clone().set(INKS.brick);
  Object.assign(look, {
    hatType: 0,
    hatless: true,
    scale: 1.06,
    bulk: 0.92,
    limb: 0.9,
    feat: (1 << 5) | (1 << 8) | (1 << 10),
    mouth: 1 << 8,
    seed: 0.23,
    stoop: 0,
  });
  look.cast = snowMaster(look.jacket);
}

/** Never slouches, never swings an arm that is holding equipment. */
export function posePlayer(p: Pose, mode: string, speed: number): void {
  if (mode === "walk") {
    p.torsoPitch *= 0.3;
    p.shL = 1.05;
    p.elbowL = 0.45;
    p.armOutL = 0.12;
    p.shR = 0.35 + p.shR * 0.12;
    p.elbowR = 1.5;
    p.armOutR = 0.02;
    p.headPitch = -0.16;
    if (speed < 0.3) p.headYaw = 0.34;
  } else if (mode === "ski") {
    p.torsoPitch *= 0.12;
    p.torsoRoll *= 0.3;
    p.crouch *= 0.2;
    p.headPitch = -0.14;
    for (const k of ["hipL", "hipR", "kneeL", "kneeR"] as const) p[k] *= 0.35;
  }
}
