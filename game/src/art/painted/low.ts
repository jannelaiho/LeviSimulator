import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { CAST_GLSL, castFrame, castUniforms } from "../castMap";
import { slopeUniforms } from "../slopeMap";
import type { ArtFrame, ArtScreen } from "../hooks";
import { BRUSH_FS, fogReach } from "./brush";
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

/** A phone shows each of these pixels three times as large, so steps along a slanted edge are blended away. Level and upright edges stay sharp. */
const EDGES_FS = `
uniform sampler2D tPaint;
uniform vec2 uTexel;
varying vec2 vUv;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 m = texture2D(tPaint, vUv).rgb;
  float a = lum(texture2D(tPaint, vUv + vec2(-0.5, 0.5) * uTexel).rgb), b = lum(texture2D(tPaint, vUv + 0.5 * uTexel).rgb);
  float c = lum(texture2D(tPaint, vUv - 0.5 * uTexel).rgb), d = lum(texture2D(tPaint, vUv + vec2(0.5, -0.5) * uTexel).rgb);
  float lo = min(lum(m), min(min(a, b), min(c, d))), hi = max(lum(m), max(max(a, b), max(c, d)));
  if (hi - lo > max(0.05, hi * 0.12)) {
    vec2 way = vec2((c + d) - (a + b), (a + c) - (b + d));
    way = clamp(way / (min(abs(way.x), abs(way.y)) + (a + b + c + d) * 0.03 + 0.004), -6.0, 6.0) * uTexel;
    vec3 near = 0.5 * (texture2D(tPaint, vUv - way / 6.0).rgb + texture2D(tPaint, vUv + way / 6.0).rgb);
    vec3 wide = 0.5 * near + 0.25 * (texture2D(tPaint, vUv - way * 0.5).rgb + texture2D(tPaint, vUv + way * 0.5).rgb);
    float l = lum(wide);
    m = l < lo || l > hi ? near : wide;
  }
  gl_FragColor = vec4(m, 1.0);
}`;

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
  private edges = pass(EDGES_FS, { tPaint: { value: this.paint.texture }, uTexel: this.texel });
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
