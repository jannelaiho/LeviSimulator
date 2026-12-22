import type * as THREE from "three";

type Edit = [find: string, put: string];

function edit(m: THREE.Material, edits: Edit[]): void {
  const today = m.onBeforeCompile;
  const key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, renderer) => {
    today.call(m, sh, renderer);
    for (const [find, put] of edits) sh.fragmentShader = sh.fragmentShader.replace(find, put);
  };
  m.customProgramCacheKey = () => `${key.call(m)}-manga`;
}

/** The game brightens walls at night and gives them wood grain up close: the first turns black houses grey, the second turns to speckle. */
export const plainWall = (m: THREE.MeshLambertMaterial): void =>
  edit(m, [
    ["vec4 diffuseColor = vec4( diffuse, opacity );", "vec4 diffuseColor = vec4( 1.0, 1.0, 1.0, opacity );"],
    ["float fade = 1.0 - smoothstep(25.0, 85.0, length(vViewPosition));", "float fade = 0.0;"],
  ]);

export const plainRoof = (m: THREE.MeshLambertMaterial): void =>
  edit(m, [["float rangeFade = 1.0 - smoothstep(55.0, 155.0, length(vViewPosition));", "float rangeFade = 0.0;"]]);

/** Letters are cut clean out of the board: paper on ink or ink on paper, the same by day and by night. */
export function inkSign(m: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial): void {
  m.transparent = false;
  m.alphaTest = 0.5;
  edit(m, [
    [
      "#include <dithering_fragment>",
      `vec3 signTone = sqrt( clamp( sampledDiffuseColor.rgb, 0.0, 1.0 ) );
gl_FragColor = vec4( 0.0, smoothstep( 0.62, 0.7, dot( signTone, vec3( 0.32, 0.53, 0.15 ) ) ), 0.0, 0.35 );`,
    ],
  ]);
}
