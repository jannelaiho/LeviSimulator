import * as THREE from "three";
import { weather } from "../weather";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

const FS = `
uniform sampler2D tColor, tDepth;
uniform vec4 uProj;
uniform vec2 uRes;
uniform mat4 uCam;
uniform vec3 uCamPos, uSun, uWax;
uniform float uNight, uOutdoor, uTime, uS, uDebug;
varying vec2 vUv;

float viewZ( float d ) { return ( uProj.z * uProj.w ) / ( ( uProj.w - uProj.z ) * d - uProj.w ); }
vec2 texel( vec2 uv ) { return ( floor( uv * uRes ) + 0.5 ) / uRes; }
float distAt( vec2 uv ) { return -viewZ( texture2D( tDepth, texel( uv ) ).r ); }

// Two plates, wax and black, on bare white tin. DEEP is wax under a black screen, TINT is a wax screen on white.
#define BLACK 0
#define TIN 1
#define TINT 2
#define WAX 3
#define DEEP 4

float fell( float a, float s, float cap ) {
  float h = 0.5 + 0.5 * ( 0.55 * sin( a * 3.0 + s ) + 0.3 * sin( a * 5.0 + s * 2.3 ) + 0.15 * sin( a * 11.0 + s * 4.1 ) );
  return min( h * 1.5, cap + 0.12 * h ); // ice-worn fells: long flanks, tops planed flat
}

int sky( vec3 d ) {
  float az = atan( d.x, d.z );
  int ink = WAX;
  if ( uNight > 0.5 ) {
    ink = BLACK;
    float a = atan( d.x, -d.z );
    float t = uTime * 0.01;
    float e0 = 0.3 + 0.16 * sin( a * 0.9 + 0.6 + t ) - 0.12 * a;
    float w = 0.1 + 0.05 * sin( a * 1.7 + 1.0 - t );
    float el = asin( clamp( d.y, -1.0, 1.0 ) );
    if ( el > e0 && el < e0 + w ) ink = WAX;
    if ( el > e0 + w && el < e0 + w * 2.2 ) ink = DEEP;
  } else {
    vec3 s = normalize( vec3( uSun.x, 0.16 * length( uSun.xz ), uSun.z ) );
    if ( acos( clamp( dot( d, s ), -1.0, 1.0 ) ) < 0.075 ) ink = TIN;
  }
  for ( int i = 0; i < 2; i++ ) {
    float fi = float( i );
    float top = ( 0.13 - 0.06 * fi ) * fell( az + fi * 0.7, 1.7 + fi * 3.9, 0.72 );
    if ( d.y > top ) continue;
    bool sunny = dot( normalize( d.xz ), normalize( uSun.xz ) ) < 0.0 && d.y > top * 0.55;
    if ( uNight > 0.5 ) ink = i == 0 ? DEEP : BLACK;
    else ink = i == 1 ? BLACK : sunny ? TIN : DEEP;
  }
  return ink;
}

int inkAt( vec2 uv ) {
  float dp = texture2D( tDepth, texel( uv ) ).r;
  if ( dp >= 0.999999 && uOutdoor > 0.5 ) return sky( normalize( mat3( uCam ) * vec3( ( uv * 2.0 - 1.0 ) * uProj.xy, -1.0 ) ) );
  float dist = -viewZ( dp );
  vec4 c = texture2D( tColor, uv );
  vec3 a = sqrt( clamp( c.rgb, 0.0, 1.0 ) );
  float mx = max( a.r, max( a.g, a.b ) ), mn = min( a.r, min( a.g, a.b ) );
  float sat = ( mx - mn ) / max( mx, 1e-3 );
  float lum = dot( a, vec3( 0.3, 0.55, 0.15 ) );
  if ( a.g > 0.78 && a.g > a.r && a.b < a.r * 0.62 && a.r > 0.6 ) return WAX;
  bool bib = a.b > 0.9 && a.r < 0.45;
  if ( bib && uNight > 0.5 ) return TIN;
  float lamp = c.a < 0.35 ? clamp( 1.0 - c.a / 0.3, 0.0, 1.0 ) : 0.0;
  float L = c.a < 0.35 ? 1.0 : ( c.a - 0.4 ) / 0.6;
  bool warm = a.r > a.b * 1.25;
  if ( lamp > 0.97 && warm && mx > 0.5 ) return TIN;
  if ( mx > 0.95 && warm && sat > 0.4 && a.g > a.b ) return TIN;
  int unlit = dist > 190.0 ? DEEP : BLACK;
  if ( uNight > 0.5 && uOutdoor > 0.5 ) {
    if ( lum > 0.6 ) return lamp > 0.4 ? TIN : lamp > 0.09 ? WAX : L > 0.2 ? DEEP : BLACK;
    if ( lum > 0.36 ) return lamp > 0.09 ? WAX : L > 0.3 && dist < 40.0 ? DEEP : BLACK;
    return BLACK;
  }
  if ( lum > 0.66 || bib ) return L > 0.17 ? TIN : WAX;
  if ( lum > 0.36 ) return L > 0.24 ? TINT : DEEP;
  return unlit;
}

float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float noise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + 1.0 ), f.x ), f.y );
}
float dots( vec2 p, float angle, float cover ) {
  float c = cos( angle ), s = sin( angle );
  vec2 q = fract( mat2( c, s, -s, c ) * p / 6.5 ) - 0.5;
  float r = sqrt( cover / 3.14159 );
  return smoothstep( r + 0.09, r - 0.09, length( q ) );
}

void main() {
  vec2 px = uS / uRes;
  vec2 p = gl_FragCoord.xy / uS;
  int key = inkAt( vUv );
  float d0 = distAt( vUv );
  // black in front of black: the edge that faces the light is left without black
  if ( key == BLACK && d0 < 130.0 && uOutdoor > 0.5 ) {
    vec2 l = ( vec4( uSun, 0.0 ) * uCam ).xy;
    l = normalize( vec2( l.x, max( l.y, 0.0 ) + 0.5 * length( uSun ) ) );
    float w = mix( 4.2, 1.5, smoothstep( 4.0, 60.0, d0 ) );
    if ( distAt( vUv + l * w * px ) > d0 * 1.05 + 0.25 ) key = WAX;
  }
  // ink is knocked out round whatever stands close, so wax can stand in front of wax
  bool gap = false;
  if ( uOutdoor > 0.5 ) for ( int i = 0; i < 8; i++ ) {
    float a = float( i ) * 0.7854;
    float n = distAt( vUv + vec2( cos( a ), sin( a ) ) * 3.6 * px );
    if ( n < 13.0 && n < d0 * 0.82 - 0.3 ) gap = true;
  }
  int plate = inkAt( vUv + vec2( -3.2, 2.1 ) * px );
  float wax = plate == WAX || plate == DEEP ? 1.0 : plate == TINT ? dots( p, 0.26, 0.34 ) : 0.0;
  if ( plate == BLACK && key != BLACK && key != TIN ) wax = key == TINT ? 0.34 : 0.0;
  float black = key == BLACK ? 1.0 : key == DEEP ? dots( p, 0.79, 0.42 ) : 0.0;
  if ( gap ) wax = black = 0.0;
  // a roller leaves long faint streaks in a solid, and a few pinholes
  float solid = 0.93 + 0.07 * noise( vec2( p.x * 0.006, p.y * 0.3 ) );
  solid -= 0.5 * step( 0.9965, hash( floor( p / 1.6 ) ) );
  vec3 tin = vec3( 0.945, 0.955, 0.95 );
  vec3 c = tin * mix( vec3( 1.0 ), uWax, wax * solid );
  c = mix( c, c * vec3( 0.09, 0.085, 0.09 ) + vec3( 0.03, 0.027, 0.03 ), black * ( 0.9 + 0.1 * solid ) );
  if ( uDebug > 0.5 ) { vec4 r = texture2D( tColor, vUv ); c = uDebug < 1.5 ? sqrt( r.rgb ) : vec3( r.a ); }
  gl_FragColor = vec4( c, 1.0 );
}`;

