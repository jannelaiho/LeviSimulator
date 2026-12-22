import type * as THREE from "three";

export const TAG_ALIVE = 0.5;
export const TAG_TREE = 0.25;

/**
 * Scene alpha tells the brush what it is looking at: what lives gets a drawn line, the rest is brushwork.
 * Low graphics draws straight to the screen, where the same alpha would let the page shine through.
 */
export function tagged(fragmentShader: string, tag: number): string {
  const at = "#include <dithering_fragment>";
  if (!fragmentShader.includes(at)) throw new Error("painted: a material has no place for its tag");
  return fragmentShader.replace(at, `${at}\n#ifndef TONE_MAPPING\ngl_FragColor.a = ${tag.toFixed(2)};\n#endif`);
}

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Runs after the game's own changes to the material. */
export function repaint(m: THREE.Material, change: (shader: Shader) => void): void {
  const today = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    today.call(m, shader, renderer);
    change(shader);
  };
}
