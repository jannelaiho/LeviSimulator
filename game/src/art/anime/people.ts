import { ANIME_CLOTH_GLSL } from "./cloth";
import { ANIME_FACES_GLSL } from "./faces";
import { ANIME_HEADS_GLSL } from "./heads";

type Swap = readonly [from: string, to: string];

const PAINT: Swap[] = [
  ["void shadeCharacter(", `${ANIME_FACES_GLSL}${ANIME_CLOTH_GLSL}void shadeCharacter(`],
  ["if (vMat == 4) face(col, ro);", "if (vMat == 4) animeFace(col, ro);"],
  ["if (vMat == 11) eye(col, ro);", "if (vMat == 11) animeEye(col, ro);"],
  ["if (vMat == 5) {", "if (vMat == 5) animeHair(col, ro);\n  else if (vMat == -5) {"],
  ["if (vMat < 4) col = mix(", "if (vMat != 4 && vMat != 5 && vMat != 11) animeCloth(col, ro);\n  if (vMat < 4) col = mix("],
  // no weave, no soft shading: dirt, quilting and seams are laid on as flat shapes
  ["gFine = clamp(1.0 - pixel * 260.0, 0.0, 1.0);", "gFine = 0.0;"],
  ["smoothstep(0.48, 0.72, g) * 0.4", "step(0.6, g) * 0.5"],
  ["col *= 0.62 + 0.75 * grain(vB * vec3(240.0, 90.0, 240.0));", "col *= animeFur();"],
  ["col *= mix(0.42, 1.08, sqrt(clamp(1.0 - u * u, 0.0, 1.0)));", "col *= 1.0 - 0.86 * smoothstep(0.86, 0.9, u);"],
];
const SHAPE: Swap[] = [
  ["void shapeHead(", `${ANIME_HEADS_GLSL}void shapeHead(`],
  ["float side = sign(h.x), ax = abs(h.x)", "animeHead(h, m, show);\n  float side = sign(h.x), ax = abs(h.x)"],
];

function swapped(glsl: string, swaps: Swap[]): string {
  let out = glsl;
  for (const [from, to] of swaps) {
    if (!out.includes(from)) throw new Error(`anime: character shader changed near "${from}"`);
    out = out.replace(from, () => to);
  }
  return out;
}

/** Puts the anime paint into the character body's fragment code. */
export const animePeople = (glsl: string): string => swapped(glsl, PAINT);
/** Puts the anime hair shapes into the character body's vertex code. */
export const animeBodyVertex = (glsl: string): string => swapped(glsl, SHAPE);
