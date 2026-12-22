import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import type { ArtFrame, ArtScreen } from "../hooks";
import { backdrop } from "./hour";
import { glsl, INKS } from "./inks";
import { clearHaze } from "./patch";

const VS = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }";
const FS = `
uniform sampler2D tColor, tDepth;
uniform vec4 uProj;
uniform vec2 uRes, uSlide;
uniform mat4 uCam;
uniform vec3 uSky, uHill, uSun;
uniform float uNight, uOutdoor, uS;
varying vec2 vUv;
const vec3 LINE = ${glsl(INKS.line)};

float viewZ( float d ) { return ( uProj.z * uProj.w ) / ( ( uProj.w - uProj.z ) * d - uProj.w ); }
vec2 texel( vec2 uv ) { return ( floor( uv * uRes ) + 0.5 ) / uRes; }
float invZ( vec2 uv ) { return -1.0 / viewZ( texture2D( tDepth, texel( uv ) ).r ); }
float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float pen( float d, float px, float w ) { return 1.0 - smoothstep( w - 0.5, w + 0.5, abs( d ) / px ); }

vec3 backcloth( vec3 d, float px ) {
  float el = asin( clamp( d.y, -1.0, 1.0 ) ), az = atan( d.x, -d.z );
  vec3 c = uSky;
  if ( uNight > 0.5 ) {
    vec2 g = vec2( az, el ) * 9.0, id = floor( g ), f = fract( g ) - 0.2 - 0.6 * vec2( hash( id ), hash( id + 3.7 ) );
    if ( hash( id + 9.1 ) > 0.72 && el > 0.12 ) c = mix( c, ${glsl(INKS.paper)}, 1.0 - smoothstep( 1.0 * uS, 1.0 * uS + 1.0, length( f ) / 9.0 / px ) );
    // the aurora is a curtain with a hem: one fill, one outline, four folds
    float a = az - 0.1, on = smoothstep( -1.25, -1.2, a ) * smoothstep( 1.35, 1.3, a );
    float hem = 0.44 + 0.13 * sin( a * 1.7 + 0.4 ) + 0.02 * abs( sin( a * 9.0 ) );
    float top = hem + 0.34 + 0.07 * sin( a * 2.6 + 2.0 );
    float in_ = min( min( el - hem, top - el ), min( a + 1.25, 1.35 - a ) );
    if ( in_ > 0.0 ) c = ${glsl("#7fc29a")};
    float fold = abs( fract( a * 2.8648 ) - 0.5 ) / 2.8648;
    float inkA = max( pen( in_, px, 1.1 * uS ), in_ > 0.0 && el < top - 0.09 - 0.08 * hash( vec2( floor( a * 2.8648 ), 2.0 ) ) ? pen( 0.1745 - fold, px, 0.8 * uS ) : 0.0 );
    c = mix( c, LINE, inkA );
  } else {
    vec3 s = normalize( vec3( uSun.x, 0.17, uSun.z ) );
    float r = acos( clamp( dot( d, s ), -1.0, 1.0 ) ) - 0.05;
    if ( r < 0.0 ) c = ${glsl(INKS.butter)};
    c = mix( c, LINE, pen( r, px, 1.1 * uS ) );
  }
  // the fells are bald, round and few
  float ridge = 0.028 + 0.010 * sin( az * 3.0 + 2.0 ) + 0.007 * sin( az * 7.0 + 4.6 );
  float x = mod( az - 0.95 + 3.14159, 6.28318 ) - 3.14159, x2 = mod( az + 2.0 + 3.14159, 6.28318 ) - 3.14159;
  ridge = max( ridge, max( 0.13 * exp( -pow( abs( x ) / 0.85, 2.6 ) ), 0.072 * exp( -pow( abs( x2 ) / 0.7, 2.4 ) ) ) );
  if ( el < ridge ) c = uHill;
  return mix( c, LINE, pen( el - ridge, px, 0.9 * uS ) );
}

void main() {
  // the pen is a ruler-straight technical pen, held by a person
  vec2 pg = ( vUv * uRes + uSlide ) / uS;
  vec2 uv = vUv + ( vec2( vn( pg * 0.03 ), vn( pg * 0.03 + 31.0 ) ) - 0.5 ) * 2.2 * uS / uRes;
  float dp = texture2D( tDepth, texel( uv ) ).r;
  vec4 g = texture2D( tColor, uv );
  float dist = -viewZ( dp ), w0 = 1.0 / dist;
  vec3 c = g.rgb;
  if ( dp >= 0.999999 ) {
    vec3 v = normalize( mat3( uCam ) * vec3( ( uv * 2.0 - 1.0 ) * uProj.xy, -1.0 ) );
    if ( uOutdoor > 0.5 ) {
      // smoke and the like: cut out as one flat puff with an outline
      c = backcloth( v, 2.0 * uProj.y / uRes.y );
      float puff = smoothstep( 0.14, 0.32, g.a );
      vec3 own = g.rgb / max( g.a, 0.01 );
      bool dyed = max( own.r, max( own.g, own.b ) ) - min( own.r, min( own.g, own.b ) ) > 0.25;
      c = mix( c, dyed ? min( own, 1.0 ) : uNight > 0.5 ? vec3( 0.52, 0.62, 0.70 ) : ${glsl(INKS.paper)}, puff );
      vec2 t = 1.3 * uS / uRes;
      float lo = 1.0, hi = 0.0;
      for ( int i = 0; i < 4; i++ ) {
        vec2 o = i < 2 ? vec2( i == 0 ? t.x : -t.x, 0.0 ) : vec2( 0.0, i == 2 ? t.y : -t.y );
        float a = smoothstep( 0.14, 0.32, texture2D( tColor, uv + o ).a );
        lo = min( lo, a ); hi = max( hi, a );
      }
      c = mix( c, LINE, ( hi - lo ) * step( dp, 1.0 ) );
    } else c = uSky;
  } else if ( uNight > 0.5 ) {
    vec3 dark = c * vec3( 0.40, 0.53, 0.66 ) + vec3( 0.03, 0.05, 0.08 );
    c = mix( dark, c, smoothstep( 0.62, 0.8, g.a ) );
  }
  float r = max( 0.75, uS * mix( 0.85, 1.35, 1.0 - smoothstep( 4.0, 40.0, dist ) ) );
  float edge = 0.0, seam = 0.0, darkest = 1.0;
  for ( int i = 0; i < 4; i++ ) {
    float an = float( i ) * 0.7854;
    vec2 dir = vec2( cos( an ), sin( an ) ) / uRes, o = dir * r;
    float hit = 0.0;
    for ( int k = 0; k < 3; k++ ) {
      vec2 p = dir * max( 0.5, r + ( float( k ) - 1.0 ) * 0.9 );
      float a = invZ( uv + p ), b = invZ( uv - p );
      hit += 0.3334 * smoothstep( 0.03, 0.14, abs( w0 * 2.0 - a - b ) / max( w0, max( a, b ) ) );
    }
    edge = max( edge, hit );
    vec3 ca = texture2D( tColor, uv + o * 0.8 ).rgb, cb = texture2D( tColor, uv - o * 0.8 ).rgb;
    vec3 dc = abs( ca - cb );
    vec3 fa = texture2D( tColor, uv + o * 2.6 ).rgb, fb = texture2D( tColor, uv - o * 2.6 ).rgb;
    darkest = min( darkest, min( min( ca.r + ca.g + ca.b, cb.r + cb.g + cb.b ), min( fa.r + fa.g + fa.b, fb.r + fb.g + fb.b ) ) );
    seam = max( seam, smoothstep( 0.1, 0.42, max( dc.r, max( dc.g, dc.b ) ) ) );
  }
  // beside drawn ink, such as lettering, a second line would only thicken it
  seam *= smoothstep( 0.6, 0.9, darkest ) * step( 0.02, abs( g.a - 0.9 ) ) * ( 1.0 - smoothstep( 18.0, 60.0, dist ) );
  edge *= 1.0 - 0.72 * smoothstep( 40.0, 190.0, dist );
  c = mix( c, LINE, max( edge, seam ) );
  gl_FragColor = vec4( c, 1.0 );
}`;

