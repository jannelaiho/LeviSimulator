import type * as THREE from "three";
import { platesOf } from "./plates";

// How big a person is on the page, measured at one point, so that all of them simplifies at once: 4.5 is about 7 m away in the game's own view.
const AWAY = "flat varying float vAway;\n";
const FAR = "vAway > 4.5";
const away = (at: string): string => `vAway = -(viewMatrix * ${at}).z / projectionMatrix[1][1];\n`;

/**
 * People in ink. The painted colours become three printable tones, skin stays on the paper, and faces are drawn again
 * with pen lines that keep their width as somebody walks away. Runs after shadeCharacter() and uses its varyings.
 * `mangaFloor` is the least light the key in patch.ts may leave here.
 */
const BODY_TONE = `
#define MANGA_KEY
#define MANGA_PERSON
#define MANGA_PLATES
float mangaFloor = 0.0;
vec3 mangaPlates = vec3(0.0);
bool mangaWarm = vC1.r > 1.25 * vC1.b;
if (styleL.w > 0.5) {
  const vec3 W = vec3(0.3, 0.59, 0.11), PAPER = vec3(0.9, 0.81, 0.49);
  vec3 h = vec3(vB.x, vB.y - NECK_Y, vB.z) / HEAD;
  float hx = abs(h.x), pen = gPx / HEAD;
  float key = 0.16 + dot(normalize(vNormal), vec3(-0.58, 0.5, 0.64));
  float ao = mix(1.0, vAo, 0.9);
  float own = max(dot(vC1, W), 1e-3), now = dot(diffuseColor.rgb, W) / max(ao, 0.05);
  bool bareSkin = vBits.z == 2 && (vMat == 15 || vMat == 2);
  float ink = 0.0;
  bool deep = own < 0.16;
  vec3 skin = deep ? vec3(0.5, 0.45, 0.3) : PAPER;
  if (vMat == 4) {
    bool face = h.z < -0.03 && h.y > 0.0;
    float nose = smoothstep(0.024, 0.018, hx) * smoothstep(0.07, 0.076, h.y);
    if (face && nose < 0.5) mangaFloor = (deep ? smoothstep(0.066, 0.05, hx) : smoothstep(0.086, 0.07, hx)) * smoothstep(0.012, 0.03, h.y);
    if (face) {
      vec2 p = vec2(hx, h.y), e = p - vec2(EYE.x, EYE.y - NECK_Y) / HEAD;
      float ball = EYE_R / HEAD, crooked = fract(vPar.x * 31.7) - 0.5;
      float my = 0.0515 + vFace.z * (h.x * h.x * 15.0 - 0.003) + h.x * crooked * 0.16;
      float wide = 0.02 + 0.007 * abs(vFace.z);
      if (on(7)) ink = 1.0 - smoothstep(0.85, 1.05, length(vec2(h.x / 0.0115, (h.y - 0.0515) / 0.013)));
      else ink = line(h.y - my, max(0.0012, pen * 0.8)) * step(hx, wide);
      float w = max(0.0008, pen * 0.55);
      float lines = line(segment(p, vec2(0.0175, 0.083), vec2(0.031, 0.052 - 0.01 * AGE)), w) * step(0.45, AGE);
      lines += line(segment(e, vec2(-0.004, -ball * 1.12), vec2(0.016, -ball * 0.98)), w) * step(0.62, LID + AGE * 0.35);
      lines += (line(segment(e, vec2(0.026, 0.003), vec2(0.038, 0.01)), w) + line(segment(e, vec2(0.027, -0.003), vec2(0.039, -0.006)), w)) * step(0.6, AGE);
      lines += line(h.y - 0.0425 - h.x * crooked * 0.1, w) * step(hx, 0.009);
      float jaw = smoothstep(0.08, 0.066, h.y + hx * 0.1) * smoothstep(0.004, 0.02, h.y);
      lines += jaw * step(0.35, vFace.w) * step(0.012, abs(h.y - my) + max(0.0, hx - wide))
        * line(fract(h.y * 95.0 + hx * 20.0) - 0.5, 0.11) * step(0.5, fract(h.x * 70.0 + floor(h.y * 95.0 + hx * 20.0) * 0.37));
      ink = step(0.5, vAway < 1.1 ? max(ink, lines) : ink);
      if (ink > 0.5) mangaFloor = 1.0;
    }
    diffuseColor.rgb = skin * (1.0 - clamp(ink, 0.0, 1.0));
  } else if (vMat == 11) {
    float side = sign(vB.x), dot_ = max(0.36, gPx * 1.3 / EYE_R);
    vec2 e = (vec2(abs(vB.x), vB.y) - EYE.xy) / EYE_R;
    float blink = step(0.965, fract(uNpcTime * 0.27 + vPar.x * 7.0));
    float upper = mix(0.66 - LID * 0.78, -0.5, blink) - e.x * e.x * (0.2 + 0.3 * AGE) - max(0.0, e.x) * 0.22 * AGE;
    float look = e.x - sin(uNpcTime * 0.7 + vPar.x * 30.0) * 0.12 * side;
    ink = (1.0 - smoothstep(dot_ - 0.04, dot_ + 0.04, length(vec2(look, e.y * 0.86)))) * step(e.y, upper);
    ink = max(ink, line(e.y - upper - 0.02, max(0.1, gPx / EYE_R)));
    mangaFloor = 1.0;
    diffuseColor.rgb = skin * step(ink, 0.5);
  } else if (vMat == 16 || bareSkin) {
    diffuseColor.rgb = skin * step(0.5, now / own);
  } else if (vMat == 8) {
    vec2 q = vec2(vB.x, vB.y - EYE.y) / HEAD;
    float lens = step(abs(q.y - 0.004) - 0.03 + 0.12 * max(0.0, abs(q.x) - 0.055), 0.0) * step(h.z, -0.045);
    float glare = step(abs(q.x + q.y * 0.7 + 0.03), 0.009) + step(abs(q.x + q.y * 0.7 + 0.008), 0.003);
    diffuseColor.rgb = PAPER * mix(1.0, min(1.0, glare), lens);
    mangaFloor = lens;
  } else if (vMat == 9) {
    diffuseColor.rgb = vec3(0.0);
    mangaFloor = 1.0;
  } else if (vMat == 5 || vMat == 10) {
    float tone = sqrt(own);
    bool brow = vMat == 5 && h.z < -0.06 && h.y < 0.161 && h.y > 0.125 && hx < 0.062;
    float tuft = vMat == 5 ? grain(vec3(vB.x * 150.0, vB.y * 16.0, vB.z * 150.0)) : grain(vB * vec3(95.0, 42.0, 95.0));
    tuft = mix(0.5, tuft, gFine);
    if (brow) { tone = 0.0; mangaFloor = 1.0; }
    else if (tone > 0.4) {
      // a fair beard is hatched, or it reads as a bare chin
      bool beard = vMat == 5 && h.z < 0.03 && h.y < 0.1;
      if (beard && h.y > 0.045 && hx < 0.03) mangaFloor = 0.85;
      tone = beard ? 0.36 : tuft > 0.7 - 0.2 * smoothstep(0.9, 0.2, key) ? 0.0 : 0.85;
    }
    else tone = vMat == 5 ? 0.0 : 0.33;
    diffuseColor.rgb = vec3(tone * tone);
  } else {
    // a jacket always keeps a lit side, so nobody dressed in black turns into a hole in the page
    bool top = vMat == 0 || vMat == 15 || vMat == 6 || vMat == 7 || vMat == 12 || (vMat == 1 && (CLOTH == 1 || CLOTH == 2));
    bool suit = CLOTH == 1 || CLOTH == 2;
    float tone = sqrt(abs(now - own) < 0.52 * own ? own : now);
    tone = tone < 0.24 ? (top ? 0.29 : 0.0) : tone < 0.42 ? 0.36 : tone < 0.66 ? 0.48 : 0.85;
    if (vMat == 2 && tone < 0.66) tone = 0.0;
    bool seam = !suit && now < own * 0.56 && gFine > 0.2;
    if (seam) tone = own < 0.12 ? 0.85 : 0.0;
    if (ao < 0.4) tone = 0.0;
    diffuseColor.rgb = vec3(tone * tone);
  }
  bool cloth = vMat != 4 && vMat != 11 && vMat != 16 && !bareSkin && vMat != 8 && vMat != 9 && vMat != 5 && vMat != 10;
  mangaPlates = cloth ? vec3(mangaWarm ? 1.0 : 0.0, 1.0, 0.0) : vMat == 4 || vMat == 16 || bareSkin ? vec3(2.0, 0.0, 1.0) : vec3(0.0);
  if (${FAR}) {
    // small on the page: flat black and paper shapes, no pen work
    bool pale = vMat == 4 || vMat == 11 || vMat == 16 || bareSkin || (vMat != 1 && vMat != 9 && sqrt(own) > 0.42);
    diffuseColor.rgb = pale ? PAPER : vec3(0.0);
    mangaFloor = 1.0;
    bool coloured = styleL.w > 1.5 && cloth && vMat != 1 && (styleL.w < 2.5 ? mangaWarm : styleL.w < 3.5);
    if (coloured && sqrt(own) > 0.2) diffuseColor.rgb = vec3(0.23);
  }
}
`;

