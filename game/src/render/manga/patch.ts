import * as THREE from "three";
import { MANGA } from "./mode";

// Materials write flat albedo plus a light level instead of shaded colour; the ink pass turns both into ink.
// Alpha: 0.4..1 is shade..sunlit, 0.3..0 is lamplight. Normal blending pulls alpha towards 1, which stays "sunlit".
if (MANGA) {
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_fragment = "";
  C.lights_fragment_end += `
#define MANGA_LIT
vec3 mangaE = reflectedLight.directDiffuse * PI / max( material.diffuseColor, vec3( 2e-3 ) );
`;
  C.opaque_fragment += `
#ifdef MANGA_LIT
{
  vec3 pAlb = max( diffuseColor.rgb, vec3( 2e-3 ) );
  #if NUM_DIR_LIGHTS > 0
    vec3 pDir = max( directionalLights[ 0 ].color, vec3( 1e-3 ) );
    float pSun = mangaE.b / pDir.b;
    float pLamp = max( 0.0, mangaE.r - pSun * pDir.r );
    float pMin = pDir.r > pDir.b ? 3.9 : 0.5; // a warm key light is the sun: lamps only count under the moon
  #else
    float pSun = dot( mangaE, vec3( 0.333 ) );
    float pLamp = 0.0;
    float pMin = 3.9;
  #endif
  #ifdef MANGA_KEY
    // people are lit by the artist, not by the sun: a key from the reader's upper left keeps faces readable from every side
    pSun = 0.16 + dot( normalize( normal ), vec3( -0.58, 0.5, 0.64 ) );
    pLamp = 0.0;
  #endif
  vec3 pEm = totalEmissiveRadiance / pAlb;
  pLamp += max( 0.0, pEm.r - pEm.b );
  float pGlow = max( totalEmissiveRadiance.r, max( totalEmissiveRadiance.g, totalEmissiveRadiance.b ) );
  if ( pGlow > 0.55 ) pLamp = max( pLamp, 4.0 );
  gl_FragColor.rgb = clamp( pGlow > 0.55 ? totalEmissiveRadiance / pGlow : diffuseColor.rgb, 0.0, 1.0 );
  #ifdef OPAQUE
    gl_FragColor.a = pLamp > pMin ? 0.3 * ( 1.0 - clamp( pLamp * 0.25, 0.0, 1.0 ) ) : 0.4 + 0.6 * clamp( pSun, 0.0, 1.0 );
  #endif
}
#endif
`;
}

/** People: skin and eyes stay on the paper with their drawn features in ink; cloth keeps its tone but loses weave and dirt. */
export const BODY_TONE = `
#define MANGA_KEY
{
  const vec3 W = vec3(0.3, 0.59, 0.11);
  float own = max(dot(vC1, W), 1e-3), now = dot(diffuseColor.rgb, W);
  if (vMat == 4 || vMat == 16) diffuseColor.rgb = vec3(now < own * 0.5 ? 0.0 : 0.82);
  else if (vMat == 11) diffuseColor.rgb = vec3(now < 0.2 ? 0.0 : 0.95);
  else if (vMat != 8 && vMat != 9 && abs(now - own) < 0.45 * own) diffuseColor.rgb = vC1;
}
`;