const PRINT = `
uniform sampler2D tPlate;
uniform vec2 uRes;
varying vec2 vUv;
const vec3 L = vec3( 0.3, 0.59, 0.11 );
void main() {
  vec2 t = 1.0 / uRes;
  vec3 m = texture2D( tPlate, vUv ).rgb;
  float l = dot( m, L );
  float a = dot( texture2D( tPlate, vUv + vec2( -t.x, t.y ) ).rgb, L ), b = dot( texture2D( tPlate, vUv + t ).rgb, L );
  float c = dot( texture2D( tPlate, vUv - t ).rgb, L ), d = dot( texture2D( tPlate, vUv + vec2( t.x, -t.y ) ).rgb, L );
  float lo = min( l, min( min( a, b ), min( c, d ) ) ), hi = max( l, max( max( a, b ), max( c, d ) ) );
  if ( hi - lo > 0.06 ) {
    vec2 dir = vec2( ( c + d ) - ( a + b ), ( a + c ) - ( b + d ) );
    dir = clamp( dir / ( min( abs( dir.x ), abs( dir.y ) ) + max( ( a + b + c + d ) * 0.03125, 0.0078 ) ), -6.0, 6.0 ) * t;
    vec3 n = 0.5 * ( texture2D( tPlate, vUv - dir / 6.0 ).rgb + texture2D( tPlate, vUv + dir / 6.0 ).rgb );
    vec3 w = 0.5 * n + 0.25 * ( texture2D( tPlate, vUv - dir * 0.5 ).rgb + texture2D( tPlate, vUv + dir * 0.5 ).rgb );
    float wl = dot( w, L );
    m = wl < lo || wl > hi ? n : w;
  }
  gl_FragColor = vec4( m, 1.0 );
}`;

