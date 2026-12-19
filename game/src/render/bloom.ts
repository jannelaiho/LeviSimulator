import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

const MIPS = 3;

const FACTORS = [1.0, 0.8, 0.6];

const COMPOSITE_FS = `
  varying vec2 vUv;
  uniform sampler2D blurTexture1;
  uniform sampler2D blurTexture2;
  uniform sampler2D blurTexture3;
  uniform float bloomStrength;
  uniform float bloomRadius;
  uniform float bloomFactors[${MIPS}];
  uniform vec3 bloomTintColors[${MIPS}];
  float lerpBloomFactor(const in float factor) {
    return mix(factor, 1.2 - factor, bloomRadius);
  }
  void main() {
    vec3 bloom = 3.0 * bloomStrength * (
      lerpBloomFactor(bloomFactors[0]) * bloomTintColors[0] * texture2D(blurTexture1, vUv).rgb +
      lerpBloomFactor(bloomFactors[1]) * bloomTintColors[1] * texture2D(blurTexture2, vUv).rgb +
      lerpBloomFactor(bloomFactors[2]) * bloomTintColors[2] * texture2D(blurTexture3, vUv).rgb
    );
    gl_FragColor = vec4(bloom, max(bloom.r, max(bloom.g, bloom.b)));
  }`;

export class SlimBloomPass extends UnrealBloomPass {
  constructor(resolution: THREE.Vector2, strength: number, radius: number, threshold: number) {
    super(resolution, strength, radius, threshold);
    for (let i = MIPS; i < this.nMips; i++) {
      this.renderTargetsHorizontal[i].dispose();
      this.renderTargetsVertical[i].dispose();
      this.separableBlurMaterials[i].dispose();
    }
    this.renderTargetsHorizontal.length = MIPS;
    this.renderTargetsVertical.length = MIPS;
    this.separableBlurMaterials.length = MIPS;
    this.nMips = MIPS;
    this.bloomTintColors.length = MIPS;
    this.compositeMaterial.dispose();
    this.compositeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        blurTexture1: { value: this.renderTargetsVertical[0].texture },
        blurTexture2: { value: this.renderTargetsVertical[1].texture },
        blurTexture3: { value: this.renderTargetsVertical[2].texture },
        bloomStrength: { value: strength },
        bloomFactors: { value: FACTORS },
        bloomTintColors: { value: this.bloomTintColors },
        bloomRadius: { value: 0.1 },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: COMPOSITE_FS,
    });
  }
}
