import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import type { ArtFrame, ArtScreen } from "../hooks";
import { printMenus } from "./menus";
import { INK_PASS } from "./page";
import { clearHaze } from "./patch";
import { SKY_INK } from "./sky";
import { stockAt } from "./stocks";

const FS = `
uniform sampler2D tColor, tDepth;
uniform vec4 uProj;
uniform vec2 uRes, uSlide, uLight;
uniform mat4 uCam;
uniform vec3 uCamPos;
uniform float uNight, uOutdoor, uTime, uS;
varying vec2 vUv;
vec2 gUv;

float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float viewZ( float d ) { return ( uProj.z * uProj.w ) / ( ( uProj.w - uProj.z ) * d - uProj.w ); }
vec2 texel( vec2 uv ) { return ( floor( uv * uRes ) + 0.5 ) / uRes; }
float invZ( vec2 uv ) { return -1.0 / viewZ( texture2D( tDepth, texel( uv ) ).r ); }

// a brush running out of ink: long streaks along x, solid at 1, bare at 0
float dry( vec2 p, float cov ) {
  if ( cov <= 0.0 ) return 0.0;
  if ( cov >= 1.0 ) return 1.0;
  float n = 0.62 * vn( vec2( p.x * 0.006, p.y * 0.21 ) ) + 0.38 * vn( vec2( p.x * 0.03 + 7.0, p.y * 0.55 ) );
  return smoothstep( -0.05, 0.05, n - 0.78 + 0.6 * cov );
}

${SKY_INK}

// short pen strokes for the half shade, pulled in bundles that never quite line up
float strokes( vec2 pg, float cov ) {
  vec2 q = mat2( 0.82, 0.57, -0.57, 0.82 ) * pg;
  float row = floor( q.x / 34.0 + 0.35 * vn( q * 0.02 ) );
  float tilt = ( hash( vec2( row, 4.0 ) ) - 0.5 ) * 0.4;
  float y = q.y / 6.2 + tilt * q.x / 6.2 + 0.6 * vn( q * 0.03 ) + hash( vec2( row, 1.0 ) );
  float k = abs( fract( y ) - 0.5 ) * 2.0;
  float along = fract( q.x / 34.0 + 0.35 * vn( q * 0.02 ) );
  float len = hash( vec2( floor( y ), row ) );
  float w = cov * smoothstep( 0.0, 0.12, along ) * smoothstep( 1.02 - 0.3 * len, 0.6 - 0.3 * len, along );
  return smoothstep( w + 0.12, w - 0.12, k ) * step( 0.05, w );
}

vec3 at( vec2 uv ) {
  vec2 c = texel( uv );
  return vec3( ( c * 2.0 - 1.0 ) * uProj.xy, -1.0 ) * -viewZ( texture2D( tDepth, c ).r );
}
float upFacing( vec2 uv ) {
  vec2 t = 2.0 / uRes;
  vec3 p = at( uv ), a = at( uv + vec2( t.x, 0 ) ) - p, b = p - at( uv - vec2( t.x, 0 ) ), c = at( uv + vec2( 0, t.y ) ) - p, d = p - at( uv - vec2( 0, t.y ) );
  vec3 n = cross( abs( a.z ) < abs( b.z ) ? a : b, abs( c.z ) < abs( d.z ) ? c : d );
  return step( 0.6, abs( ( mat3( uCam ) * n ).y ) / max( length( n ), 1e-9 ) );
}

float lightAt( vec2 uv ) {
  float a = texture2D( tColor, uv ).a;
  return a < 0.35 ? 1.0 : ( a - 0.4 ) / 0.6;
}
// how much the surface turns through the light: a flat wall gives 0, also right beside its own edge
float turning( float L ) {
  vec2 o = 10.0 * uS / uRes;
  float x = min( abs( L - lightAt( gUv + vec2( o.x, 0 ) ) ), abs( L - lightAt( gUv - vec2( o.x, 0 ) ) ) );
  float y = min( abs( L - lightAt( gUv + vec2( 0, o.y ) ) ), abs( L - lightAt( gUv - vec2( 0, o.y ) ) ) );
  return smoothstep( 0.007, 0.03, max( x, y ) );
}

vec2 shape( vec4 g, float dist, vec2 pg, float flat_ ) {
  // a material that draws its own ink writes this alpha; green is paper, and glass over it must not leave a grey
  if ( abs( g.a - 0.35 ) < 0.012 ) return vec2( 1.0 - smoothstep( 0.35, 0.65, g.g ), 1.0 );
  // the same under a headlight or by a fire: its shade goes and its marks, in blue, stay
  if ( g.a > 0.03 && g.a < 0.3 && g.r > 0.995 && g.b < 0.9 ) {
    float lit = smoothstep( 0.0, 0.32, 1.0 - g.a / 0.3 );
    return vec2( max( step( 0.5, g.b ), ( 1.0 - g.g ) * step( lit, 0.2 + 0.7 * vn( pg * 0.08 ) ) ), 1.0 );
  }
  vec3 a = sqrt( clamp( g.rgb, 0.0, 1.0 ) );
  float lum = dot( a, vec3( 0.32, 0.53, 0.15 ) );
  float lamp = g.a < 0.35 ? clamp( 1.0 - g.a / 0.3, 0.0, 1.0 ) : 0.0;
  float L = g.a < 0.35 ? 1.0 : ( g.a - 0.4 ) / 0.6;
  float mx = max( a.r, max( a.g, a.b ) ), mn = min( a.r, min( a.g, a.b ) );
  if ( mx > 0.985 && a.r > 0.985 && mx - mn > 0.3 ) return vec2( 0.0, 1.0 );
  if ( lamp > 0.98 && lum > 0.4 ) return vec2( 0.0, 1.0 );
  // a darker thing needs more light before the paper shows: black cloth never gets there, wood and paint keep a lit side
  float need = mix( 1.1, 0.27, smoothstep( 0.14, 0.6, lum ) );
  // the brush wanders where the light turns; on a flat wall that sits right at the limit it would only leave specks
  float turn = abs( L - need ) < 0.045 ? turning( L ) : 1.0;
  float edge = L + 0.05 * turn * ( vn( pg * 0.12 ) - 0.5 );
  float body = 1.0 - smoothstep( 0.17, 0.18, lum );
  float snow = step( 0.7, lum ) * step( mx - mn, 0.22 );
  float soft = mix( 0.002, 0.015, turn );
  float shade = 1.0 - smoothstep( need - soft, need + soft, edge );
  if ( snow > 0.5 && flat_ > 0.5 && uOutdoor > 0.5 && g.a >= 0.35 ) {
    // a cast shadow is solid; a slope turned away from the sun gets the dry brush
    float solid = 1.0 - smoothstep( 0.05, 0.08, L );
    shade = max( solid, uNight > 0.5 ? 0.0 : dry( mat2( 0.985, -0.17, 0.17, 0.985 ) * pg, 0.6 * smoothstep( 0.42, 0.12, L ) ) );
  }
  if ( uNight > 0.5 && uOutdoor > 0.5 ) {
    float lit = smoothstep( 0.0, 0.32, lamp );
    if ( snow > 0.5 && flat_ > 0.5 ) return vec2( lit > 0.98 ? 0.0 : dry( pg, ( 0.5 + 0.35 * shade ) * ( 1.0 - 0.5 * smoothstep( 40.0, 160.0, dist ) ) * ( 1.0 - lit ) ), 1.0 );
    return vec2( max( body, lit > 0.05 ? 0.0 : shade ), 0.0 );
  }
  float half_ = ( 1.0 - smoothstep( need + 0.15, need + 0.19, L ) ) * ( 1.0 - snow );
  float pen = dist < 70.0 && half_ > 0.0 ? strokes( pg, 0.42 * half_ ) : 0.0;
  float haze = smoothstep( 120.0, 500.0, dist ) * uOutdoor;
  return vec2( max( max( body * step( haze, 0.9 ), pen ), shade * step( haze, 0.4 ) ), snow );
}

// is the thing behind this edge black too? only then does the edge need a pale line to show
float darkAt( vec2 uv ) {
  if ( texture2D( tDepth, texel( uv ) ).r >= 0.999999 ) return uNight;
  vec4 g = texture2D( tColor, uv );
  float lum = dot( sqrt( clamp( g.rgb, 0.0, 1.0 ) ), vec3( 0.32, 0.53, 0.15 ) );
  float need = mix( 1.1, 0.27, smoothstep( 0.14, 0.6, lum ) );
  return g.a < 0.35 ? 0.0 : step( ( g.a - 0.4 ) / 0.6, need );
}

// contour weight follows the light: nothing on the lit side, a loaded brush on the far side
vec3 contour( float w0, float dist ) {
  float near = 1.0 - smoothstep( 3.0, 60.0, dist );
  float wob = 0.75 + 0.6 * vn( vUv * uRes / uS * 0.03 );
  float r = max( 1.1, uS * wob * mix( 1.0, 4.2, near ) );
  float heavy = 0.0, thin = 0.0, lit = 0.0;
  for ( int i = 0; i < 8; i++ ) {
    float an = float( i ) * 0.7854 + 0.3;
    vec2 dir = vec2( cos( an ), sin( an ) );
    for ( int k = 0; k < 2; k++ ) {
      float rr = k == 0 ? r : max( 1.0, r * 0.45 );
      vec2 o = dir * rr / uRes;
      float a = invZ( gUv + o ), b = invZ( gUv - o );
      float bend = ( w0 * 2.0 - a - b ) / max( w0, max( a, b ) );
      float gap = smoothstep( 0.03, 0.09, bend ) * step( a, b );
      float side = dot( dir, -uLight );
      heavy += gap * smoothstep( -0.1, 0.7, side );
      if ( k == 1 ) { thin += gap; if ( gap > 0.0 && side < -0.1 ) lit += gap * smoothstep( 0.1, 0.6, -side ) * darkAt( gUv + o * 2.0 ); }
    }
  }
  float fade = 1.0 - 0.8 * smoothstep( 60.0, 300.0, dist ), small = 1.0 - smoothstep( 35.0, 130.0, dist );
  return vec3( smoothstep( 0.4, 2.0, heavy ) * fade, smoothstep( 0.4, 1.6, thin ) * small, smoothstep( 0.4, 1.6, lit ) * fade );
}

float detail( float dist ) {
  vec2 t = max( 1.0, uS * 1.1 ) / uRes;
  vec3 a = sqrt( texture2D( tColor, gUv + vec2( t.x, 0 ) ).rgb ), b = sqrt( texture2D( tColor, gUv - vec2( t.x, 0 ) ).rgb );
  vec3 c = sqrt( texture2D( tColor, gUv + vec2( 0, t.y ) ).rgb ), d = sqrt( texture2D( tColor, gUv - vec2( 0, t.y ) ).rgb );
  vec3 g = abs( a - b ) + abs( c - d );
  return smoothstep( 0.2, 0.4, max( g.r, max( g.g, g.b ) ) ) * ( 1.0 - smoothstep( 12.0, 42.0, dist ) );
}

// two sizes of tremor: the slow drift of an arm and the quick one of a cold hand
vec2 hand( vec2 pg ) {
  vec2 slow = vec2( vn( pg * 0.011 ), vn( pg * 0.011 + 31.0 ) ) - 0.5;
  vec2 fast = vec2( vn( pg * 0.06 + 9.0 ), vn( pg * 0.06 + 53.0 ) ) - 0.5;
  return ( slow * 8.0 + fast * 2.6 ) * uS / uRes;
}

void main() {
  vec2 pg = ( vUv * uRes + uSlide ) / uS;
  gUv = vUv + hand( pg );
  float dp = texture2D( tDepth, texel( gUv ) ).r;
  vec3 v = vec3( ( gUv * 2.0 - 1.0 ) * uProj.xy, -1.0 );
  float dist = -viewZ( dp ), w0 = 1.0 / dist;
  float px = 2.0 * uProj.y / uRes.y * uS;
  bool sky = dp >= 0.999999 && uOutdoor > 0.5;
  float ink;
  if ( sky ) ink = skyInk( normalize( mat3( uCam ) * v ), px );
  else {
    float flat_ = upFacing( gUv );
    vec4 g = texture2D( tColor, gUv );
    vec2 s = shape( g, dist, pg, flat_ );
    ink = s.x;
    vec3 l = contour( w0, dist );
    float hair = l.y * step( 0.34, vn( pg * 0.05 + 40.0 ) );
    float cut = max( l.z, 0.9 * detail( dist ) * step( s.y, 0.5 ) );
    ink = mix( ink, 1.0, max( l.x, hair * ( 1.0 - s.x ) ) );
    // full light on pure black is a line somebody already drew: cutting it would leave two hollow ones
    float drawn = step( 0.99, g.a ) * step( max( g.r, max( g.g, g.b ) ), 0.02 );
    ink = mix( ink, 1.0 - s.x, max( cut * s.x * ( 1.0 - drawn ), cut * ( 1.0 - s.x ) * step( s.y, 0.5 ) * ( 1.0 - l.z ) ) );
  }
  gl_FragColor = vec4( ink, 0.0, 0.0, 1.0 );
}`;