const _d = new THREE.Vector3();

/** Smoke and ski tracks draw themselves with soft shading: make each a single ink. Returns true once both are found. */
function flattenEffects(scene: THREE.Scene): boolean {
  const flat = (o: THREE.Object3D | undefined, line: string) => {
    if (!o) return false;
    o.traverse((c) => {
      const m = (c as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (!m?.isShaderMaterial) return;
      m.fragmentShader = m.fragmentShader.replace(/}\s*$/, `${line}\n}`);
      m.needsUpdate = true;
    });
    return true;
  };
  const plumes = scene.getObjectByName("plumes"),
    tracks = scene.getObjectByName("snow-tracks");
  if (!plumes || !tracks) return false;
  flat(plumes, "gl_FragColor.rgb = vec3( 0.97 );");
  return flat(tracks, "gl_FragColor = vec4( vec3( d * depthW > 0.3 ? 0.42 : 0.5 ), 1.0 );");
}

export class StripScreen implements ArtScreen {
  private tidy = false;
  readonly rt: THREE.WebGLRenderTarget;
  private readonly plate = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly draw: THREE.ShaderMaterial;
  private readonly drawQuad: FullScreenQuad;
  private readonly printQuad: FullScreenQuad;

  constructor(
    private readonly sun: THREE.Vector3,
    samples = 4,
  ) {
    clearHaze();
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { samples, depthTexture: depth });
    const uRes = { value: new THREE.Vector2(1, 1) };
    this.draw = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: VS,
      fragmentShader: FS,
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: depth },
        uProj: { value: new THREE.Vector4() },
        uRes,
        uSlide: { value: new THREE.Vector2() },
        uCam: { value: new THREE.Matrix4() },
        uSky: { value: new THREE.Vector3() },
        uHill: { value: new THREE.Vector3() },
        uSun: { value: this.sun },
        uNight: { value: 0 },
        uOutdoor: { value: 1 },
        uS: { value: 1 },
      },
    });
    this.drawQuad = new FullScreenQuad(this.draw);
    this.printQuad = new FullScreenQuad(
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        vertexShader: VS,
        fragmentShader: PRINT,
        uniforms: { tPlate: { value: this.plate.texture }, uRes },
      }),
    );
  }

  setSize(w: number, h: number): void {
    this.rt.setSize(w, h);
    this.plate.setSize(w, h);
    (this.draw.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.draw.uniforms.uS.value = Math.max(0.6, h / 900);
  }

  render(renderer: THREE.WebGLRenderer, { scene, camera: view, night, outdoor }: ArtFrame): void {
    const camera = view as THREE.PerspectiveCamera;
    this.tidy ||= flattenEffects(scene);
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    const u = this.draw.uniforms;
    const P = camera.projectionMatrix.elements;
    (u.uProj.value as THREE.Vector4).set(1 / P[0], 1 / P[5], camera.near, camera.far);
    (u.uCam.value as THREE.Matrix4).copy(camera.matrixWorld);
    camera.getWorldDirection(_d);
    const focal = (u.uRes.value as THREE.Vector2).y * 0.5 * P[5];
    (u.uSlide.value as THREE.Vector2).set(Math.atan2(_d.x, -_d.z) * focal, Math.asin(_d.y) * focal);
    const dark = outdoor && night > 0.5;
    const cloth = backdrop(dark, outdoor);
    u.uSky.value = cloth.sky;
    u.uHill.value = cloth.hill;
    u.uNight.value = dark ? 1 : 0;
    u.uOutdoor.value = outdoor ? 1 : 0;
    renderer.setRenderTarget(this.plate);
    this.drawQuad.render(renderer);
    renderer.setRenderTarget(null);
    this.printQuad.render(renderer);
  }
}
