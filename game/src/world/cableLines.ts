import * as THREE from "three";

/** A steel rope, metres. */
const RADIUS = 0.024;
/** Thinner than this, a line without edge smoothing falls apart into dashes. */
const LEAST_PX = 1.4;

/** One flat strip for each pair of points, turned to the eye in the shader. */
export function cableStrips(pairs: readonly number[]): THREE.BufferGeometry {
  const position: number[] = [],
    run: number[] = [],
    side: number[] = [],
    index: number[] = [];
  for (let i = 0; i < pairs.length; i += 6) {
    const [ax, ay, az, bx, by, bz] = pairs.slice(i, i + 6);
    const v = side.length;
    position.push(ax, ay, az, ax, ay, az, bx, by, bz, bx, by, bz);
    for (let k = 0; k < 4; k++) run.push(bx - ax, by - ay, bz - az);
    side.push(-1, 1, -1, 1);
    index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("run", new THREE.Float32BufferAttribute(run, 3));
  g.setAttribute("side", new THREE.Float32BufferAttribute(side, 1));
  g.setIndex(index);
  return g;
}

/** Ropes with a real thickness from close by, and never too thin to be drawn whole from afar. */
export function cableMesh(pairs: readonly number[], color: THREE.ColorRepresentation): THREE.Mesh {
  const lines = { value: 1080 };
  const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  material.onBeforeCompile = (sh) => {
    if (!sh.vertexShader.includes("#include <project_vertex>")) throw new Error("cables: the shader changed");
    sh.uniforms.uPictureLines = lines;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 run;\nattribute float side;\nuniform float uPictureLines;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
float pixel = -mvPosition.z * 2.0 / ( projectionMatrix[1][1] * uPictureLines );
vec3 across = cross( ( modelViewMatrix * vec4( run, 0.0 ) ).xyz, mvPosition.xyz );
mvPosition.xyz += across / max( length( across ), 1e-6 ) * side * max( ${RADIUS}, ${(LEAST_PX / 2).toFixed(2)} * pixel );
gl_Position = projectionMatrix * mvPosition;`,
      );
  };
  material.customProgramCacheKey = () => "cable";
  const mesh = new THREE.Mesh(cableStrips(pairs), material);
  mesh.name = "lift-cables";
  const size = new THREE.Vector2();
  mesh.onBeforeRender = (renderer) => {
    lines.value = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(size).y;
  };
  return mesh;
}
