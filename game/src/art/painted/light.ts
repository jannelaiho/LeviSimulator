import * as THREE from "three";
import { repaint, TAG_ALIVE, tagged } from "./tag";

const SHADE_LEAST = 0.28;

export const PAINTED_RAMP_GLSL = "float styleRamp( float x ) { return mix( smoothstep( 0.015, 0.2, x ), x, 0.35 ); }";

/** Fires and lamps are nothing against the sun; by day they only warm what stands right beside them. */
export function dimLampsByDay(): void {
  const C = THREE.ShaderChunk as Record<string, string>;
  const at = "getPointLightInfo( pointLight, geometryPosition, directLight );";
  if (!C.lights_fragment_begin.includes(at)) throw new Error("painted: point light chunk changed");
  C.lights_fragment_begin = C.lights_fragment_begin.replace(
    at,
    `${at}
#if NUM_DIR_LIGHTS > 0 && NUM_HEMI_LIGHTS > 0
		directLight.color *= 1.0 - 0.88 * smoothstep( 1.5, 3.5, directionalLights[ 0 ].color.r + 2.0 * hemisphereLights[ 0 ].skyColor.r );
#endif`,
  );
}

/** One flat colour in the light and one in the shade, whatever the shape does. Snow throws light back up at people and animals, so they are not lost in the dark; at night both of their sides are lifted. */
const CEL_LIGHTS = `#include <lights_fragment_end>
{
  vec3 sunC = vec3(0.0), airC = vec3(0.2);
#if NUM_DIR_LIGHTS > 0
  sunC = directionalLights[0].color * RECIPROCAL_PI;
#endif
#if NUM_HEMI_LIGHTS > 0
  airC = mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, 0.7) * RECIPROCAL_PI;
#endif
  vec3 e = reflectedLight.directDiffuse / max(diffuseColor.rgb, vec3(1e-3));
  float eM = max(e.r, max(e.g, e.b)), sM = max(sunC.r, max(sunC.g, sunC.b));
  float lamp = smoothstep(1.2, 1.5, eM / max(sM, 1e-3));
  float lit = max(smoothstep(0.30, 0.34, eM / max(sM, 0.02)), 0.0);
  vec3 key = mix(sunC * 0.86, e / max(eM, 1e-3) * clamp(eM, 0.12, 0.42), lamp);
  airC = mix(airC, vec3(dot(airC, vec3(0.3, 0.6, 0.1))), 0.5) * 1.12;
  vec3 litAir = airC;
#ifdef PAINTED_SNOWLIT
  float shadeL = dot(airC, vec3(0.2126, 0.7152, 0.0722)), sunL = dot(sunC, vec3(0.2126, 0.7152, 0.0722));
  float snowL = max(shadeL, ${SHADE_LEAST} + 0.35 * sunL);
  vec3 snowHue = mix(airC / max(shadeL, 1e-3), vec3(1.04, 1.0, 0.91), 0.5);
  litAir += snowHue * max(0.0, 1.3 * snowL - shadeL - dot(key, vec3(0.2126, 0.7152, 0.0722)));
  airC = snowHue * snowL;
#endif
  float fleshy = smoothstep(0.12, 0.3, diffuseColor.r - diffuseColor.b) * step(0.3, diffuseColor.r);
  vec3 shade = diffuseColor.rgb * mix(vec3(1.0), vec3(1.08, 0.84, 0.80), fleshy) * mix(vec3(1.0), diffuseColor.rgb / max(max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), 1e-3), 0.25);
  reflectedLight.directDiffuse = diffuseColor.rgb * key * lit;
  reflectedLight.indirectDiffuse = mix(shade * airC, diffuseColor.rgb * litAir, lit);
  reflectedLight.directSpecular = vec3(0.0);
  reflectedLight.indirectSpecular = vec3(0.0);
}`;

/** Asks the shadow map a metre nearer the sun, so a figure takes the shade of a house but never speckles itself. */
const celVertex = (vertexShader: string): string =>
  vertexShader.replace(
    "#include <shadowmap_vertex>",
    "#include <shadowmap_vertex>\n#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\nvDirectionalShadowCoord[0].z -= 0.0012;\n#endif",
  );

/** For everything alive, which also gets the snow's light (`snowlit`), and for what people hold or ride. */
export function drawn(m: THREE.Material, snowlit = false): void {
  m.defines = { ...m.defines, PAINTED_ALIVE: "", ...(snowlit && { PAINTED_SNOWLIT: "" }) };
  repaint(m, (sh) => {
    sh.vertexShader = celVertex(sh.vertexShader);
    sh.fragmentShader = tagged(sh.fragmentShader.replace("#include <lights_fragment_end>", CEL_LIGHTS), TAG_ALIVE);
  });
}
