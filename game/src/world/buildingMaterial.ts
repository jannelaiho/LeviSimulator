import type * as THREE from "three";
import { hiDetail, quality } from "../render/quality";

export function highDetailMaterial(
  material: THREE.MeshLambertMaterial,
  suffix: string,
  extend: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
): void {
  const previous = material.onBeforeCompile;
  const baseKey = material.customProgramCacheKey();
  let active = hiDetail();
  material.customProgramCacheKey = () => (active ? baseKey + suffix : baseKey);
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    if (active) extend(shader);
  };
  material.needsUpdate = true;
  quality.onChange(() => {
    active = hiDetail();
    material.needsUpdate = true;
  });
}
