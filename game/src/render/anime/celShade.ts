import * as THREE from "three";

const C = THREE.ShaderChunk as Record<string, string>;

function swap(chunk: string, from: string, to: string): void {
  if (!C[chunk].includes(from)) throw new Error(`anime: ${chunk} changed`);
  C[chunk] = C[chunk].replace(from, to);
}

export const CEL_RAMP_GLSL = `
float styleRamp( float x ) {
  return 0.74 * smoothstep( 0.05, 0.085, x ) + 0.26 * smoothstep( 0.47, 0.51, x );
}
float animeCut( float s ) { return smoothstep( 0.42, 0.78, s ); }
`;

export function patchCelShading(): void {
  swap("lights_pars_begin", "float hemiDiffuseWeight = 0.5 * dotNL + 0.5;", "float hemiDiffuseWeight = 0.35 + 0.5 * smoothstep( -0.35, -0.25, dotNL );");
  swap("lights_fragment_begin", "? getShadow( directionalShadowMap[ i ]", "? animeCut( getShadow( directionalShadowMap[ i ]");
  swap("lights_fragment_begin", "vDirectionalShadowCoord[ i ] ) : 1.0", "vDirectionalShadowCoord[ i ] ) ) : 1.0");
}
