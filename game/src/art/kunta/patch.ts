import * as THREE from "three";
import { glsl, INK_GLSL, INKS } from "./inks";

/**
 * Materials write one flat ink and no shading. Alpha says whether a lamp reaches the spot: 1 lit, 0.4 not, which only
 * matters at night. KUNTA_RAW is printed matter: it keeps its own colours, stays readable at night (0.9) and gets no pen line inside.
 * KUNTA_GROUND lies on the snow and draws its own lines: its marks are 0.96 lit and 0.34 not, and colours meeting there get no pen line.
 * KUNTA_WALL prints a lighter tint, so that people and things stand out in front of the houses. styleL.w is 1 only
 * while the strip is drawn: portraits and video keep normal shading.
 */
export function patchChunks(): void {
  const C = THREE.ShaderChunk as Record<string, string>;
  C.lights_fragment_end += `
#define KUNTA_LIT
vec3 kuntaE = reflectedLight.directDiffuse * PI / max( material.diffuseColor, vec3( 2e-3 ) );
`;
  C.lights_pars_begin += INK_GLSL;
  C.opaque_fragment += `
#ifdef KUNTA_LIT
if ( styleL.w > 0.5 ) {
  vec3 kAlb = max( diffuseColor.rgb, vec3( 2e-3 ) );
  #if NUM_DIR_LIGHTS > 0
    vec3 kDir = max( directionalLights[ 0 ].color, vec3( 1e-3 ) );
    float kLamp = max( 0.0, kuntaE.r - kuntaE.b / kDir.b * kDir.r );
  #else
    float kLamp = 9.0;
  #endif
  vec3 kEm = totalEmissiveRadiance / kAlb;
  kLamp += max( 0.0, kEm.r - kEm.b );
  float kGlow = max( totalEmissiveRadiance.r, max( totalEmissiveRadiance.g, totalEmissiveRadiance.b ) );
  bool kOn = kGlow > 0.5;
  #ifdef KUNTA_RAW
    vec3 kFlat = pow( clamp( diffuseColor.rgb, 0.0, 1.0 ), vec3( 0.4545 ) );
  #else
    #ifdef KUNTA_WALL
      diffuseColor.rgb *= max( 2.1, 0.055 / max( dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ), 0.006 ) ); // timber stain is nearly black; painted from a list it is brick or brown
    #endif
    vec3 kFlat = kuntaInk( diffuseColor.rgb );
    #ifndef KUNTA_GROUND
      if ( kOn ) kFlat = ${glsl(INKS.butter)};
    #endif
    #ifdef KUNTA_WALL
      if ( kFlat.r < 0.13 ) kFlat = ${glsl(INKS.brick)};
    #endif
  #endif
  #ifdef KUNTA_GROUND
    kFlat = mix( kuntaBase, ${glsl(INKS.line)}, kuntaDash );
  #endif
  #ifdef KUNTA_WALL
    if ( !kOn ) kFlat = mix( kFlat, ${glsl(INKS.paper)}, 0.3 );
  #endif
  gl_FragColor.rgb = kFlat;
  #ifdef KUNTA_RAW
    gl_FragColor.a = 0.9;
  #elif defined( KUNTA_GROUND )
    gl_FragColor.a = kLamp > 0.42 ? 0.96 : 0.34;
  #elif defined( OPAQUE )
    gl_FragColor.a = kOn || kLamp > 0.42 ? 1.0 : 0.4;
  #endif
}
#else
  gl_FragColor.rgb = pow( clamp( gl_FragColor.rgb, 0.0, 1.0 ), vec3( 0.4545 ) );
#endif
`;
}

/** The haze chunks are written while the game's modules load, after setup(): call this once they are in, before the first draw. */
export function clearHaze(): void {
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_fragment = C.fog_linear_fragment = "";
}
