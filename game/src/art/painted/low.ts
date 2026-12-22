import * as THREE from "three";

const C = THREE.ShaderChunk as Record<string, string>;

/** Low graphics has no last pass, so every material finishes its own colour with the brush's tone curve. */
export const PAINTED_LOW_TONE = "gl_FragColor.rgb = gradeHi.w > 0.0 ? paintedTone( gl_FragColor.rgb * toneMappingExposure ) : toneMapping( gl_FragColor.rgb );";

export function patchPaintedTone(): void {
  C.tonemapping_pars_fragment += `
#ifndef PAINTED_TONE
#define PAINTED_TONE
vec3 paintedTone( vec3 c ) { return mix( c, 1.0 - 0.3 * exp( -( c - 0.7 ) / 0.3 ), step( 0.7, c ) ); }
#endif
`;
}

const curve = (v: number): number => (v < 0.7 ? v : 1 - 0.3 * Math.exp(-(v - 0.7) / 0.3));

/** The same curve for a colour that reaches the screen without a shader. */
export function paintedTone(from: THREE.Color, exposure: number, out: THREE.Color): THREE.Color {
  return out.setRGB(curve(from.r * exposure), curve(from.g * exposure), curve(from.b * exposure), THREE.LinearSRGBColorSpace);
}
