import type * as THREE from "three";

export const LAMP_ID = { steady: 0, tail: 1, left: 2, right: 3 } as const;

/** Lamps drawn as instances whose colour says what is lit: red the brake lamps, green the left blinker, blue the right one. */
export function lampStateMaterial(of: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
  const m = of.clone();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float dirt;").replace(
      "#include <color_vertex>",
      `vColor = vec4( color, 1.0 );
#ifdef USE_INSTANCING_COLOR
	vColor.rgb *= dirt < 0.5 ? 1.0 : dirt < 1.5 ? instanceColor.r : dirt < 2.5 ? instanceColor.g : instanceColor.b;
#endif`,
    );
  };
  m.customProgramCacheKey = () => "lampState";
  return m;
}
