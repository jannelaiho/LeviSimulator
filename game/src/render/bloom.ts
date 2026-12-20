import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

const MIPS = 3;

const FACTORS = [1.0, 0.8, 0.6];

const _clear = new THREE.Color();
const DIR_X = new THREE.Vector2(1, 0);
const DIR_Y = new THREE.Vector2(0, 1);

const bloomWeight = (f: number, strength: number, radius: number) => 3 * strength * (f + (1.2 - f - f) * radius);

export class SlimBloomPass extends UnrealBloomPass {
  private quad = new FullScreenQuad();
  skip = false;

  constructor(resolution: THREE.Vector2, strength: number, radius: number, threshold: number) {
    super(resolution, strength, radius, threshold);
    this.needsSwap = false;
    for (let i = MIPS; i < this.nMips; i++) {
      this.renderTargetsHorizontal[i].dispose();
      this.renderTargetsVertical[i].dispose();
      this.separableBlurMaterials[i].dispose();
    }
    this.renderTargetsHorizontal.length = MIPS;
    this.renderTargetsVertical.length = MIPS;
    this.separableBlurMaterials.length = MIPS;
    this.nMips = MIPS;
    this.compositeMaterial.dispose();
    this.blendMaterial.dispose();
  }

  mip(i: number): THREE.Texture {
    return this.renderTargetsVertical[i].texture;
  }

  weights(out: THREE.Vector3): THREE.Vector3 {
    return out.set(
      bloomWeight(FACTORS[0], this.strength, this.radius),
      bloomWeight(FACTORS[1], this.strength, this.radius),
      bloomWeight(FACTORS[2], this.strength, this.radius),
    );
  }

  render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    if (this.skip) return;
    renderer.getClearColor(_clear);
    const oldAlpha = renderer.getClearAlpha();
    const oldAuto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(this.clearColor, 0);
    const q = this.quad;
    const hp = this.materialHighPassFilter;
    hp.uniforms.tDiffuse.value = read.texture;
    hp.uniforms.luminosityThreshold.value = this.threshold;
    q.material = hp;
    renderer.setRenderTarget(this.renderTargetBright);
    renderer.clear();
    q.render(renderer);
    let input = this.renderTargetBright;
    for (let i = 0; i < MIPS; i++) {
      const m = this.separableBlurMaterials[i];
      q.material = m;
      m.uniforms.colorTexture.value = input.texture;
      m.uniforms.direction.value = DIR_X;
      renderer.setRenderTarget(this.renderTargetsHorizontal[i]);
      renderer.clear();
      q.render(renderer);
      m.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      m.uniforms.direction.value = DIR_Y;
      renderer.setRenderTarget(this.renderTargetsVertical[i]);
      renderer.clear();
      q.render(renderer);
      input = this.renderTargetsVertical[i];
    }
    renderer.setClearColor(_clear, oldAlpha);
    renderer.autoClear = oldAuto;
  }

  dispose(): void {
    this.quad.dispose();
    super.dispose();
  }
}
