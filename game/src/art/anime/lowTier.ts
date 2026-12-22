import * as THREE from "three";

const C = THREE.ShaderChunk as Record<string, string>;

const TONE = `
#ifndef ANIME_TONE
#define ANIME_TONE
vec3 animeTone( vec3 c ) {
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = max( mix( vec3( l ), c, 1.06 ), 0.0 );
  return mix( c, 0.9 - 0.4 * exp( -( c - 0.5 ) / 0.4 ), step( 0.5, c ) );
}
#endif
`;

/** Low graphics has no final pass, so the same tone curve goes into every material there. */
export const ANIME_LOW_TONE = "gl_FragColor.rgb = gradeHi.w > 0.0 ? animeTone( gl_FragColor.rgb * toneMappingExposure ) : toneMapping( gl_FragColor.rgb );";

export function patchAnimeTone(): void {
  C.tonemapping_pars_fragment += TONE;
}

// About two pixels of pen where a rounded surface turns away. Flat walls have no bend, so they get none; things a few pixels wide would be all pen, so neither do they.
const INK = `
#if defined( TONE_MAPPING ) && ! defined( ANIME_NO_PEN )
if ( gradeHi.w > 0.0 ) {
  float facing = dot( geometryNormal, geometryViewDir );
  float bend = length( fwidth( geometryNormal ) );
  float upward = dot( geometryNormal, viewMatrix[ 1 ].xyz );
  float ink = ( 1.0 - smoothstep( 1.4, 2.2, ( facing - min( 0.12, bend * 3.0 ) ) / max( bend, 1e-4 ) ) ) * step( 0.004, bend ) * ( 1.0 - smoothstep( 0.42, 0.65, bend ) ) * ( 1.0 - smoothstep( 0.7, 0.8, upward ) );
  vec3 paint = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
  float dark = 1.0 - smoothstep( 0.012, 0.045, dot( paint, vec3( 0.2126, 0.7152, 0.0722 ) ) );
  vec3 pen = mix( vec3( 0.006, 0.009, 0.012 ), vec3( 0.04, 0.065, 0.07 ), dark );
#if defined( ANIME_SNOW_PEN ) && NUM_HEMI_LIGHTS > 0
  // snow paints score 2.05 or more, the whitest car 2.021 and its roof box 1.976, so white cars keep their ink
  float snowPaint = step( 2.03, vColor.b + vColor.b / max( vColor.r, 1e-3 ) );
  pen = mix( pen, hemisphereLights[ 0 ].skyColor * 0.55, animeWhite( material.diffuseColor ) * snowPaint );
#endif
  reflectedLight.directDiffuse *= 1.0 - ink;
  reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, pen, ink );
}
#endif
`;

/** Heaps of snow bend into the ground they stand on, where the pen would leave black splinters. */
export function noPen(m: THREE.Material): void {
  m.defines = { ...m.defines, ANIME_NO_PEN: "" };
}

/** Call after patchCelShading: the pen goes over its two tones. */
export function patchLowInk(): void {
  C.lights_fragment_end += INK;
}

function curve(v: number, luma: number, exposure: number): number {
  const c = Math.max(luma + (v - luma) * 1.06, 0) * exposure;
  return c < 0.5 ? c : 0.9 - 0.4 * Math.exp(-(c - 0.5) / 0.4);
}

/** animeTone for a colour that reaches the screen without a shader. */
export function animeTone(from: THREE.Color, exposure: number, out: THREE.Color): THREE.Color {
  const l = 0.2126 * from.r + 0.7152 * from.g + 0.0722 * from.b;
  return out.setRGB(curve(from.r, l, exposure), curve(from.g, l, exposure), curve(from.b, l, exposure), THREE.LinearSRGBColorSpace);
}