/** Things in hands and the simple figures of a far crowd: flat tones, lit like the people who hold them. */
const CROWD_TONE = `
#define MANGA_KEY
#define MANGA_PERSON
float mangaFloor = 0.4;
${platesOf("vColor.r > 1.25 * vColor.b ? 1.0 : 0.0", 1, 0)}
if (styleL.w > 0.5) {
  float tone = sqrt(max(dot(vColor.rgb, vec3(0.3, 0.59, 0.11)), 0.0));
  bool distant = ${FAR};
  if (distant) mangaFloor = 1.0;
  tone = distant ? (tone < 0.42 ? 0.0 : 0.85) : tone < 0.24 ? 0.0 : tone < 0.42 ? 0.36 : tone < 0.72 ? 0.5 : 0.85;
  diffuseColor.rgb = vec3(tone * tone);
}
`;

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];
const BODY_LINE = "shadeCharacter(diffuseColor.rgb, bodyRoughness);";
const CROWD_LINE = "float roughnessFactor = vNpcRough;";

function insert(code: string, line: string, after: string): string {
  if (!code.includes(line)) throw new Error(`manga people: the shader has no "${line}"`);
  return code.replace(line, () => line + after);
}

export function inkBody(sh: Shader): void {
  sh.vertexShader = AWAY + insert(sh.vertexShader, "vBody = vec4(position, ao);", away("modelMatrix * boneAt(0.0) * vec4(0.0, HIP_Y, 0.0, 1.0)"));
  sh.fragmentShader = AWAY + insert(sh.fragmentShader, BODY_LINE, BODY_TONE);
}

