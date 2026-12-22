import * as THREE from "three";
import { CAST_GLSL, castFrame, castUniforms } from "../castMap";
import type { ArtFrame } from "../hooks";

const PARS = `
#if defined( TONE_MAPPING ) && defined( USE_FOG )
#define ANIME_LOW_SHADE
${CAST_GLSL}
#endif
`;

export function patchLowShade(): void {
  const C = THREE.ShaderChunk as Record<string, string>;
  const at = "getDirectionalLightInfo( directionalLight, directLight );";
  if (!C.lights_fragment_begin.includes(at)) throw new Error("anime: the sun's light chunk changed");
  C.lights_pars_begin += PARS;
  C.lights_fragment_begin = C.lights_fragment_begin.replace(
    at,
    `${at}
		#ifdef ANIME_LOW_SHADE
		if ( UNROLLED_LOOP_INDEX == 0 && uTerrShadeP.z > 0.0 ) directLight.color *= 1.0 - castShade( vFogWorld, vFogDepth );
		#endif`,
  );
  Object.assign(THREE.UniformsLib.fog, castUniforms);
  for (const lib of Object.values(THREE.ShaderLib)) if (lib.uniforms && "fogColor" in lib.uniforms) Object.assign(lib.uniforms, castUniforms);
}

export function lowShadeFrame(f: ArtFrame): void {
  castFrame(f.focus, f.outdoor && !f.picture);
}
