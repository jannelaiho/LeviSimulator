import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { KUWAHARA_FS, PAINT_FS, PAPER_FS } from "./shaders";
import { paperTexture, strokeTexture } from "./textures";

const VS = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class StorybookPass extends Pass {
  camera: THREE.PerspectiveCamera = new THREE.PerspectiveCamera();
  readonly uniforms = {
    tScene: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tStroke: { value: strokeTexture() },
    tPaper: { value: paperTexture() },
    uRes: { value: new THREE.Vector2(1, 1) },
    uProj: { value: new THREE.Vector4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uSun: { value: new THREE.Vector3(0, 0.3, 1) },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uSnow: { value: 0.5 },
    uPage: { value: 1 },
  };
  readonly mats = [PAINT_FS, KUWAHARA_FS, PAPER_FS].map(
    (fragmentShader) =>
      new THREE.ShaderMaterial({
        vertexShader: VS,
        fragmentShader,
        uniforms: { ...this.uniforms, tColor: { value: null } },
        depthTest: false,
        depthWrite: false,
      }),
  );
  private a = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private b = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private quad = new FullScreenQuad();

  setSize(w: number, h: number): void {
    this.a.setSize(w, h);
    this.b.setSize(w, h);
    this.uniforms.uRes.value.set(w, h);
  }

  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const cam = this.camera;
    const P = cam.projectionMatrix.elements;
    this.uniforms.uProj.value.set(1 / P[0], 1 / P[5], cam.near, cam.far);
    this.uniforms.uCamWorld.value.copy(cam.matrixWorld);
    this.step(renderer, 0, read.texture, this.a);
    this.step(renderer, 1, this.a.texture, this.b);
    this.step(renderer, 2, this.b.texture, this.renderToScreen ? null : write);
  }

  private step(renderer: THREE.WebGLRenderer, i: number, src: THREE.Texture, dst: THREE.WebGLRenderTarget | null): void {
    this.mats[i].uniforms.tColor.value = src;
    this.quad.material = this.mats[i];
    renderer.setRenderTarget(dst);
    this.quad.render(renderer);
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
    this.uniforms.tStroke.value.dispose();
    this.uniforms.tPaper.value.dispose();
    this.a.dispose();
    this.b.dispose();
    this.quad.dispose();
  }
}
