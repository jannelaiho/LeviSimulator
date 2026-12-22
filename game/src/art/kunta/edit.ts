import type * as THREE from "three";

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Adds to what the game already does to a material's fragment shader, and fails loudly when the place has gone. */
export function repaint(m: THREE.Material, name: string, place: string, change: (found: string) => string): void {
  const today = m.onBeforeCompile;
  const key = `kunta-${name} ${m.customProgramCacheKey()}`;
  m.onBeforeCompile = (sh: Shader, renderer) => {
    today.call(m, sh, renderer);
    sh.fragmentShader = replaced(sh.fragmentShader, name, place, change);
  };
  m.customProgramCacheKey = () => key;
}

export function replaced(source: string, name: string, place: string, change: (found: string) => string): string {
  if (!source.includes(place)) throw new Error(`kunta: the ${name} shader has changed`);
  return source.replace(place, change);
}
