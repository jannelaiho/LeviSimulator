import * as THREE from "three";
import { STORYBOOK } from "./on";

/** The ground tips up towards the horizon, as in a self-taught painter's picture. Shadow cameras are orthographic and see the real world. */
export const TIP_GLSL = `{
  float sbD = length( mvPosition.xyz );
  mvPosition.xyz += mat3( viewMatrix ) * vec3( 0.0, 0.17 * sbD * sbD / ( sbD + 45.0 ), 0.0 ) * smoothstep( 5.0, 30.0, sbD );
}`;

if (STORYBOOK) {
  const C = THREE.ShaderChunk as Record<string, string>;
  C.project_vertex = C.project_vertex.replace(
    "gl_Position = projectionMatrix * mvPosition;",
    `if ( ! isOrthographic ) ${TIP_GLSL}\ngl_Position = projectionMatrix * mvPosition;`,
  );
}
