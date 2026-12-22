import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

const VS = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;
const MAX_BLUR = 0.0125;

const COC_FS = `
uniform sampler2D tColor, tDepth;
uniform vec2 uNearFar, uTexel;
uniform float uFocus;
varying vec2 vUv;
float viewDist( float d ) { return ( uNearFar.x * uNearFar.y ) / ( uNearFar.y - d * ( uNearFar.y - uNearFar.x ) ); }
void main() {
  float z = viewDist( texture2D( tDepth, vUv ).r );
  float coc = 0.027 * ( z - uFocus ) / ( z * uFocus );
  coc *= z > uNearFar.y * 0.5 ? 0.2 : 1.0;
  coc = clamp( coc / ${MAX_BLUR.toFixed(4)}, -1.0, 1.0 );
  vec3 c = min( texture2D( tColor, vUv ).rgb, vec3( 6.0 ) );
  if ( any( isnan( c ) ) ) c = vec3( 0.0 );
  gl_FragColor = vec4( c, coc );
}`;

const BLUR_FS = `
uniform sampler2D tCoc;
uniform float uAspect;
varying vec2 vUv;
#define N 32
void main() {
  vec4 c = texture2D( tCoc, vUv );
  float own = abs( c.a );
  vec3 sum = c.rgb;
  float w = 1.0, front = 0.0;
  for ( int i = 1; i < N; i++ ) {
    float r = sqrt( float( i ) / float( N ) );
    float a = float( i ) * 2.39996;
    vec4 s = texture2D( tCoc, vUv + vec2( cos( a ) / uAspect, sin( a ) ) * r * ${MAX_BLUR.toFixed(4)} );
    float reach = s.a > 0.0 ? min( s.a, own + 0.02 ) : - s.a;
    float k = smoothstep( r - 0.12, r + 0.02, reach );
    sum += s.rgb * k;
    w += k;
    front += s.a < 0.0 ? k : 0.0;
  }
  gl_FragColor = vec4( sum / w, max( own, min( 1.0, front * 2.5 / float( N ) ) ) );
}`;

export class ClayFocus {
  focus = 6;
  private half = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private out = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private coc = new THREE.ShaderMaterial({
    vertexShader: VS,
    fragmentShader: COC_FS,
    depthTest: false,
    depthWrite: false,
    uniforms: { tColor: { value: null }, tDepth: { value: null }, uNearFar: { value: new THREE.Vector2() }, uFocus: { value: 6 } },
  });
  private blur = new THREE.ShaderMaterial({
    vertexShader: VS,
    fragmentShader: BLUR_FS,
    depthTest: false,
    depthWrite: false,
    uniforms: { tCoc: { value: this.half.texture }, uAspect: { value: 1 } },
  });
  private quad = new FullScreenQuad(this.coc);

  get texture(): THREE.Texture {
    return this.out.texture;
  }

  setSize(w: number, h: number): void {
    this.half.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.out.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.blur.uniforms.uAspect.value = w / h;
  }

  render(renderer: THREE.WebGLRenderer, color: THREE.Texture, depth: THREE.Texture, cam: THREE.PerspectiveCamera): void {
    const u = this.coc.uniforms;
    u.tColor.value = color;
    u.tDepth.value = depth;
    u.uFocus.value = Math.max(1.2, this.focus);
    (u.uNearFar.value as THREE.Vector2).set(cam.near, cam.far);
    this.quad.material = this.coc;
    renderer.setRenderTarget(this.half);
    this.quad.render(renderer);
    this.quad.material = this.blur;
    renderer.setRenderTarget(this.out);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.half.dispose();
    this.out.dispose();
    this.coc.dispose();
    this.blur.dispose();
    this.quad.dispose();
  }
}
