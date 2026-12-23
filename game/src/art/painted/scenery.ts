import type * as THREE from "three";
import { lampShoulder } from "./snow";
import { repaint } from "./tag";

/** 0 at night, 1 from dawn to dusk, as `uSnowDay` is for the ground. */
export const sceneryDay = { value: 0 };

const swap = (glsl: string, from: string, to: string): string => {
  if (!glsl.includes(from)) throw new Error(`painted: scenery has no "${from}"`);
  return glsl.replace(from, () => to);
};

/** Snow lying on stones, bushes, benches and banks is mixed from the ground's own tones: cream on top, cool on the sides. Everything else keeps its colour. */
const SNOW_ON_THINGS = `#include <color_fragment>
#ifdef FLAT_SHADED
vec3 facing = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
#else
vec3 facing = normalize( vNormal );
#endif
vec3 upright = normalize( ( vec4( facing, 0.0 ) * viewMatrix ).xyz );
float snowy;
{
  float hi = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ), lo = min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) );
  snowy = smoothstep( 0.42, 0.6, lo ) * ( 1.0 - smoothstep( 0.12, 0.24, hi - lo ) );
  float rime = smoothstep( 0.26, 0.36, lo ) * smoothstep( 1.04, 1.1, diffuseColor.b / max( diffuseColor.r, 0.01 ) ) * ( 1.0 - smoothstep( 0.12, 0.24, hi - lo ) );
  snowy = max( snowy, rime * 0.7 );
  vec3 lay = mix( vec3( 0.60, 0.67, 0.73 ), vec3( 0.76, 0.795, 0.81 ), smoothstep( -0.25, 0.0, upright.y ) );
  lay = mix( lay, vec3( 0.83, 0.85, 0.85 ), smoothstep( 0.15, 0.3, upright.y ) );
  lay = mix( lay, vec3( 0.95, 0.92, 0.85 ), smoothstep( 0.45, 0.65, upright.y ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, lay, snowy );
}`;

/** The same lean towards a low sun as the ground has, or a white top would lie in shade on lit snow. */
const LEAN = `#include <normal_fragment_maps>
#if NUM_DIR_LIGHTS > 0
{
  vec3 zenith = normalize( mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 ) );
  vec3 soft = mix( normal, zenith, mix( 0.35, 0.85, smoothstep( 0.0, 0.5, upright.y ) ) ) + directionalLights[ 0 ].direction * 0.42 * uSceneryDay;
  normal = normalize( mix( normal, soft, snowy ) );
}
#endif`;

/** Small things stand in the light that the snow around them throws back, so their shade never gets as deep as a house's. */
const BOUNCE = `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
reflectedLight.directDiffuse = max( reflectedLight.directDiffuse, diffuseColor.rgb * directionalLights[ 0 ].color * RECIPROCAL_PI * 0.42 * snowy * smoothstep( -0.4, 0.4, upright.y ) );
#endif`;

export function paintedScenery(m: THREE.Material): void {
  repaint(
    m,
    (sh) => {
      sh.uniforms.uSceneryDay = sceneryDay;
      let f = swap(sh.fragmentShader, "void main() {", "uniform float uSceneryDay;\nvoid main() {");
      f = swap(f, "#include <color_fragment>", SNOW_ON_THINGS);
      f = swap(f, "#include <normal_fragment_maps>", LEAN);
      f = swap(f, "#include <lights_fragment_end>", BOUNCE);
      sh.fragmentShader = swap(f, "#include <opaque_fragment>", lampShoulder("reflectedLight.directDiffuse", "snowy"));
    },
    "scenery",
  );
}
