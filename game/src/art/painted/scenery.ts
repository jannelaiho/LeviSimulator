import type * as THREE from "three";
import { FLOOD_TINT_GLSL } from "../../world/floodTint";
import { lampShoulder } from "./snow";
import { repaint } from "./tag";
import { flood } from "./weather";

/** 0 at night, 1 from dawn to dusk, as `uSnowDay` is for the ground. */
export const sceneryDay = { value: 0 };

const swap = (glsl: string, from: string, to: string): string => {
  if (!glsl.includes(from)) throw new Error(`painted: scenery has no "${from}"`);
  return glsl.replace(from, () => to);
};

/** Heaps are part of the ground and mixed from its own tones: cream on top, cool on the sides. */
const HEAPED = `
  vec3 lay = mix( vec3( 0.60, 0.67, 0.73 ), vec3( 0.76, 0.795, 0.81 ), smoothstep( -0.25, 0.0, upright.y ) );
  lay = mix( lay, vec3( 0.83, 0.85, 0.85 ), smoothstep( 0.15, 0.3, upright.y ) );
  lay = mix( lay, vec3( 0.95, 0.92, 0.85 ), smoothstep( 0.45, 0.65, upright.y ) );`;

/**
 * Under a grey sky all sides get the same light, so a solid thing must show its shape by its paint alone: sides darker than
 * the level snow around it, and darker still turned from the south. White and silver car paint, less blue or less bright than snow, stays as it was.
 */
const ON_THINGS = `${HEAPED}
  // at night the game brightens things through the material's colour
  float snowWhite = smoothstep( 0.62, 0.7, lo / max( diffuse.r, 0.01 ) ) * smoothstep( 1.06, 1.09, diffuseColor.b / max( diffuseColor.r, 0.01 ) );
  vec3 solid = mix( vec3( 0.36, 0.45, 0.55 ), vec3( 0.50, 0.585, 0.665 ), smoothstep( -0.25, 0.1, upright.y ) );
  solid *= 1.0 + 0.14 * dot( upright.xz, vec2( -0.33, 0.94 ) );
  solid = mix( solid, vec3( 0.98, 0.945, 0.873 ), smoothstep( 0.52, 0.66, upright.y ) );
  lay = mix( lay, solid, snowWhite );`;

/** White is snow and takes the tones; everything else keeps its colour. */
const snowPaint = (tones: string): string => `#include <color_fragment>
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
  snowy = max( snowy, rime * 0.7 );${tones}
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

/**
 * The slope lamps light the ground through a map, not as lights: a heap that did not read it would lie dark as asphalt on a lit piste.
 * It fills up what the other lights leave, to the light of the pressed snow around it and no further, or the heap would turn white.
 */
const FLOODLIT = `${BOUNCE}
{
  vec2 lampAt = cameraPosition.xz - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xz;
  float lamp = texture2D( uFloodMap, ( lampAt + uFlood.x ) / ( 2.0 * uFlood.x ) ).g;
  vec3 pool = ${FLOOD_TINT_GLSL} * lamp * lamp * uFlood.y;
  pool *= min( 1.0, 0.5 / max( pool.r, 0.01 ) );
  reflectedLight.indirectDiffuse += diffuseColor.rgb * max( vec3( 0.0 ), pool - ( reflectedLight.directDiffuse + totalEmissiveRadiance ) / max( diffuseColor.rgb, vec3( 0.02 ) ) ) * snowy;
}`;

const snowy =
  (tones: string, key: string, floodlit = false) =>
  (m: THREE.Material): void =>
    repaint(
      m,
      (sh) => {
        sh.uniforms.uSceneryDay = sceneryDay;
        let f = swap(sh.fragmentShader, "void main() {", "uniform float uSceneryDay;\nvoid main() {");
        f = swap(f, "#include <color_fragment>", snowPaint(tones));
        f = swap(f, "#include <normal_fragment_maps>", LEAN);
        f = swap(f, "#include <lights_fragment_end>", floodlit ? FLOODLIT : BOUNCE);
        if (floodlit) {
          Object.assign(sh.uniforms, flood);
          f = swap(f, "void main() {", "uniform sampler2D uFloodMap;\nuniform vec2 uFlood;\nvoid main() {");
        }
        sh.fragmentShader = swap(f, "#include <opaque_fragment>", lampShoulder("reflectedLight.directDiffuse", "snowy"));
      },
      key,
    );

export const paintedScenery = snowy(ON_THINGS, "scenery");
export const paintedHeaps = snowy(HEAPED, "heaps", true);