export function inkCrowd(sh: Shader): void {
  sh.vertexShader = AWAY + insert(sh.vertexShader, "vNpcP = position;", away("modelMatrix * instanceMatrix[3]"));
  sh.fragmentShader = AWAY + insert(sh.fragmentShader, CROWD_LINE, CROWD_TONE);
}

/** Places in the peopleParts list, which is indexed by PART in npc/rig.ts; a style must not import the rig. */
export const INKED = { ski: 13, pole: 14, board: 15, farFigure: 27 } as const;
const PAINTED = 1;
const BLACK = 0;
const PAPER = 0.8;
const HAT_BRIM = 1.81;
const WAIST = 1.1;

/** Skis lie on snow and far figures stand on it, so both are inked black; a far figure keeps a paper face under a black hat. */
export function inkParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  const paint = (part: number, tone: (light: number, y: number) => number | null, own: boolean): void => {
    const [at, color, source] = ["position", "color", "npcTone"].map((name) => parts[part].getAttribute(name));
    for (let i = 0; i < at.count; i++) {
      const t = source.getX(i) === PAINTED ? null : tone(color.getX(i), at.getY(i));
      if (t === null) continue;
      color.setXYZ(i, t, t, t);
      if (own) source.setX(i, PAINTED);
    }
  };
  paint(INKED.ski, () => BLACK, false);
  paint(INKED.pole, () => BLACK, false);
  paint(INKED.board, (light) => (light > 0.5 ? BLACK : PAPER), true);
  paint(INKED.farFigure, (light, y) => (light > 0.5 ? null : y > HAT_BRIM || y < WAIST ? BLACK : PAPER), true);
  return parts;
}
