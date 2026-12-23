import * as THREE from "three";
import { FLOOD_TINT_GLSL } from "../../world/floodTint";
import { repaint, TAG_ALIVE, tagged } from "./tag";
import { flood } from "./weather";

const SHADE_LEAST = 0.28;
const SHADE_LEAST_NIGHT = 0.38;
const LAMPLIT_MOST = 0.75;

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
		directLight.color *= 1.0 - 0.88 * smoothstep( 1.5, 3.5, directionalLights[ 0 ].color.r + 3.0 * hemisphereLights[ 0 ].skyColor.r );
#endif`,
  );
}

/** 0 by day and in every room. */
export const uLampNight = { value: 0 };

/** The profile portrait has no lamps: left out there, or its own WebGL context would get a copy of the whole lamp map. */
const LAMP_PARS = `#if NUM_POINT_LIGHTS > 0
uniform sampler2D uFloodMap;
uniform vec2 uFlood;
uniform float uLampNight;
#endif`;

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
  vec3 snowHue = mix(airC / max(shadeL, 1e-3), vec3(1.04, 1.0, 0.91), 0.5);
#if NUM_POINT_LIGHTS > 0
  float snowL = max(shadeL, ${SHADE_LEAST} + ${(SHADE_LEAST_NIGHT - SHADE_LEAST).toFixed(2)} * uLampNight + 0.35 * sunL);
  vec2 lampAt = cameraPosition.xz - (vec4(vViewPosition, 0.0) * viewMatrix).xz;
  vec2 lamps = textureLod(uFloodMap, (lampAt + uFlood.x) / (2.0 * uFlood.x), log2(float(textureSize(uFloodMap, 0).x)) - 10.0).rg;
  vec3 pool = (vec3(1.0, 0.74, 0.46) * lamps.r * lamps.r + ${FLOOD_TINT_GLSL} * lamps.g * lamps.g) * uFlood.y;
  for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
    float off = length(pointLights[i].position + vViewPosition);
    pool += pointLights[i].color * getDistanceAttenuation(off, pointLights[i].distance, pointLights[i].decay) * RECIPROCAL_PI;
  }
  float poolL = dot(pool, vec3(0.2126, 0.7152, 0.0722));
  float fromLamps = min(0.5 * poolL, max(0.0, ${LAMPLIT_MOST} - snowL)) * uLampNight;
  snowHue = mix(snowHue, pool / max(poolL, 1e-3), 0.6 * fromLamps / (snowL + fromLamps));
  snowL += fromLamps;
#else
  float snowL = max(shadeL, ${SHADE_LEAST} + 0.35 * sunL);
#endif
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
    if (!snowlit) return;
    Object.assign(sh.uniforms, flood, { uLampNight });
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${LAMP_PARS}`);
  });
}
