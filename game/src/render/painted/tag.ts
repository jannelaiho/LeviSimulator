import { PAINTED } from "./on";

export const TAG_ALIVE = 0.5;
export const TAG_TREE = 0.25;

/** Scene alpha tells the paint pass what it is looking at: what lives gets a drawn line, the rest is brushwork. */
export function paintTag(fragmentShader: string, tag: number): string {
  if (!PAINTED) return fragmentShader;
  return fragmentShader.replace("#include <dithering_fragment>", `#include <dithering_fragment>\ngl_FragColor.a = ${tag.toFixed(2)};`);
}
