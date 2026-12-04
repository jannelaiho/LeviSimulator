// Atmosphere: replaces three's linear fog chunks (globally, before anything compiles) with
//  - distance fog whose colour follows the sky: the horizon colour plus the warm twilight glow towards
//    the south, so far fells melt into the same gradient the sky dome draws;
//  - low-lying valley haze (exponential height fog) that thins out towards the fell top.
// Extra parameters live in shared Float32Arrays that every material's uniform references, so one
// write per frame reaches all materials (UniformsUtils.clone keeps typed arrays by reference).
// All-zero extras = plain linear fog (interiors, custom shaders without the uniforms).
import * as THREE from "three";

/** xyz: glow colour (linear), w: haze density */
export const FOG_A = new Float32Array(4);
/** xy: glow direction (xz, unit), z: haze base height (m), w: haze scale height (m) */
export const FOG_B = new Float32Array([0, 1, 200, 60]);

const C = THREE.ShaderChunk as unknown as Record<string, string>;

C.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif
`;
C.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz);
#endif
`;
C.fog_pars_fragment = /* glsl */ `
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
C.fog_fragment = /* glsl */ `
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

// every built-in material with fog gets the shared extras
const extra = { fogA: { value: FOG_A }, fogB: { value: FOG_B } };
Object.assign(THREE.UniformsLib.fog, extra);
for (const lib of Object.values(THREE.ShaderLib)) {
  if (lib.uniforms && "fogColor" in lib.uniforms) Object.assign(lib.uniforms, { fogA: { value: FOG_A }, fogB: { value: FOG_B } });
}

/** Turn the extras off (interiors) or back on. */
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
