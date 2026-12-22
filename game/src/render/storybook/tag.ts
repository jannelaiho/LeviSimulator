import { STORYBOOK } from "./on";

export const TAG_PERSON = 0.5;
export const TAG_TREE = 0.25;
export const TAG_TREE_OR_BARK = "vColor.r > vColor.g * 1.12 ? 1.0 : 0.25";

/** Scene alpha carries a material tag that the paint pass reads (1 = everything else). */
export function paintTag(fragmentShader: string, tag: number | string): string {
  if (!STORYBOOK) return fragmentShader;
  return fragmentShader.replace(
    "#include <dithering_fragment>",
    `#include <dithering_fragment>\ngl_FragColor.a = ${typeof tag === "number" ? tag.toFixed(2) : tag};`,
  );
}
