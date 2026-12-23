import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { CAST_GLSL, castFrame, castUniforms } from "../castMap";
import { slopeUniforms } from "../slopeMap";
import type { ArtFrame, ArtScreen } from "../hooks";
import { BRUSH_FS, EDGES_FS, fogReach } from "./brush";
import { dabTexture } from "./dabs";

const C = THREE.ShaderChunk as Record<string, string>;

/** Low graphics has no shadow map. A drawn thing takes the shade of houses and trees, but not its own. */
export function patchLowShadows(): void {
  const at = "getDirectionalLightInfo( directionalLight, directLight );";
  if (!C.lights_fragment_begin.includes(at)) throw new Error("painted: the sun's light chunk changed");
  C.lights_pars_begin += `
#if defined( USE_FOG ) && ! defined( USE_SHADOWMAP )
#define PAINTED_CAST
${CAST_GLSL}
#endif
`;
  C.lights_fragment_begin = C.lights_fragment_begin.replace(
    at,
    `${at}
		#if defined( PAINTED_CAST ) && UNROLLED_LOOP_INDEX == 0
			#ifdef PAINTED_ALIVE
			directLight.color *= 1.0 - castShade( vFogWorld, 1e4 );
			#else
			directLight.color *= 1.0 - castShade( vFogWorld, vFogDepth );
			#endif
		#endif`,
  );
  Object.assign(THREE.UniformsLib.fog, castUniforms);
  for (const lib of Object.values(THREE.ShaderLib)) if (lib.uniforms && "fogColor" in lib.uniforms) Object.assign(lib.uniforms, castUniforms);
}

/** The player's own outline setting, which the game tells a style only through `values.outline`. */
export const lowLine = { value: 1 };

const VS = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false });

/** The same brush as on High, for the tier that has no passes to put it in. */
export class LowBrush implements ArtScreen {
  readonly rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
  readonly paint = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private texel = { value: new THREE.Vector2(1, 1) };
  readonly brush = pass(BRUSH_FS, {
    tColor: { value: this.rt.texture },
    tDepth: { value: this.rt.depthTexture },
    tDab: { value: dabTexture() },
    uTexel: this.texel,
    uProj: { value: new THREE.Vector4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uViewProj: { value: new THREE.Matrix4() },
    uLight: { value: 1 },
    uLine: lowLine,
    uRoom: { value: 0 },
    uFog: { value: new THREE.Vector2(1e6, 2e6) },
    ...slopeUniforms,
  });
  private edges = pass(EDGES_FS, { tDiffuse: { value: this.paint.texture } });
  private quad = new FullScreenQuad(this.brush);

  setSize(width: number, height: number): void {
    this.rt.setSize(width, height);
    this.paint.setSize(width, height);
    this.texel.value.set(1 / width, 1 / height);
  }

  render(renderer: THREE.WebGLRenderer, f: ArtFrame): void {
    const camera = f.camera as THREE.PerspectiveCamera;
    castFrame(f.focus, f.outdoor);
    renderer.setRenderTarget(this.rt);
    renderer.render(f.scene, camera);
    const u = this.brush.uniforms,
      P = camera.projectionMatrix.elements;
    u.uProj.value.set(1 / P[0], 1 / P[5], camera.near, camera.far);
    u.uCamWorld.value.copy(camera.matrixWorld);
    u.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uRoom.value = f.outdoor ? 0 : 1;
    fogReach(u.uFog.value, f.scene);
    u.uLight.value = renderer.toneMappingExposure;
    renderer.setRenderTarget(this.paint);
    this.quad.material = this.brush;
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
    this.quad.material = this.edges;
    this.quad.render(renderer);
  }

  rest(): void {
    this.rt.dispose();
    this.paint.dispose();
  }
}
