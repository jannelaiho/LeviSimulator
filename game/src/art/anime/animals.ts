import type * as THREE from "three";
import { BONES } from "../../npc/beast/data";

const VARYINGS = `
varying vec4 vSlotsA;
varying vec4 vSlotsB;
varying float vCoatShade;
varying float vCoatRow;
varying float vCoatSnow;`;

const FUR_GLSL = `uniform highp sampler2D uBones;
${VARYINGS}
// 0 at the root of a tuft and 1 at its tip: a long side and a short one, so the points all lie the way the hair does
float furTooth() {
  float f = ( vFur.z + vFur.y * 0.35 ) * 6.0;
  float a = fract( f );
  float tooth = ( a < 0.72 ? a / 0.72 : ( 1.0 - a ) / 0.28 ) * ( 0.45 + 0.55 * fract( floor( f ) * 0.618 ) );
  return mix( tooth, 0.4, smoothstep( 0.25, 0.8, fwidth( f ) ) );
}
// cream, or a white animal disappears against lit snow; animeShade counts paint with blue near 0.5 as snow
const vec3 WINTER_WHITE = vec3( 0.68, 0.62, 0.455 );
vec3 coatSlot( int slot ) {
  vec3 c = texelFetch( uBones, ivec2( ${BONES * 3} + slot, int( vCoatRow + 0.5 ) ), 0 ).rgb;
  return vCoatSnow > 0.5 ? c : min( c, WINTER_WHITE );
}
vec3 animeCoat() {
  float share[ 8 ] = float[ 8 ]( vSlotsA.x, vSlotsA.y, vSlotsA.z, vSlotsA.w, vSlotsB.x, vSlotsB.y, vSlotsB.z, vSlotsB.w );
  int top = 0, next = 1;
  if ( share[ 1 ] > share[ 0 ] ) { top = 1; next = 0; }
  for ( int i = 2; i < 8; i ++ ) {
    if ( share[ i ] > share[ top ] ) { next = top; top = i; }
    else if ( share[ i ] > share[ next ] ) next = i;
  }
  float tooth = furTooth() - 0.4;
  int low = min( top, next ), high = max( top, next );
  float lead = share[ high ] - share[ low ] + ( share[ next ] > 0.0 ? tooth * 0.6 : 0.0 );
  float w = clamp( fwidth( lead ) * 0.5, 1e-4, 0.15 );
  return mix( coatSlot( low ), coatSlot( high ), smoothstep( - w, w, lead ) ) * mix( 0.5, 1.0, step( 0.35, vCoatShade ) );
}
`;

const SWAPS: { vertex: [string, string][]; fragment: [string, string][] } = {
  vertex: [
    ["void main() {", `${VARYINGS}\nvoid main() {`],
    [
      "vCoat = coatColor(aPaint);",
      `vCoat = coatColor(aPaint);
vec4 slotMix = vec4(aPaint.x, aPaint.y, 1.0 - aPaint.z / 255.0, aPaint.z / 255.0);
vSlotsA = vec4(equal(ivec4(0, 1, 2, 3), ivec4(slotMix.x + 0.5))) * slotMix.z + vec4(equal(ivec4(0, 1, 2, 3), ivec4(slotMix.y + 0.5))) * slotMix.w;
vSlotsB = vec4(equal(ivec4(4, 5, 6, 7), ivec4(slotMix.x + 0.5))) * slotMix.z + vec4(equal(ivec4(4, 5, 6, 7), ivec4(slotMix.y + 0.5))) * slotMix.w;
vCoatShade = aPaint.w / 255.0;
vCoatRow = aRow;
// a bright back with more blue than red is lying snow, not fur (the Yeti passes for a snowy spruce)
vec3 back = coatColor(vec4(0.0, 0.0, 0.0, 255.0));
vCoatSnow = back.b > 0.7 && back.b > back.r ? 1.0 : 0.0;`,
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
