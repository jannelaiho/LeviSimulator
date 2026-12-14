// The wall atlas uses blue-black panes, neutral timber and warm white frames.
// Read that colour before wall paint tints it and preserve the room lights behind the glass.
import type * as THREE from "three";
import { highDetailMaterial } from "./buildingMaterial";
import { ATLAS, CELL_M } from "./roofs";

function surface(logs: boolean): string {
  return `
#include <emissivemap_fragment>
{
  float fade = 1.0 - smoothstep(25.0, 85.0, length(vViewPosition));
  if (fade > 0.0) {
    vec3 texel = sampledDiffuseColor.rgb;
    float glass = smoothstep(0.003, 0.019, texel.b - texel.r);
    vec2 wood = ${logs ? "vMapUv.yx" : "vMapUv"} * ${(CELL_M * ATLAS).toFixed(1)};
    float warp = texture2D(uWoodDetail, wood * vec2(0.3, 0.08)).r;
    float grain = texture2D(uWoodDetail, vec2(wood.x * 2.4 + warp * 0.16, wood.y * 0.09)).r;
    float timber = (1.0 - glass) * (1.0 - smoothstep(0.72, 0.86, texel.r));
    diffuseColor.rgb *= 1.0 + timber * fade * ((grain - 0.5) * 0.38 + (warp - 0.5) * 0.19);

    // Approximate the horizon, dark tree line and snowy ground in a vertical pane.
    vec3 eye = normalize(vViewPosition);
    vec3 reflected = transformDirectionByInverseViewMatrix(reflect(-eye, normal), viewMatrix);
    float skyline = texture2D(uWoodDetail, reflected.xz * 1.6).r * 0.16;
    float sky = smoothstep(skyline - 0.035, skyline + 0.05, reflected.y);
    float ground = 1.0 - smoothstep(-0.2, -0.035, reflected.y);
    vec3 tint = mix(vec3(0.075, 0.12, 0.16), vec3(0.58, 0.78, 1.0), sky);
    tint = mix(tint, vec3(0.8, 0.85, 0.93), ground);
    float grazing = 1.0 - clamp(dot(eye, normal), 0.0, 1.0);
    float reflection = glass * fade * (0.18 + 0.65 * pow(grazing, 4.0));
    totalEmissiveRadiance = mix(totalEmissiveRadiance, uWindowHorizon * tint, reflection);
  }
}`;
}

export function applyTimberGlass(material: THREE.MeshLambertMaterial, detail: THREE.Texture, horizon: THREE.Color, logs: boolean): void {
  highDetailMaterial(material, logs ? "-logs" : "-boards", (shader) => {
    shader.uniforms.uWoodDetail = { value: detail };
    shader.uniforms.uWindowHorizon = { value: horizon };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform sampler2D uWoodDetail;
uniform vec3 uWindowHorizon;`,
      )
      .replace("#include <emissivemap_fragment>", surface(logs));
  });
}