const ink = (hex: number) => new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
/** Grip wax is sold by temperature, and the colour of the tin is the temperature: green is the coldest. */
const TINS: [above: number, wax: THREE.Vector3][] = [
  [1, ink(0xf6c800)],
  [-3, ink(0xd62a1e)],
  [-12, ink(0x1257c0)],
  [-Infinity, ink(0x00804a)],
];
const forced = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("temp");
const waxFor = (t: number) => {
  for (const [above, wax] of TINS) if (t > above) return wax;
  return TINS[TINS.length - 1][1];
};

export class PrintPass {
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
        uCam: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uWax: { value: TINS[3][1] },
        uNight: { value: 0 },
        uOutdoor: { value: 1 },
        uTime: { value: 0 },
        uS: { value: 1 },
        uDebug: { value: 0 },
      },
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  setSize(w: number, h: number): void {
    this.rt.setSize(w, h);
    (this.mat.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.mat.uniforms.uS.value = Math.max(0.6, h / 900);
  }

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sun: THREE.Vector3,
    night: number,
    outdoor: boolean,
    time: number,
  ): void {
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, camera);
    const u = this.mat.uniforms;
    const P = camera.projectionMatrix.elements;
    (u.uProj.value as THREE.Vector4).set(1 / P[0], 1 / P[5], camera.near, camera.far);
    (u.uCam.value as THREE.Matrix4).copy(camera.matrixWorld);
    (u.uCamPos.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
    (u.uSun.value as THREE.Vector3).copy(sun);
    const dark = outdoor && night > 0.95;
    u.uWax.value = waxFor(forced === null ? (weather.tempC ?? -15) : Number(forced));
    u.uNight.value = dark ? 1 : 0;
    u.uOutdoor.value = outdoor ? 1 : 0;
    u.uTime.value = time;
    renderer.setRenderTarget(null);
    this.quad.render(renderer);
  }
}
