// (style) Stylised render layer, the "key art" look on top of the base pipeline (render/index.ts):
//  - painterly light: a soft three-step toon ramp on the direct light (moon / glow / lamp pools) for every
//    Lambert, Phong and Standard material, patched into three's shader chunks once at start-up;
//  - a cool rim light on materials that opt in with the STYLE_RIM define (characters), so they pop
//    against the snow and the sky;
//  - StylePass, which replaces the composer's RenderPass on High / Medium: the scene goes into its own MSAA HDR
//    target with a depth texture, then
//      ambient occlusion: a depth-only SAO at half (or quarter) resolution with normals rebuilt from depth,
//        bilateral-blurred, multiplied into the ambient-lit colour (lamps and lit windows keep their light);
//      ink outlines: the Laplacian of 1/z picks out silhouettes and creases in one go (flat and gently curved
//        surfaces give zero), gated by colour contrast so snow-on-snow edges stay quiet, fading with distance.
// Strength values live in shared Float32Arrays referenced by every material's uniforms (like render/atmosphere.ts),
// so the "Stylised lighting" toggle is one write per frame and never recompiles anything.
import * as THREE from "three";
import { Pass, FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

/** x: toon ramp amount 0..1, y: rim amount, zw: unused */
export const STYLE_L = new Float32Array([0, 0, 0, 0]);
/** rgb: rim colour (linear), w: unused */
export const STYLE_RIM = new Float32Array([0.45, 0.6, 1.0, 0]);

const C = THREE.ShaderChunk as unknown as Record<string, string>;

// ---- painterly ramp: replaces the clamped N.L of the direct lights
C.lights_pars_begin += /* glsl */ `
uniform vec4 styleL;
uniform vec4 styleRim;
float styleRamp( float x ) {
  // three soft steps (lit / half tone / shade) with smooth, not cel-hard, transitions
  float b = x * 3.0;
  float s = ( floor( b ) + smoothstep( 0.28, 0.72, fract( b ) ) ) / 3.0;
  return mix( x, s, styleL.x );
}
`;
const DOT_NL = "float dotNL = saturate( dot( geometryNormal, directLight.direction ) );";
for (const k of ["lights_lambert_pars_fragment", "lights_phong_pars_fragment", "lights_physical_pars_fragment"]) {
  if (C[k].includes(DOT_NL)) C[k] = C[k].replace(DOT_NL, "float dotNL = styleRamp( saturate( dot( geometryNormal, directLight.direction ) ) );");
  else console.warn("[style] ramp chunk not found in", k);
}
// ---- rim light (opt-in per material: defines.STYLE_RIM)
C.lights_fragment_end += /* glsl */ `
#ifdef STYLE_RIM
{
  float rimF = 1.0 - saturate( dot( geometryNormal, geometryViewDir ) );
  // a soft band rather than a fresnel smear; a little stronger on top (light from the sky)
  float rim = smoothstep( 0.52, 0.9, rimF ) * ( 0.55 + 0.45 * saturate( geometryNormal.y + 0.6 ) );
  reflectedLight.directDiffuse += styleRim.rgb * rim * styleL.y * ( 0.3 + material.diffuseColor );
}
#endif
`;
const extra = () => ({ styleL: { value: STYLE_L }, styleRim: { value: STYLE_RIM } });
Object.assign(THREE.UniformsLib.lights, extra());
for (const lib of Object.values(THREE.ShaderLib)) {
  if (lib.uniforms && "directionalLights" in lib.uniforms) Object.assign(lib.uniforms, extra());
}

/** Opt a material into the rim light. */
export function styleRim(m: THREE.Material): void {
  m.defines = { ...(m.defines ?? {}), STYLE_RIM: "" };
}

// ---------------------------------------------------------------- post: AO + outlines
const VS = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DEPTH_FNS = /* glsl */ `
uniform sampler2D tDepth;
uniform vec4 uProj; // 1/P00, 1/P11, near, far
uniform vec2 uDepthSize; // (stripefix) depth texture size in texels
float viewZ( float d ) { return ( uProj.z * uProj.w ) / ( ( uProj.w - uProj.z ) * d - uProj.w ); }
vec3 viewPos( vec2 uv, float z ) { return vec3( ( uv * 2.0 - 1.0 ) * uProj.xy * -z, z ); }
// (stripefix) the centre of the depth texel that holds uv. The half-res AO pixel centres fall exactly on full-res texel
// borders, where the nearest fetch flips between the nearer and the farther row from one row to the next; pairing
// that depth with the unsnapped uv put the point half a texel behind the ground every few rows: horizontal stripes
// of false occlusion on near, flat ground (bottom of the screen). Fetch and reconstruct at the same texel centre.
vec2 depthUV( vec2 uv ) { return ( floor( uv * uDepthSize ) + 0.5 ) / uDepthSize; }
vec3 viewPosAt( vec2 uv ) { vec2 c = depthUV( uv ); return viewPos( c, viewZ( texture2D( tDepth, c ).r ) ); }
`;

const AO_FS = /* glsl */ `
${DEPTH_FNS}
uniform vec2 uTexel;     // AO target texel (uv)
uniform float uRadius, uIntensity, uFar;
varying vec2 vUv;
#define N 10
void main() {
  vec2 uv0 = depthUV( vUv ); // (stripefix) a real depth texel centre, not a texel border
  float d = texture2D( tDepth, uv0 ).r;
  float z = viewZ( d );
  if ( d >= 1.0 || -z > uFar ) { gl_FragColor = vec4( 1.0, z, 0.0, 1.0 ); return; }
  vec3 p = viewPos( uv0, z );
  // normal from depth: take the flatter side in each direction (no halos at silhouettes)
  vec3 pr = viewPosAt( uv0 + vec2( uTexel.x, 0.0 ) ), pl = viewPosAt( uv0 - vec2( uTexel.x, 0.0 ) ); // (stripefix) uv0
  vec3 pu = viewPosAt( uv0 + vec2( 0.0, uTexel.y ) ), pd = viewPosAt( uv0 - vec2( 0.0, uTexel.y ) );
  vec3 dx = abs( pr.z - p.z ) < abs( p.z - pl.z ) ? pr - p : p - pl;
  vec3 dy = abs( pu.z - p.z ) < abs( p.z - pd.z ) ? pu - p : p - pd;
  vec3 n = normalize( cross( dx, dy ) );
  // a bigger world radius further away (big shapes keep a soft contact shadow), capped on screen
  float rad = uRadius * ( 1.0 + clamp( -z / 80.0, 0.0, 0.6 ) );
  vec2 rs = 0.5 * rad / ( uProj.xy * -z );
  rs = min( rs, vec2( 0.12 ) );
  float noise = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  float occ = 0.0;
  float r2 = rad * rad;
  for ( int i = 0; i < N; i++ ) {
    float fi = ( float( i ) + noise ) / float( N );
    float a = fi * 15.70796 + noise * 6.2832; // 2.5 turns
    vec2 o = vec2( cos( a ), sin( a ) ) * ( 0.15 + 0.85 * fi ) * rs;
    vec3 q = viewPosAt( uv0 + o ); // (stripefix) uv0
    vec3 v = q - p;
    float vv = dot( v, v );
    float vn = dot( v, n ) * inversesqrt( vv + 1e-4 );
    occ += max( vn - 0.18, 0.0 ) * ( 1.0 - smoothstep( 0.4 * r2, r2, vv ) );
  }
  float ao = clamp( 1.0 - uIntensity * occ / float( N ), 0.0, 1.0 );
  ao = mix( ao, 1.0, smoothstep( uFar * 0.6, uFar, -z ) );
  gl_FragColor = vec4( ao, z, 0.0, 1.0 );
}`;

/** 4x4 depth-aware blur (the AO noise repeats every 4 pixels). */
const BLUR_FS = /* glsl */ `
uniform sampler2D tAO;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec2 c = texture2D( tAO, vUv ).rg;
  float sum = 0.0, wsum = 0.0;
  for ( int y = -2; y < 2; y++ ) for ( int x = -2; x < 2; x++ ) {
    vec2 s = texture2D( tAO, vUv + ( vec2( float( x ), float( y ) ) + 0.5 ) * uTexel ).rg;
    float w = 1.0 / ( 1e-3 + abs( s.y - c.y ) / max( -c.y * 0.04, 0.05 ) );
    w = min( w, 1.0 );
    sum += s.x * w; wsum += w;
  }
  gl_FragColor = vec4( sum / max( wsum, 1e-4 ), c.y, 0.0, 1.0 );
}`;

const COMP_FS = /* glsl */ `
${DEPTH_FNS}
uniform sampler2D tColor, tAO;
uniform vec2 uTexel;       // full-res texel (uv)
uniform float uAO, uLine, uLineFar, uLineW, uDebug;
uniform vec3 uInk;
varying vec2 vUv;
float lum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
void main() {
  vec4 c = texture2D( tColor, vUv );
  float l0 = lum( c.rgb );
  if ( uAO > 0.0 ) {
    float ao = texture2D( tAO, vUv ).r;
    // AO darkens ambient-lit surfaces; very bright pixels (lamps, windows, fires) keep their light
    float k = uAO * ( 1.0 - smoothstep( 1.2, 5.0, l0 ) );
    // tint the occlusion a little towards blue, like a painted shadow
    c.rgb *= mix( vec3( 1.0 ), mix( vec3( 0.55, 0.62, 0.85 ), vec3( 1.0 ), ao ) * ao, k );
  }
  if ( uLine > 0.0 ) {
    vec2 t = uTexel * uLineW;
    vec2 uv0 = depthUV( vUv ); // (stripefix) taps from a texel centre: never split across a texel border
    float d0 = texture2D( tDepth, uv0 ).r;
    float dl = texture2D( tDepth, uv0 - vec2( t.x, 0.0 ) ).r, dr = texture2D( tDepth, uv0 + vec2( t.x, 0.0 ) ).r;
    float dd = texture2D( tDepth, uv0 - vec2( 0.0, t.y ) ).r, du = texture2D( tDepth, uv0 + vec2( 0.0, t.y ) ).r;
    // 1/z is affine across a plane in screen space: its Laplacian is ~0 on flat faces and spikes at creases / silhouettes
    float w0 = -1.0 / viewZ( d0 ), wl = -1.0 / viewZ( dl ), wr = -1.0 / viewZ( dr ), wd = -1.0 / viewZ( dd ), wu = -1.0 / viewZ( du );
    float wmax = max( w0, max( max( wl, wr ), max( wd, wu ) ) );
    float lap = abs( wl + wr - 2.0 * w0 ) + abs( wd + wu - 2.0 * w0 );
    float e = lap / wmax;
    float edge = smoothstep( 0.04, 0.16, e );
    // snow on snow (and other same-coloured neighbours) only gets a faint line; silhouettes on sky stay
    vec3 cl = texture2D( tColor, vUv - vec2( t.x, 0.0 ) ).rgb, cr = texture2D( tColor, vUv + vec2( t.x, 0.0 ) ).rgb;
    vec3 cd = texture2D( tColor, vUv - vec2( 0.0, t.y ) ).rgb, cu = texture2D( tColor, vUv + vec2( 0.0, t.y ) ).rgb;
    float lmin = min( min( lum( cl ), lum( cr ) ), min( lum( cd ), lum( cu ) ) );
    float lmx = max( max( lum( cl ), lum( cr ) ), max( lum( cd ), lum( cu ) ) );
    float contrast = ( max( lmx, l0 ) - min( lmin, l0 ) ) / ( max( lmx, l0 ) + 0.06 );
    edge *= mix( 0.15, 1.0, smoothstep( 0.08, 0.35, contrast ) );
    float zn = 1.0 / wmax; // nearest of the taps
    edge *= 1.0 - smoothstep( uLineFar * 0.35, uLineFar, zn );
    // ink: a deep blue multiply rather than black, so lines stay soft in the twilight palette
    c.rgb = mix( c.rgb, c.rgb * uInk, edge * uLine );
  }
  if ( uDebug > 0.5 ) c.rgb = vec3( texture2D( tAO, vUv ).r );
  gl_FragColor = c;
}`;

const _p = new THREE.Vector4();

/** Scene -> own MSAA HDR target with depth -> (AO) -> composite (AO + outlines) into the composer's read buffer. */
export class StylePass extends Pass {
  scene: THREE.Scene = new THREE.Scene();
  camera: THREE.Camera = new THREE.PerspectiveCamera();
  rt: THREE.WebGLRenderTarget;
  /** 0 = off, else AO resolution scale (0.5 half, 0.25 quarter) */
  aoScale = 0.5;
  ao = 1;
  line = 1;
  lineFar = 140;
  private aoRT: THREE.WebGLRenderTarget;
  private blurRT: THREE.WebGLRenderTarget;
  private aoMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private compMat: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  private w = 1;
  private h = 1;

  constructor(samples: number) {
    super();
    this.needsSwap = false;
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthTexture: depth });
    const aoOpts = {
      type: THREE.HalfFloatType,
      format: THREE.RGFormat,
      depthBuffer: false,
      magFilter: THREE.LinearFilter,
      minFilter: THREE.LinearFilter,
    } as const;
    this.aoRT = new THREE.WebGLRenderTarget(1, 1, aoOpts);
    this.blurRT = new THREE.WebGLRenderTarget(1, 1, aoOpts);
    const proj = { value: new THREE.Vector4() };
    const dsize = { value: new THREE.Vector2(1, 1) }; // (stripefix) shared depth texture size
    const common = { depthTest: false, depthWrite: false, vertexShader: VS };
    this.aoMat = new THREE.ShaderMaterial({
      ...common,
      fragmentShader: AO_FS,
      uniforms: {
        tDepth: { value: depth },
        uProj: proj,
        uDepthSize: dsize,
        uTexel: { value: new THREE.Vector2() },
        uRadius: { value: 1.1 },
        uIntensity: { value: 2.8 },
        uFar: { value: 180 },
      },
    });
    this.blurMat = new THREE.ShaderMaterial({
      ...common,
      fragmentShader: BLUR_FS,
      uniforms: { tAO: { value: this.aoRT.texture }, uTexel: { value: new THREE.Vector2() } },
    });
    this.compMat = new THREE.ShaderMaterial({
      ...common,
      fragmentShader: COMP_FS,
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: depth },
        tAO: { value: this.blurRT.texture },
        uProj: proj,
        uDepthSize: dsize,
        uTexel: { value: new THREE.Vector2() },
        uAO: { value: 1 },
        uLine: { value: 1 },
        uLineFar: { value: 140 },
        uLineW: { value: 1 },
        uDebug: { value: 0 },
        uInk: { value: new THREE.Color(0.1, 0.11, 0.24) },
      },
    });
    this.quad = new FullScreenQuad(this.aoMat);
  }

  setSamples(n: number): void {
    if (this.rt.samples === n) return;
    this.rt.dispose();
    this.rt.samples = n;
  }

  setSize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.rt.setSize(w, h);
    (this.aoMat.uniforms.uDepthSize.value as THREE.Vector2).set(w, h); // (stripefix)
    this.sizeAO();
    (this.compMat.uniforms.uTexel.value as THREE.Vector2).set(1 / w, 1 / h);
    // ~1 css px lines whatever the pixel ratio
    this.compMat.uniforms.uLineW.value = Math.max(1, Math.round(h / 900));
  }

  private sizeAO(): void {
    const s = this.aoScale || 0.25;
    const aw = Math.max(2, Math.round(this.w * s)),
      ah = Math.max(2, Math.round(this.h * s));
    if (this.aoRT.width !== aw || this.aoRT.height !== ah) {
      this.aoRT.setSize(aw, ah);
      this.blurRT.setSize(aw, ah);
    }
    (this.aoMat.uniforms.uTexel.value as THREE.Vector2).set(1 / aw, 1 / ah);
    (this.blurMat.uniforms.uTexel.value as THREE.Vector2).set(1 / aw, 1 / ah);
  }

  render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const oldAuto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    const info = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
    const cam = this.camera as THREE.PerspectiveCamera;
    const P = cam.projectionMatrix.elements;
    (this.aoMat.uniforms.uProj.value as THREE.Vector4).copy(_p.set(1 / P[0], 1 / P[5], cam.near, cam.far));
    const aoOn = this.ao > 0 && this.aoScale > 0;
    if (aoOn) {
      if (this.aoRT.width !== Math.max(2, Math.round(this.w * this.aoScale))) this.sizeAO();
      this.quad.material = this.aoMat;
      renderer.setRenderTarget(this.aoRT);
      this.quad.render(renderer);
      this.quad.material = this.blurMat;
      renderer.setRenderTarget(this.blurRT);
      this.quad.render(renderer);
    }
    const u = this.compMat.uniforms;
    u.uAO.value = aoOn ? this.ao : 0;
    u.uLine.value = this.line;
    u.uLineFar.value = this.lineFar;
    this.quad.material = this.compMat;
    renderer.setRenderTarget(this.renderToScreen ? null : read);
    this.quad.render(renderer);
    // keep the frame stats about the scene, not the full-screen passes
    renderer.info.render.calls = info.calls;
    renderer.info.render.triangles = info.tris;
    renderer.autoClear = oldAuto;
  }

  dispose(): void {
    this.rt.depthTexture?.dispose();
    this.rt.dispose();
    this.aoRT.dispose();
    this.blurRT.dispose();
    this.aoMat.dispose();
    this.blurMat.dispose();
    this.compMat.dispose();
    this.quad.dispose();
  }
}

// ---------------------------------------------------------------- player settings
const KEY_LINES = "levisim.gfx.outlines";
const KEY_LIGHT = "levisim.gfx.stylit";
const read = (k: string) => {
  try {
    return localStorage.getItem(k) !== "0";
  } catch {
    return true;
  }
};
/** Player switches (Settings panel). The tier decides what each one can turn on. */
export const stylePrefs = {
  outlines: read(KEY_LINES),
  lighting: read(KEY_LIGHT),
  listeners: [] as (() => void)[],
  set(k: "outlines" | "lighting", on: boolean): void {
    this[k] = on;
    for (const f of this.listeners) f();
    try {
      localStorage.setItem(k === "outlines" ? KEY_LINES : KEY_LIGHT, on ? "1" : "0");
    } catch {
      /* private mode */
    }
  },
};
