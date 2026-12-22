import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { PAGE } from "./mode";

const FS = `
uniform sampler2D tColor, tDepth;
uniform vec4 uProj;
uniform vec2 uRes, uSlide, uLight;
uniform mat4 uCam;
uniform vec3 uCamPos, uPaper, uInk;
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

float ripple( float a, float s ) { return 0.5 * sin( a * 3.0 + s ) + 0.3 * sin( a * 7.0 + s * 2.3 ) + 0.2 * sin( a * 15.0 + s * 4.1 ); }

// Levi: one broad bald hump, forest up to the tree line, pistes cut straight down through it
float hill( vec3 d, float az, float px, float sky ) {
  float el = d.y;
  float farTop = 0.03 + 0.012 * ripple( az, 2.0 );
  if ( abs( el - farTop ) < px * 1.1 && sin( az * 31.0 ) > -0.7 ) sky = 1.0 - uNight;
  else if ( el < farTop ) sky = 0.0;
  float x = az - 0.95;
  x = mod( x + 3.14159, 6.28318 ) - 3.14159;
  float hump = 0.135 * exp( -pow( abs( x ) / 0.85, 2.6 ) );
  float x2 = mod( az + 2.0 + 3.14159, 6.28318 ) - 3.14159;
  hump = max( hump, 0.075 * exp( -pow( abs( x2 ) / 0.7, 2.4 ) ) ) + 0.003 * ripple( az * 2.0, 1.0 ) * smoothstep( 0.004, 0.03, hump );
  if ( el > hump ) return sky;
  float tree = hump * 0.74 + 0.006 * vn( vec2( az * 160.0, 1.0 ) ) + 0.012 * ripple( az * 3.0, 5.0 );
  if ( el > tree ) return hump - el < px * 1.6 ? 1.0 - uNight : 0.0;
  float ink = 1.0;
  for ( int i = 0; i < 9; i++ ) {
    float fi = float( i );
    float c = 0.95 + ( fi - 4.0 ) * 0.17 + 0.05 * sin( fi * 9.0 ) + ( tree - el ) * 1.7 * sin( fi * 4.7 );
    float w = 0.008 + 0.012 * hash( vec2( fi, 2.0 ) ) + ( tree - el ) * 0.09;
    float e = abs( mod( az - c + 3.14159, 6.28318 ) - 3.14159 ) - w + 0.004 * vn( vec2( el * 500.0, fi ) );
    if ( e < 0.0 ) ink = 0.0;
  }
  return ink;
}

float skyInk( vec3 d, float px ) {
  float el = asin( clamp( d.y, -1.0, 1.0 ) ), az = atan( d.x, -d.z );
  vec2 q = vec2( az, el ) * uRes.y / ( 2.0 * uProj.y ) / uS;
  float ink;
  if ( uNight > 0.5 ) {
    ink = 1.0;
    vec2 sp = d.xz / ( d.y + 0.4 ) * 13.0, c = floor( sp ), f = fract( sp ) - 0.5;
    float h = hash( c + 7.1 );
    f -= ( vec2( hash( c + 1.3 ), hash( c + 5.9 ) ) - 0.5 ) * 0.7;
    if ( h > 0.74 && el > 0.13 && length( f ) < 0.018 + 0.03 * h * h * h ) ink = 0.0;
    // the aurora is two pulls of a wide, nearly dry brush
    for ( int i = 0; i < 2; i++ ) {
      float fi = float( i ), t = uTime * 0.02 + fi * 2.3;
      float a = az - 0.1 + fi * 0.5;
      float mid = 0.52 + fi * 0.26 + 0.17 * sin( a * 1.5 + t ) + 0.06 * sin( a * 4.2 - t );
      float half_ = ( 0.13 - 0.04 * fi ) * ( 0.75 + 0.35 * sin( a * 2.1 + 1.0 + fi ) );
      float v = ( el - mid ) / half_;
      if ( abs( v ) > 1.0 ) continue;
      float run = smoothstep( -1.7, -1.35, a ) * smoothstep( 1.9, 0.2, a );
      float bristle = 0.65 * vn( vec2( a * 1.6 + fi * 9.0, v * 24.0 ) ) + 0.35 * vn( vec2( a * 9.0, v * 61.0 + 3.0 ) );
      if ( bristle < 0.12 + 0.66 * run * ( 1.0 - 0.45 * v * v ) ) ink = 0.0;
    }
  } else {
    ink = dry( q * vec2( 1.0, 0.75 ), 0.44 * smoothstep( 0.3, 0.95, el ) );
  }
  return hill( d, az, px, ink );
}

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

vec2 shape( vec4 g, float dist, vec2 pg, float flat_ ) {
  vec3 a = sqrt( clamp( g.rgb, 0.0, 1.0 ) );
  float lum = dot( a, vec3( 0.32, 0.53, 0.15 ) );
  float lamp = g.a < 0.35 ? clamp( 1.0 - g.a / 0.3, 0.0, 1.0 ) : 0.0;
  float L = g.a < 0.35 ? 1.0 : ( g.a - 0.4 ) / 0.6;
  float mx = max( a.r, max( a.g, a.b ) ), mn = min( a.r, min( a.g, a.b ) );
  if ( mx > 0.985 && a.r > 0.985 && mx - mn > 0.3 ) return vec2( 0.0, 1.0 );
  if ( lamp > 0.98 && lum > 0.4 ) return vec2( 0.0, 1.0 );
  // a darker thing needs more light before the paper shows: black cloth never gets there, wood and paint keep a lit side
  float need = mix( 1.1, 0.27, smoothstep( 0.14, 0.6, lum ) );
  float edge = L + 0.05 * ( vn( pg * 0.12 ) - 0.5 );
  float body = 1.0 - smoothstep( 0.17, 0.18, lum );
  float snow = step( 0.7, lum ) * step( mx - mn, 0.22 );
  float shade = 1.0 - smoothstep( need - 0.015, need + 0.015, edge );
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
  float pen = dist < 140.0 && half_ > 0.0 ? strokes( pg, 0.42 * half_ ) : 0.0;
  float haze = smoothstep( 120.0, 500.0, dist ) * uOutdoor;
  return vec2( max( max( body * step( haze, 0.9 ), pen ), shade * step( haze, 0.4 ) ), snow );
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
      if ( k == 1 ) { thin += gap; lit += gap * smoothstep( 0.1, 0.6, -side ); }
    }
  }
  float fade = 1.0 - 0.8 * smoothstep( 70.0, 380.0, dist );
  return vec3( smoothstep( 0.4, 2.0, heavy ), smoothstep( 0.4, 1.6, thin ), smoothstep( 0.4, 1.6, lit ) ) * fade;
}

float detail( float dist ) {
  vec2 t = max( 1.0, uS * 1.1 ) / uRes;
  vec3 a = sqrt( texture2D( tColor, gUv + vec2( t.x, 0 ) ).rgb ), b = sqrt( texture2D( tColor, gUv - vec2( t.x, 0 ) ).rgb );
  vec3 c = sqrt( texture2D( tColor, gUv + vec2( 0, t.y ) ).rgb ), d = sqrt( texture2D( tColor, gUv - vec2( 0, t.y ) ).rgb );
  vec3 g = abs( a - b ) + abs( c - d );
  return smoothstep( 0.2, 0.4, max( g.r, max( g.g, g.b ) ) ) * ( 1.0 - smoothstep( 18.0, 75.0, dist ) );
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
    vec2 s = shape( texture2D( tColor, gUv ), dist, pg, flat_ );
    ink = s.x;
    vec3 l = contour( w0, dist );
    float hair = l.y * step( 0.34, vn( pg * 0.05 + 40.0 ) );
    float cut = max( l.z, 0.9 * detail( dist ) * step( s.y, 0.5 ) );
    ink = mix( ink, 1.0, max( l.x, hair * ( 1.0 - s.x ) ) );
    ink = mix( ink, 1.0 - s.x, max( cut * s.x, cut * ( 1.0 - s.x ) * step( s.y, 0.5 ) * ( 1.0 - l.z ) ) );
  }
  gl_FragColor = vec4( mix( uPaper, uInk, ink ), 1.0 );
}`;

