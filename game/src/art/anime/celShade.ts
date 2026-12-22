import * as THREE from "three";
import { ANIME_ROOM_GLSL } from "./room";

const C = THREE.ShaderChunk as Record<string, string>;

function swap(chunk: string, from: string, to: string): void {
  if (!C[chunk].includes(from)) throw new Error(`anime: ${chunk} changed`);
  C[chunk] = C[chunk].replace(from, to);
}

export const CEL_RAMP_GLSL = `${ANIME_ROOM_GLSL}
float styleRamp( float x ) { return smoothstep( 0.035, 0.055, x ); }
float animeCut( float s ) { return smoothstep( 0.5, 0.72, s ); }
// a lamp paints one hard-edged pool with a hotter core instead of fading out
vec3 animePool( vec3 c, float day ) {
  float q = max( c.r, max( c.g, c.b ) );
  float k = 1.5 * smoothstep( 0.5, 0.56, q ) + 1.7 * smoothstep( 2.6, 2.8, q );
  return c * ( k * ( 1.0 - 0.96 * day ) / max( q, 1e-4 ) );
}
float animeWhite( vec3 albedo ) {
  float hi = max( albedo.r, max( albedo.g, albedo.b ) ), lo = min( albedo.r, min( albedo.g, albedo.b ) );
  return smoothstep( 0.42, 0.5, lo ) * ( 1.0 - smoothstep( 0.22, 0.34, hi - lo ) );
}
// Every shadow is one of two paints: ink for things, snow shade for whatever is painted white.
// Ink would hide a dark yard or a whole room, so there it keeps some of the thing's own colour: indoors, at night close to the camera, and under a cloud lid (styleL.w), where hardly any wall is in the light.
vec3 animeShade( vec3 albedo, vec3 sky, float day, float dist ) {
  float white = animeWhite( albedo );
  vec3 ink = vec3( 0.006, 0.0095, 0.013 ) + sky * 0.045;
  vec3 dusk = ink + albedo * sky * mix( mix( 0.35, 1.0, 1.0 - smoothstep( 4.0, 18.0, dist ) ), mix( 0.06, 0.6, styleL.w ), day );
  return mix( mix( dusk, sky, white ), animeRoom( albedo, sky ), styleL.z );
}
`;

export function patchCelShading(): void {
  swap("lights_fragment_begin", "? getShadow( directionalShadowMap[ i ]", "? animeCut( getShadow( directionalShadowMap[ i ]");
  swap("lights_fragment_begin", "vDirectionalShadowCoord[ i ] ) : 1.0", "vDirectionalShadowCoord[ i ] ) ) : 1.0");
  swap(
    "lights_fragment_begin",
    "getPointLightInfo( pointLight, geometryPosition, directLight );",
    "getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\tdirectLight.color = styleL.z > 0.5 ? animeLamp( pointLight.color, pointLight.distance, pointLight.position, pointLight.position - geometryPosition ) : animePool( directLight.color, animeDay );",
  );
  C.lights_fragment_begin = C.lights_fragment_begin.replace(
    "IncidentLight directLight;",
    `IncidentLight directLight;
#if NUM_HEMI_LIGHTS > 0
  float animeDay = smoothstep( 0.1, 0.17, hemisphereLights[ 0 ].skyColor.g ) * ( 1.0 - styleL.z );
#else
  float animeDay = 0.0;
#endif`,
  );
  C.lights_fragment_end += `
#if NUM_HEMI_LIGHTS > 0
  reflectedLight.indirectDiffuse = animeShade( material.diffuseColor, hemisphereLights[ 0 ].skyColor, animeDay, length( geometryPosition ) );
  if ( styleL.z > 0.5 ) reflectedLight.directDiffuse = animeLit( reflectedLight.directDiffuse, material.diffuseColor );
  reflectedLight.indirectSpecular = vec3( 0.0 );
  reflectedLight.directSpecular = vec3( 0.0 );
#endif
`;
}
