import { ANIME_CLOTH_GLSL } from "./cloth";
import { ANIME_FACES_GLSL } from "./faces";

const SWAPS: [string, string][] = [
  ["void shadeCharacter(", `${ANIME_FACES_GLSL}${ANIME_CLOTH_GLSL}void shadeCharacter(`],
  ["if (vMat == 4) face(col, ro);", "if (vMat == 4) animeFace(col, ro);"],
  ["if (vMat == 11) eye(col, ro);", "if (vMat == 11) animeEye(col, ro);"],
  ["if (vMat == 5) {", "if (vMat == 5) animeHair(col, ro);\n  else if (vMat == -5) {"],
  ["if (vMat < 4) col = mix(", "if (vMat < 4) animeCloth(col, ro);\n  if (vMat < 4) col = mix("],
];

/** Puts the anime paint into the character body's fragment code. */
export function animePeople(glsl: string): string {
  let out = glsl;
  for (const [from, to] of SWAPS) {
    if (!out.includes(from)) throw new Error(`anime: character shader changed near "${from}"`);
    out = out.replace(from, () => to);
  }
  return out;
}
