import type * as THREE from "three";

export const TAG_ALIVE = 0.5;
export const TAG_TREE = 0.25;

/**
 * Scene alpha tells the brush what it is looking at: what lives gets a drawn line, the rest is brushwork.
 * Only a render target gets it, told by its linear colours: on a canvas (low graphics, the profile portraits)
 * the same alpha would let the page shine through.
 */
export function tagged(fragmentShader: string, tag: number): string {
  const at = "#include <dithering_fragment>";
  if (!fragmentShader.includes(at)) throw new Error("painted: a material has no place for its tag");
  return fragmentShader.replace(at, `${at}\nif (linearToOutputTexel(vec4(0.5)).r < 0.51) gl_FragColor.a = ${tag.toFixed(2)};`);
}

export function edit(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`painted: the game's shader changed near "${from}"`);
  return text.replace(from, () => to);
}

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Runs after the game's own changes to the material. Materials that share a program key also share their paint, unless they get a `key` here. */
export function repaint(m: THREE.Material, change: (shader: Shader) => void, key = ""): void {
  if (key) {
    const base = m.customProgramCacheKey;
    m.customProgramCacheKey = () => `${base.call(m)}-painted-${key}`;
  }
  const today = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    today.call(m, shader, renderer);
    change(shader);
  };
}
