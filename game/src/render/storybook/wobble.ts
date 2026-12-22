import * as THREE from "three";
import { STORYBOOK } from "./on";

if (STORYBOOK) {
  const C = THREE.ShaderChunk as Record<string, string>;
  C.project_vertex = C.project_vertex.replace(
    "gl_Position = projectionMatrix * mvPosition;",
    `{
  vec4 sbW = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    sbW = instanceMatrix * sbW;
  #endif
  sbW = modelMatrix * sbW;
  vec3 sbO = vec3( sin( sbW.y * 0.42 + sbW.x * 0.11 + sbW.z * 0.07 ), 0.0, sin( sbW.y * 0.37 + sbW.z * 0.12 - sbW.x * 0.06 + 2.0 ) ) * 0.2;
  mvPosition.xyz += mat3( viewMatrix ) * sbO;
}
gl_Position = projectionMatrix * mvPosition;`,
  );
}
