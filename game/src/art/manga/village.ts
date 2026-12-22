import type * as THREE from "three";
import { platesOf } from "./plates";

type Edit = [find: string, put: string];

function edit(m: THREE.Material, name: string, edits: Edit[]): void {
  const today = m.onBeforeCompile;
  const key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, renderer) => {
    today.call(m, sh, renderer);
    for (const [find, put] of edits) sh.fragmentShader = sh.fragmentShader.replace(find, put);
  };
  m.customProgramCacheKey = () => `${key.call(m)}-manga-${name}`;
}

/** The game brightens walls at night and gives them wood grain up close: the first turns black houses grey, the second turns to speckle. */
export const plainWall = (m: THREE.MeshLambertMaterial): void =>
  edit(m, "wall", [
    ["#include <emissivemap_fragment>", `#include <emissivemap_fragment>${platesOf(0, 2, 0)}`],
    ["vec4 diffuseColor = vec4( diffuse, opacity );", "vec4 diffuseColor = vec4( 1.0, 1.0, 1.0, opacity );"],
    ["float fade = 1.0 - smoothstep(25.0, 85.0, length(vViewPosition));", "float fade = 0.0;"],
    [
      "#include <dithering_fragment>",
      // a flat wall is one drawing: all lit or all shade, never a mix along the threshold in screen.ts
      `if ( gl_FragColor.a >= 0.4 ) {
  float wallLum = dot( sqrt( clamp( gl_FragColor.rgb, 0.0, 1.0 ) ), vec3( 0.32, 0.53, 0.15 ) );
  float wallNeed = mix( 1.1, 0.27, smoothstep( 0.14, 0.6, wallLum ) );
  float wallSun = ( gl_FragColor.a - 0.4 ) / 0.6;
  gl_FragColor.a = 0.4 + 0.6 * step( wallNeed, wallSun );
}`,
    ],
  ]);

export const plainRoof = (m: THREE.MeshLambertMaterial): void =>
  edit(m, "roof", [["float rangeFade = 1.0 - smoothstep(55.0, 155.0, length(vViewPosition));", "float rangeFade = 0.0;"]]);

/** Letters are cut clean out of the board: paper on ink or ink on paper, the same by day and by night. */
export function inkBoard(m: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial): void {
  m.transparent = false;
  m.alphaTest = 0.5;
  edit(m, "sign", [
    [
      "#include <dithering_fragment>",
      `vec3 signTone = sqrt( clamp( sampledDiffuseColor.rgb, 0.0, 1.0 ) );
gl_FragColor = vec4( 0.0, smoothstep( 0.62, 0.7, dot( signTone, vec3( 0.32, 0.53, 0.15 ) ) ), 0.0, 0.35 );`,
    ],
  ]);
}
