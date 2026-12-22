import type * as THREE from "three";

const VARYINGS = `
varying vec3 vCoatFrom;
varying vec3 vCoatTo;
varying vec2 vCoatAt;`;

const FUR_GLSL = `${VARYINGS}
// 0 at the root of a tuft and 1 at its tip: a long side and a short one, so the points all lie the way the hair does
float furTooth() {
  float f = ( vFur.z + vFur.y * 0.35 ) * 6.0;
  float a = fract( f );
  float tooth = ( a < 0.72 ? a / 0.72 : ( 1.0 - a ) / 0.28 ) * ( 0.45 + 0.55 * fract( floor( f ) * 0.618 ) );
  return mix( tooth, 0.4, smoothstep( 0.25, 0.8, fwidth( f ) ) );
}
// cream, or a white animal disappears against lit snow; a higher blue counts as white in animeShade
const vec3 WINTER_WHITE = vec3( 0.62, 0.55, 0.42 );
vec3 animeCoat() {
  float at = vCoatAt.x + ( furTooth() - 0.4 ) * 0.3;
  float w = fwidth( at ) * 0.5 + 1e-4;
  vec3 coat = mix( vCoatFrom, vCoatTo, smoothstep( 0.5 - w, 0.5 + w, at ) );
  return min( coat, WINTER_WHITE ) * mix( 0.5, 1.0, step( 0.35, vCoatAt.y ) );
}
`;

const SWAPS: { vertex: [string, string][]; fragment: [string, string][] } = {
  vertex: [
    ["void main() {", `${VARYINGS}\nvoid main() {`],
    [
      "vCoat = coatColor(aPaint);",
      `vCoat = coatColor(aPaint);
vCoatFrom = coatColor(vec4(aPaint.x, aPaint.x, 0.0, 255.0));
vCoatTo = coatColor(vec4(aPaint.y, aPaint.y, 0.0, 255.0));
vCoatAt = aPaint.zw / 255.0;`,
    ],
  ],
  fragment: [
    ["void main() {", `${FUR_GLSL}\nvoid main() {`],
    ["furGrain(vCoat)", "animeCoat()"],
    [
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
#if NUM_DIR_LIGHTS > 0
  normal = normalize( normal + directionalLights[ 0 ].direction * ( furTooth() - 0.4 ) * 0.3 );
#endif`,
    ],
  ],
};

/** Coat colours meet, and light turns to shadow, along a few drawn fur points instead of a blend. */
export const animeAnimals = (m: THREE.Material): void => {
  const today = m.onBeforeCompile;
  const swap = (glsl: string, [from, to]: [string, string]) => {
    if (!glsl.includes(from)) throw new Error(`anime: the animals' shader changed near "${from}"`);
    return glsl.replace(from, () => to);
  };
  m.onBeforeCompile = (shader, renderer) => {
    today.call(m, shader, renderer);
    shader.vertexShader = SWAPS.vertex.reduce(swap, shader.vertexShader);
    shader.fragmentShader = SWAPS.fragment.reduce(swap, shader.fragmentShader);
  };
};
