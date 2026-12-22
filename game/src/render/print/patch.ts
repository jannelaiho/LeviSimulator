import * as THREE from "three";
import { PRINT } from "./mode";

// Materials write flat albedo plus a light level instead of shaded colour; the print pass turns both into ink.
// Alpha: 0.4..1 is shade..sunlit, 0.3..0 is lamplight. Normal blending pulls alpha towards 1, which stays "sunlit".
if (PRINT) {
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_fragment = "";
  C.lights_fragment_end += `
#define PRINT_LIT
vec3 printE = reflectedLight.directDiffuse * PI / max( material.diffuseColor, vec3( 2e-3 ) );
`;
  C.opaque_fragment += `
#ifdef PRINT_LIT
{
  vec3 pAlb = max( diffuseColor.rgb, vec3( 2e-3 ) );
  #if NUM_DIR_LIGHTS > 0
    vec3 pDir = max( directionalLights[ 0 ].color, vec3( 1e-3 ) );
    float pSun = printE.b / pDir.b;
    float pLamp = max( 0.0, printE.r - pSun * pDir.r );
    float pMin = pDir.r > pDir.b ? 3.9 : 0.5; // a warm key light is the sun: lamps only count under the moon
  #else
    float pSun = dot( printE, vec3( 0.333 ) );
    float pLamp = 0.0;
    float pMin = 3.9;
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
