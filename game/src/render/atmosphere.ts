// Atmosphere: replaces three's linear fog chunks (globally, before anything compiles) with
// write per frame reaches all materials (UniformsUtils.clone keeps typed arrays by reference).
import * as THREE from "three";
import { RENDER_NEXT_ENABLED } from "../flags";
import { patchSunHaze } from "./next/sunHaze";
import { patchTerrainShade } from "./next/terrainShade";

export const FOG_A = new Float32Array(4);
export const FOG_B = new Float32Array([0, 1, 200, 60]);

const C = THREE.ShaderChunk as Record<string, string>;

C.fog_pars_vertex = `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif
`;
C.fog_vertex = `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz);
#endif
`;
C.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform vec4 fogA;
  uniform vec4 fogB;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif
`;
C.fog_fragment = `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  vec3 fogRay = vFogWorld - cameraPosition;
  vec3 fogCol = fogColor;
  if ( fogA.w > 0.0 ) {
    // valley haze: density falls off with height, integrated along the ray (analytic for an exp profile)
    float hc = cameraPosition.y - fogB.z, hp = vFogWorld.y - fogB.z;
    float dh = hp - hc;
    float k = 1.0 / fogB.w;
    float dens0 = exp( - max( hc, -50.0 ) * k );
    float integ = abs( dh ) > 0.5 ? dens0 * ( 1.0 - exp( - dh * k ) ) / ( dh * k ) : dens0;
    float haze = 1.0 - exp( - fogA.w * vFogDepth * min( integ, 3.0 ) );
    fogFactor = 1.0 - ( 1.0 - fogFactor ) * ( 1.0 - haze * 0.85 );
    // the horizon glow seen through the fog, like the sky dome
    vec2 fd = normalize( fogRay.xz + vec2( 1e-4 ) );
    float toward = max( dot( fd, fogB.xy ), 0.0 );
    fogCol += fogA.rgb * ( 0.35 + 0.65 * toward * toward * toward );
  }
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
#endif
`;

/** How much of the directional light is the sun's disc (0 in twilight, by night and under cloud), set by the sky. */
export const SUN_DISC = { amount: 0 };

const extra = { fogA: { value: FOG_A }, fogB: { value: FOG_B } };
Object.assign(THREE.UniformsLib.fog, extra);
for (const lib of Object.values(THREE.ShaderLib)) {
  if (lib.uniforms && "fogColor" in lib.uniforms) Object.assign(lib.uniforms, { fogA: { value: FOG_A }, fogB: { value: FOG_B } });
}

if (RENDER_NEXT_ENABLED) {
  patchSunHaze();
  patchTerrainShade();
}

let saved: Float32Array | null = null;
export function setAtmosphereEnabled(on: boolean): void {
  if (!on && !saved) {
    saved = FOG_A.slice();
    FOG_A.fill(0);
  } else if (on && saved) {
    FOG_A.set(saved);
    saved = null;
  }
}