const rgb = (hex: number) => new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
interface Stock {
  until: number;
  paper: THREE.Vector3;
  ink: THREE.Vector3;
}
const NIGHT_STOCK: Stock = { until: 24, paper: rgb(0xe9b93a), ink: rgb(0x10161f) };
const STOCKS: Stock[] = [
  { until: 10.2, paper: rgb(0xd3cfc2), ink: rgb(0x2b1a16) },
  { until: 13.5, paper: rgb(0xb9c7a4), ink: rgb(0x13241f) },
  { until: 24, paper: rgb(0xd98a72), ink: rgb(0x1c1430) },
];
const INDOOR: Stock = { until: 24, paper: rgb(0xd3cfc2), ink: rgb(0x2b1a16) };

const _d = new THREE.Vector3();

export class MangaPass {
  readonly rt: THREE.WebGLRenderTarget;
  readonly mat: THREE.ShaderMaterial;
  private quad: FullScreenQuad;

  constructor(samples: number) {
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { samples, depthTexture: depth });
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
        uPaper: { value: INDOOR.paper },
        uInk: { value: INDOOR.ink },
        uNight: { value: 0 },
        uOutdoor: { value: 1 },
        uTime: { value: 0 },
        uS: { value: 1 },
      },
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  setSize(w: number, h: number): void {
    this.rt.setSize(w, h);
    (this.mat.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.mat.uniforms.uS.value = Math.max(0.6, h / 900);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, night: number, outdoor: boolean, time: number): void {
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, camera);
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
    const stock = !outdoor ? INDOOR : night > 0.5 ? NIGHT_STOCK : STOCKS.find((q) => PAGE.hour < q.until)!;
    u.uPaper.value = stock.paper;
    u.uInk.value = stock.ink;
    u.uNight.value = outdoor && night > 0.5 ? 1 : 0;
    u.uOutdoor.value = outdoor ? 1 : 0;
    u.uTime.value = time;
    renderer.setRenderTarget(null);
    this.quad.render(renderer);
  }
}
