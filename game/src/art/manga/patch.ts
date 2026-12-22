import * as THREE from "three";
import { PACK } from "./plates";

// Materials write flat albedo plus a light level instead of shaded colour; the ink pass turns both into ink.
// styleL.w is 1 only while the ink pass draws: portraits and video pictures keep normal shading.
// Alpha: 0.4..1 is shade..sunlit, 0.3..0 is lamplight. See-through materials leave it alone (seeThrough.ts).
export function patchChunks(): void {
  const C = THREE.ShaderChunk as Record<string, string>;
  C.lights_fragment_end += `
#define MANGA_LIT
vec3 mangaE = reflectedLight.directDiffuse * PI / max( material.diffuseColor, vec3( 2e-3 ) );
`;
  C.opaque_fragment += `
#ifdef MANGA_LIT
if ( styleL.w > 0.5 ) {
  vec3 pAlb = max( diffuseColor.rgb, vec3( 2e-3 ) );
  #if NUM_DIR_LIGHTS > 0
    vec3 pDir = max( directionalLights[ 0 ].color, vec3( 1e-3 ) );
    float pSun = mangaE.b / pDir.b;
    float pLamp = max( 0.0, mangaE.r - pSun * pDir.r );
    float pMin = mix( 0.5, 3.9, smoothstep( -0.25, 0.1, ( pDir.r - pDir.b ) / max( pDir.r, pDir.b ) ) ); // a warm key light is the sun: lamps only count under the moon
  #else
    float pSun = dot( mangaE, vec3( 0.333 ) );
    float pLamp = 0.0;
    float pMin = 3.9;
  #endif
  #ifdef MANGA_KEY
    // people are lit by the artist, not by the sun: a key from the reader's upper left keeps faces readable from every side
    pSun = max( mangaFloor, 0.16 + dot( normalize( normal ), vec3( -0.58, 0.5, 0.64 ) ) );
    pLamp = 0.0;
  #endif
  vec3 pEm = totalEmissiveRadiance / pAlb;
  pLamp += max( 0.0, pEm.r - pEm.b );
  float pGlow = max( totalEmissiveRadiance.r, max( totalEmissiveRadiance.g, totalEmissiveRadiance.b ) );
  if ( pGlow > 0.55 ) pLamp = max( pLamp, 4.0 );
  // full red is kept for the ground, which inks itself, also from unlit lamps below: under a lamp the ink pass tells the two apart by it
  gl_FragColor.rgb = clamp( pGlow > 0.55 ? totalEmissiveRadiance / pGlow : diffuseColor.rgb, vec3( 0.0 ), vec3( 0.98, 1.0, 1.0 ) );
${PACK}  #ifdef OPAQUE
    gl_FragColor.a = pLamp > pMin ? 0.3 * ( 1.0 - clamp( pLamp * 0.25, 0.0, 1.0 ) ) : 0.4 + 0.6 * clamp( pSun, 0.0, 1.0 );
  #endif
}
#else
gl_FragColor.r = min( gl_FragColor.r, 0.98 );
#endif
`;
}

/** The haze chunks are written while the game's modules load, after setup(): call this once they are in, before the first draw. */
export function clearHaze(): void {
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_fragment = C.fog_linear_fragment = "";
}
