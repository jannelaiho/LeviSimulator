// Wind scours shallow channels across roof snow. Reuse the terrain's mipmapped
// noise and the world coordinates supplied by applyGlow so the two layers stay aligned.
import type * as THREE from "three";
import { hiDetail, quality } from "../render/quality";
import { SNOW } from "./roofs";

const DRIFTS = `
#include <normal_fragment_maps>
{
  float rangeFade = 1.0 - smoothstep(55.0, 155.0, length(vViewPosition));
  if (rangeFade > 0.0 && distance(vColor.rgb, uRoofSnow) < 0.001) {
    // Stretch each drift along the wind, bending it with a much broader field.
    vec2 p = mat2(0.8, -0.6, 0.6, 0.8) * vGWPos.xz;
    float bend = texture2D(uRoofDetail, p / 43.0).r - 0.5;
    vec2 uv = vec2(p.x / 26.0, (p.y + 1.3 * bend) / 8.0);
    float ridge = texture2D(uRoofDetail, uv).r - 0.5;
    float ripple = texture2D(uRoofDetail, uv * 3.1).r - 0.5;
    float slope = texture2D(uRoofDetail, uv + vec2(0.0, 0.018)).r - ridge - 0.5;
    vec3 tilt = vec3(0.6, 0.0, -0.8) * (slope * 1.35 + ripple * 0.12);
    normal = normalize(normal + mat3(viewMatrix) * tilt * rangeFade);
    diffuseColor.rgb *= 1.0 + rangeFade * (ridge * 0.19 + bend * 0.13 + ripple * 0.055);
  }
}`;

export function applyRoofSnow(material: THREE.MeshLambertMaterial, detail: THREE.Texture): void {
  const glow = material.onBeforeCompile;
  const glowKey = material.customProgramCacheKey();
  function update() {
    const active = hiDetail();
    const key = active ? glowKey + "-roof-snow" : glowKey;
    material.customProgramCacheKey = () => key;
    material.onBeforeCompile = (shader, renderer) => {
      glow.call(material, shader, renderer);
      if (!active) return;
      shader.uniforms.uRoofSnow = { value: SNOW };
      shader.uniforms.uRoofDetail = { value: detail };
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform sampler2D uRoofDetail;\nuniform vec3 uRoofSnow;")
        .replace("#include <normal_fragment_maps>", DRIFTS);
    };
    material.needsUpdate = true;
  }
  update();
  quality.onChange(update);
}