// Prints the plate: finds the direction of each ink edge and blends along it, so edges do not crawl in steps.
const PRINT = `
uniform sampler2D tInk;
uniform vec2 uRes;
uniform vec3 uPaper, uInk;
varying vec2 vUv;
void main() {
  vec2 t = 1.0 / uRes;
  float m = texture2D( tInk, vUv ).r;
  float a = texture2D( tInk, vUv + vec2( -t.x, t.y ) ).r, b = texture2D( tInk, vUv + t ).r;
  float c = texture2D( tInk, vUv - t ).r, d = texture2D( tInk, vUv + vec2( t.x, -t.y ) ).r;
  float lo = min( m, min( min( a, b ), min( c, d ) ) ), hi = max( m, max( max( a, b ), max( c, d ) ) );
  if ( hi - lo > 0.06 ) {
    vec2 dir = vec2( ( c + d ) - ( a + b ), ( a + c ) - ( b + d ) );
    dir = clamp( dir / ( min( abs( dir.x ), abs( dir.y ) ) + max( ( a + b + c + d ) * 0.03125, 0.0078 ) ), -6.0, 6.0 ) * t;
    float n = 0.5 * ( texture2D( tInk, vUv - dir / 6.0 ).r + texture2D( tInk, vUv + dir / 6.0 ).r );
    float w = 0.5 * n + 0.25 * ( texture2D( tInk, vUv - dir * 0.5 ).r + texture2D( tInk, vUv + dir * 0.5 ).r );
    m = w < lo || w > hi ? n : w;
  }
  gl_FragColor = vec4( mix( uPaper, uInk, m ), 1.0 );
}`;

