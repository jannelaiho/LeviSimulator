import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { dabTexture } from "./dabs";
import { GOUACHE_FS } from "./gouache";

export class PaintedPass extends Pass {
  camera: THREE.PerspectiveCamera = new THREE.PerspectiveCamera();
  readonly uniforms = {
    tColor: { value: null as THREE.Texture | null },
    tScene: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tDab: { value: dabTexture() },
    uRes: { value: new THREE.Vector2(1, 1) },
    uProj: { value: new THREE.Vector4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uViewProj: { value: new THREE.Matrix4() },
    uNight: { value: 0 },
  };
  readonly material = new THREE.ShaderMaterial({
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: GOUACHE_FS,
    uniforms: this.uniforms,
    depthTest: false,
    depthWrite: false,
  });
  private quad = new FullScreenQuad(this.material);

  setSize(w: number, h: number): void {
    this.uniforms.uRes.value.set(w, h);
  }

  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const cam = this.camera;
    const P = cam.projectionMatrix.elements;
    this.uniforms.uProj.value.set(1 / P[0], 1 / P[5], cam.near, cam.far);
    this.uniforms.uCamWorld.value.copy(cam.matrixWorld);
    this.uniforms.uViewProj.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.uniforms.tColor.value = read.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.material.dispose();
    this.uniforms.tDab.value.dispose();
    this.quad.dispose();
  }
}
