import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { lowGradeUniforms } from "../render/lowGrade";

export function treeLightMaterial(): THREE.ShaderMaterial {
  return artMaterial(
    "fairyLights",
    new THREE.ShaderMaterial({
      uniforms: { ...lowGradeUniforms(), uTime: { value: 0 }, uScale: { value: 400 }, uOn: { value: 1 }, uCandles: { value: 0 } },
      vertexShader: `attribute vec3 aCol; attribute float aPh, aSz; uniform float uTime, uScale, uOn, uCandles; varying vec3 vC;
        void main() { float tw = mix(0.65 + 0.35 * sin(uTime * 2.1 + aPh * 3.0), 0.8, uCandles); vC = mix(aCol, vec3(1.0, 0.6, 0.25), uCandles) * tw * 2.4 * uOn;
          vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uScale * 0.16 * aSz / max(-mv.z, 1.0), 1.0, 14.0 * aSz); }`,
      fragmentShader: `varying vec3 vC; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * exp(-d * d * 3.5), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
}