const _d = new THREE.Vector3();

export class MangaScreen implements ArtScreen {
  readonly rt: THREE.WebGLRenderTarget;
  readonly mat: THREE.ShaderMaterial;
  private plate = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, depthBuffer: false });
  private print: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  private printQuad: FullScreenQuad;

  constructor() {
    clearHaze();
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { depthTexture: depth });
    this.mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
      fragmentShader: FS,
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: depth },
        uProj: { value: new THREE.Vector4() },
        uRes: { value: new THREE.Vector2(1, 1) },
        uSlide: { value: new THREE.Vector2() },
        uCam: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
        uLight: { value: new THREE.Vector2(-0.7, 0.7) },
        uNight: { value: 0 },
        uOutdoor: { value: 1 },
        uTime: { value: 0 },
        uS: { value: 1 },
      },
    });
    this.print = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: this.mat.vertexShader,
      fragmentShader: PRINT,
      uniforms: {
        tInk: { value: this.plate.texture },
        uRes: this.mat.uniforms.uRes,
        uPaper: { value: stockAt(0, false).paper },
        uInk: { value: stockAt(0, false).ink },
      },
    });
    this.quad = new FullScreenQuad(this.mat);
    this.printQuad = new FullScreenQuad(this.print);
  }

  setSize(w: number, h: number, samples: number): void {
    if (samples !== this.rt.samples) {
      this.rt.dispose();
      this.rt.samples = samples;
    }
    this.rt.setSize(w, h);
    this.plate.setSize(w, h);
    (this.mat.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.mat.uniforms.uS.value = Math.max(0.6, h / 900);
  }

  render(renderer: THREE.WebGLRenderer, { scene, camera: view, night, outdoor, time, lightSteps }: ArtFrame): void {
    const camera = view as THREE.PerspectiveCamera;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    lightSteps[3] = INK_PASS.value = 1;
    renderer.render(scene, camera);
    lightSteps[3] = INK_PASS.value = 0;
    const u = this.mat.uniforms;
    const P = camera.projectionMatrix.elements;
    const res = u.uRes.value as THREE.Vector2;
    (u.uProj.value as THREE.Vector4).set(1 / P[0], 1 / P[5], camera.near, camera.far);
    (u.uCam.value as THREE.Matrix4).copy(camera.matrixWorld);
    (u.uCamPos.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(_d);
    // the brush streaks turn with the camera, so panning does not slide the world under a fixed grid
    const focal = res.y * 0.5 * P[5];
    (u.uSlide.value as THREE.Vector2).set(Math.atan2(_d.x, -_d.z) * focal, Math.asin(_d.y) * focal);
    const stock = stockAt(night, outdoor);
    this.print.uniforms.uPaper.value = stock.paper;
    this.print.uniforms.uInk.value = stock.ink;
    printMenus(stock);
    u.uNight.value = outdoor && night > 0.5 ? 1 : 0;
    u.uOutdoor.value = outdoor ? 1 : 0;
    u.uTime.value = time;
    renderer.setRenderTarget(this.plate);
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
    this.printQuad.render(renderer);
  }
}
