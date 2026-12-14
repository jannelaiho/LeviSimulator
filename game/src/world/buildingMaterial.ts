// Extend the building material only on High. Preserve the existing street
// lighting and the cutouts that show occupied venues through their windows.
import type * as THREE from "three";
import { hiDetail, quality } from "../render/quality";

export function highDetailMaterial(
  material: THREE.MeshLambertMaterial,
  suffix: string,
  extend: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
): void {
  const previous = material.onBeforeCompile;
  const baseKey = material.customProgramCacheKey();
  function update() {
    const active = hiDetail();
    const key = active ? baseKey + suffix : baseKey;
    material.customProgramCacheKey = () => key;
    material.onBeforeCompile = (shader, renderer) => {
      previous.call(material, shader, renderer);
      if (active) extend(shader);
    };
    material.needsUpdate = true;
  }
  update();
  quality.onChange(update);
}
