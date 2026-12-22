import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

const FS = `
uniform sampler2D tColor, tDepth;
uniform vec4 uProj;
uniform vec2 uRes;
uniform mat4 uCam;
uniform vec3 uCamPos, uSun, uPaper, uTint, uRed, uOchre, uKey, uMint;
uniform float uNight, uOutdoor, uTime, uS, uDebug;
varying vec2 vUv;

float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float viewZ( float d ) { return ( uProj.z * uProj.w ) / ( ( uProj.w - uProj.z ) * d - uProj.w ); }
vec2 texel( vec2 uv ) { return ( floor( uv * uRes ) + 0.5 ) / uRes; }
vec3 viewPosAt( vec2 uv ) { vec2 c = texel( uv ); return vec3( ( c * 2.0 - 1.0 ) * uProj.xy, -1.0 ) * -viewZ( texture2D( tDepth, c ).r ); }
float tri( float x ) { return abs( fract( x ) - 0.5 ) * 2.0; }
float cut( float t, float cov, float w ) { return cov <= 0.01 ? 0.0 : cov >= 0.99 ? 1.0 : smoothstep( cov + w, cov - w, t ); }

float gX, gW, gT; // carved line coordinate, its width in pixels, blend to the next line spacing
float hatch( float cov ) {
  float odd = mod( floor( gX ), 2.0 );
  float k = smoothstep( 0.25, 0.95, gT );
  return cut( tri( gX ), cov * ( odd > 0.5 ? 1.0 - k : 1.0 + k * 0.6 ), gW );
}

float fell( float a, float s ) {
  return 0.5 + 0.5 * ( 0.5 * sin( a * 3.0 + s ) + 0.3 * sin( a * 7.0 + s * 2.3 ) + 0.17 * sin( a * 13.0 + s * 4.1 ) + 0.05 * sin( a * 29.0 + s * 1.7 ) );
}

vec4 ridges( vec3 d, float az, vec4 sky ) {
  for ( int i = 0; i < 3; i++ ) {
    float fi = float( i );
    float fh = fell( az, 1.7 + fi * 3.9 );
    float top = ( 0.115 - 0.036 * fi ) * ( 0.3 + 0.7 * mix( fh, smoothstep( 0.3, 0.68, fh ), 0.7 ) );
    if ( d.y > top ) continue;
    float rel = clamp( d.y / top, 0.0, 1.0 );
    float gully = tri( az * ( 34.0 + fi * 12.0 ) + d.y * 26.0 + 0.8 * vn( vec2( az * 30.0, d.y * 60.0 ) ) );
    if ( uNight > 0.5 ) sky = vec4( 1.0, 0.0, 0.0, i == 0 ? cut( gully, 0.25 + 0.55 * ( 1.0 - rel ), 0.12 ) : 1.0 );
    else sky = i == 0 ? vec4( cut( gully, 0.25 + 0.6 * rel * smoothstep( 0.0, 1.0, vn( vec2( az * 14.0, 2.0 ) ) * 1.6 ), 0.1 ), 0, 0, 0 )
      : i == 1 ? vec4( 1.0, 0, 0, 0 ) : vec4( 1.0, 0, 0, cut( gully, 0.45, 0.1 ) );
    if ( top - d.y < 0.0014 ) sky.w = 1.0;
  }
  return sky;
}

vec4 skyDay( vec3 d ) {
  float el = asin( clamp( d.y, -1.0, 1.0 ) ), az = atan( d.x, d.z );
  vec3 s = normalize( vec3( uSun.x, 0.24 * length( uSun.xz ), uSun.z ) );
  vec3 rt = normalize( cross( vec3( 0, 1, 0 ), s ) ), up = cross( s, rt );
  float r = acos( clamp( dot( d, s ), -1.0, 1.0 ) );
  float ang = atan( dot( d, up ), dot( d, rt ) );
  float tone = smoothstep( 0.02, 0.75, el );
  float ray = smoothstep( -0.04, 0.04, sin( ang * 16.0 ) ) * smoothstep( 2.3, 1.2, r );
  tone = clamp( tone * 1.25 + 0.2 - ray * 0.42 * ( 1.0 - 0.4 * tone ), 0.0, 1.0 );
  float line = tri( el * 62.0 + 0.35 * sin( az * 5.0 ) + 0.5 * vn( vec2( az * 9.0, el * 20.0 ) ) );
  float w = clamp( 62.0 * 2.0 * uProj.y / uRes.y * 2.0, 0.03, 0.5 );
  vec4 p = vec4( cut( line, tone, w ), 0, 0, 0 );
  for ( int i = 0; i < 2; i++ ) {
    float fi = float( i );
    float ca = az * ( 1.7 + fi * 0.9 ) + 3.0 + fi * 2.1 + uTime * 0.002;
    float base = 0.27 + fi * 0.17 + 0.03 * sin( floor( ca ) * 5.0 );
    float bx = fract( ca ) - 0.5;
    float env = 1.0 - smoothstep( 0.1, 0.42 , abs( bx ) );
    float h = env * ( 0.05 + 0.045 * abs( sin( bx * 13.0 + floor( ca ) * 3.0 ) ) + 0.02 * abs( sin( bx * 29.0 ) ) );
    float v = ( el - base ) / max( h, 1e-4 );
    if ( h > 0.004 && v > 0.0 && v < 1.0 ) p = vec4( v < 0.42 ? cut( line, 0.75 - v * 1.5, w ) : 0.0, 0, 0, 0 );
  }
  if ( r < 0.105 ) p = vec4( 0 );
  if ( r < 0.088 ) p = vec4( 0, 1, 1, 0 );
  return ridges( d, az, p );
}

vec4 skyNight( vec3 d ) {
  float el = asin( clamp( d.y, -1.0, 1.0 ) ), az = atan( d.x, d.z );
  float line = tri( el * 62.0 + 0.35 * sin( az * 5.0 ) + 0.5 * vn( vec2( az * 9.0, el * 20.0 ) ) );
  float w = clamp( 62.0 * 2.0 * uProj.y / uRes.y * 2.0, 0.03, 0.5 );
  vec4 p = vec4( 1.0, 0, 0, cut( line, 0.45 + 0.75 * smoothstep( 0.05, 0.5, el ), w ) );
  vec2 sp = d.xz / ( d.y + 0.4 ) * 17.0;
  vec2 c = floor( sp ), f = fract( sp ) - 0.5;
  float h = hash( c + 7.1 );
  f -= ( vec2( hash( c + 1.3 ), hash( c + 5.9 ) ) - 0.5 ) * 0.6;
  float big = step( 0.93, h );
  float star = min( abs( f.x ) + abs( f.y ), 6.0 * abs( f.x * f.y ) + 0.6 * max( abs( f.x ), abs( f.y ) ) );
  if ( h > 0.62 && el > 0.12 && star < mix( 0.045, 0.12, big ) ) p = vec4( 0 );
  float a = atan( d.x, -d.z );
  for ( int i = 0; i < 2; i++ ) {
    float fi = float( i );
    float t = uTime * 0.03 + fi * 2.0;
    float e0 = 0.23 + fi * 0.27 + 0.08 * sin( a * 2.6 + t + fi * 1.9 ) + 0.03 * sin( a * 7.0 - t * 1.4 );
    float x = a * 46.0 + 1.6 * sin( a * 9.0 + t ) + fi * 0.37;
    float len = 1.25 * smoothstep( 0.24, 0.75, vn( vec2( a * 2.6 + fi * 3.7, 4.0 + fi ) ) ) * ( 0.05 + 0.3 * vn( vec2( floor( x ) * 0.23, fi * 9.0 + t * 0.4 ) ) + 0.1 * hash( vec2( floor( x ), fi ) ) ) * smoothstep( 1.9, 1.1, abs( a - 0.25 + fi * 0.3 ) );
    float v = ( el - e0 ) / max( len, 1e-3 );
    if ( len > 0.02 && v > 0.0 && v < 1.0 ) {
      float k = cut( tri( x ), 0.12 + 0.95 * v * v, 0.1 );
      if ( k < p.w || v < 0.5 ) p = vec4( 0, 0, v < 0.06 ? 0.0 : 2.0, k );
    }
  }
  float m = acos( clamp( dot( d, normalize( vec3( 0.55, 0.38, 0.55 ) ) ), -1.0, 1.0 ) );
  if ( m < 0.075 ) p = vec4( 0, 0, 0.0, 0 );
  return ridges( d, az, p );
}

vec4 cell( vec2 uv ) {
  float dp = texture2D( tDepth, texel( uv ) ).r;
  vec3 v = vec3( ( uv * 2.0 - 1.0 ) * uProj.xy, -1.0 );
  if ( dp >= 0.999999 && uOutdoor > 0.5 ) {
    vec3 d = normalize( mat3( uCam ) * v );
    return uNight > 0.5 ? skyNight( d ) : skyDay( d );
  }
  float dist = -viewZ( dp );
  vec4 c = texture2D( tColor, uv );
  vec3 a = sqrt( clamp( c.rgb, 0.0, 1.0 ) );
  float mx = max( a.r, max( a.g, a.b ) ), mn = min( a.r, min( a.g, a.b ) );
  float sat = ( mx - mn ) / max( mx, 1e-3 );
  float ch = max( mx - mn, 1e-4 );
  float hue = mx == a.r ? mod( ( a.g - a.b ) / ch, 6.0 ) : mx == a.g ? ( a.b - a.r ) / ch + 2.0 : ( a.r - a.g ) / ch + 4.0;
  hue *= 60.0;
  float lamp = c.a < 0.35 ? clamp( 1.0 - c.a / 0.3, 0.0, 1.0 ) : 0.0;
  float L = c.a < 0.35 ? 1.0 : ( c.a - 0.4 ) / 0.6;
  float dark = 1.0 - smoothstep( 0.12, 0.42, L );
  vec4 p = vec4( 0 );
  bool paper = false;
  if ( mx < 0.31 ) p.w = 1.0;
  else if ( sat < 0.27 || ( hue > 170.0 && hue < 260.0 && mx > 0.7 && sat < 0.36 ) ) {
    if ( mx > 0.56 ) paper = true;
    else { p.x = 1.0; p.w = hatch( mx < 0.42 ? 0.4 : 0.0 ); }
  }
  else if ( hue < 50.0 && hue > 12.0 && sat < 0.48 && mx > 0.72 ) { p.z = 0.24; p.y = 0.16; }
  else if ( hue < 24.0 || hue > 285.0 ) { p.y = 1.0; if ( mx < 0.42 ) p.w = hatch( 0.5 ); }
  else if ( hue < 72.0 ) { p.z = 1.0; if ( mx < 0.6 ) p.y = 1.0; if ( mx < 0.4 ) p.w = hatch( 0.4 ); }
  else if ( hue < 170.0 ) { p.x = 1.0; p.z = 1.0; if ( mx < 0.5 ) p.w = hatch( 0.7 ); }
  else { p.x = 1.0; if ( mx < 0.72 ) p.w = hatch( mx < 0.45 ? 0.6 : 0.2 ); }

  if ( lamp > 0.98 && mx > 0.5 && hue < 75.0 ) p = vec4( 0, 0, 1, 0 );
  bool flame = mx > 0.88 && sat > 0.35 && hue < 62.0;
  if ( uNight > 0.5 && uOutdoor > 0.5 && !flame ) {
    if ( lamp > 0.02 ) { if ( paper ) { float w = hatch( smoothstep( 0.04, 0.42, lamp ) ); p.x = 1.0 - w; p.z = w * hatch( 0.2 + 0.55 * lamp ); } }
    else if ( paper ) { p.x = 1.0; p.w = hatch( dark * 0.72 ); }
    else { if ( p.y < 0.5 && p.z < 0.5 ) p.x = 1.0; p.w = max( p.w, hatch( lamp > 0.02 ? 0.1 : 0.24 + 0.3 * dark ) ); }
  } else if ( flame ) p.w = 0.0;
  else if ( paper ) p.x = dark > 0.93 ? 1.0 : hatch( dark );
  else p.w = max( p.w, hatch( dark * 0.3 ) );

  float far = uOutdoor * smoothstep( 260.0, 1100.0, dist );
  if ( far > 0.0 ) {
    float kf = step( 0.5, far + ( tri( gX ) - 0.5 ) * 0.7 );
    p.x = max( p.x, p.w * kf );
    p.w *= 1.0 - ( 1.0 - uNight * 0.6 ) * kf;
    p.yz *= 1.0 - kf;
  }
  return p;
}

vec2 inkLine( vec2 uv ) {
  float d0 = texture2D( tDepth, texel( uv ) ).r;
  float z0 = -viewZ( d0 );
  float wob = 0.75 + 0.6 * vn( uv * uRes / uS * 0.045 );
  vec2 t = max( 1.0, uS * wob * mix( 2.0, 0.8, smoothstep( 6.0, 70.0, z0 ) ) ) / uRes;
  float w[ 5 ];
  vec2 o[ 5 ];
  o[ 0 ] = vec2( 0 ); o[ 1 ] = vec2( t.x, 0 ); o[ 2 ] = -o[ 1 ]; o[ 3 ] = vec2( 0, t.y ); o[ 4 ] = -o[ 3 ];
  float wm = 0.0, lo = 9.0, hi = 0.0;
  for ( int i = 0; i < 5; i++ ) {
    vec2 q = texel( uv + o[ i ] );
    w[ i ] = -1.0 / viewZ( texture2D( tDepth, q ).r );
    wm = max( wm, w[ i ] );
    vec3 c = sqrt( clamp( texture2D( tColor, q ).rgb, 0.0, 1.0 ) );
    float l = w[ i ] < 1e-4 ? 1.0 : dot( c, vec3( 0.3, 0.55, 0.15 ) );
    lo = min( lo, l ); hi = max( hi, l );
  }
  float e = ( abs( w[ 1 ] + w[ 2 ] - 2.0 * w[ 0 ] ) + abs( w[ 3 ] + w[ 4 ] - 2.0 * w[ 0 ] ) ) / wm;
  float edge = smoothstep( 0.05, 0.12, e ) * ( 1.0 - smoothstep( 90.0, 420.0, 1.0 / wm ) );
  float same = 1.0 - smoothstep( 0.05, 0.2, ( hi - lo ) / ( hi + 0.05 ) );
  return smoothstep( 0.5, 0.7, vec2( edge * ( 1.0 - same * step( 0.6, lo ) ), edge ) );
}

void main() {
  vec2 px = vUv * uRes / uS;
  vec2 uv = vUv + ( vec2( vn( px * 0.09 ), vn( px * 0.09 + 31.0 ) ) - 0.5 ) * 1.6 * uS / uRes;
  gX = 0.0; gW = 0.1; gT = 0.0;
  vec3 p = viewPosAt( vUv );
  if ( -p.z < uProj.w * 0.98 ) {
    vec2 t = 1.0 / uRes;
    vec3 a = viewPosAt( vUv + vec2( t.x, 0 ) ) - p, b = p - viewPosAt( vUv - vec2( t.x, 0 ) );
    vec3 dx = abs( a.z ) < abs( b.z ) ? a : b;
    a = viewPosAt( vUv + vec2( 0, t.y ) ) - p; b = p - viewPosAt( vUv - vec2( 0, t.y ) );
    vec3 dy = abs( a.z ) < abs( b.z ) ? a : b;
    mat3 R = mat3( uCam );
    vec3 n = normalize( R * cross( dx, dy ) );
    vec3 wp = R * p + uCamPos;
    vec3 dir;
    if ( n.y > 0.72 ) dir = normalize( vec3( uSun.x, 0.0, uSun.z ) + vec3( 1e-4 ) );
    else dir = abs( n.x ) > abs( n.z ) ? vec3( 0.0, 0.8, 0.6 ) : vec3( 0.6, 0.8, 0.0 );
    float g = ( abs( dot( R * dx, dir ) ) + abs( dot( R * dy, dir ) ) ) * uS;
    float lev = log2( max( g, 1e-6 ) * 6.5 );
    float s0 = exp2( floor( lev ) + 1.0 );
    gT = 1.0 - fract( lev );
    gX = dot( wp, dir ) / s0 * 1.0 + 0.45 * vn( ( wp.xz + wp.y * 0.7 ) / s0 * 0.16 );
    gW = clamp( 1.6 * g / uS / s0, 0.04, 0.6 );
  }
  vec2 o1 = vec2( 2.2, -1.5 ) * uS / uRes, o2 = vec2( -1.8, -2.0 ) * uS / uRes;
  vec4 K = cell( uv );
  float tint = cell( uv + o1 ).x;
  vec2 ro = cell( uv + o2 ).yz;
  vec2 il = inkLine( uv );
  float key = max( K.w, il.x );
  tint = max( tint, il.y );
  vec2 q = mat2( 0.7071, 0.7071, -0.7071, 0.7071 ) * px / 5.0;
  float dot_ = length( fract( q ) - 0.5 );
  float red = ro.x >= 0.99 ? 1.0 : smoothstep( 0.1, -0.1, dot_ - sqrt( ro.x / 3.1416 ) );
  float och = ro.y >= 0.99 ? 1.0 : smoothstep( 0.1, -0.1, length( fract( q.yx * 1.13 + 0.3 ) - 0.5 ) - sqrt( ro.y / 3.1416 ) );
  float mint = step( 1.5, ro.y );
  if ( mint > 0.5 ) och = 0.0;
  if ( ro.x < 0.02 ) red = 0.0;
  if ( ro.y < 0.02 ) och = 0.0;
  float grain = vn( vec2( px.x * 0.018 + 0.6 * vn( px * 0.02 ), px.y * 0.42 ) );
  float speck = vn( px * 0.8 ) * 0.6 + hash( floor( px * 1.1 ) ) * 0.4;
  float wear = 1.0 - 0.17 * smoothstep( 0.45, 0.95, grain ) - 0.5 * smoothstep( 0.83, 0.9, speck );
  vec3 c = uPaper * ( 0.975 + 0.04 * vn( px * 0.7 ) );
  c *= mix( vec3( 1 ), uTint, tint * wear );
  c *= mix( vec3( 1 ), uOchre, och * wear );
  c *= mix( vec3( 1 ), uMint, mint * wear );
  c *= mix( vec3( 1 ), uRed, red * wear );
  c = mix( c, uKey, key * ( 1.0 - ( 1.0 - wear ) * 0.55 ) );
  if ( uDebug > 0.5 ) { vec4 r = texture2D( tColor, vUv ); c = uDebug < 1.5 ? sqrt( r.rgb ) : vec3( r.a ); }
  gl_FragColor = vec4( c, 1.0 );
}`;

const MINT: [number, number, number] = [0.47, 0.86, 0.74];
const ink = (hex: number) => new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
const DAY = { paper: ink(0xf4ebd6), tint: ink(0x93c4d2), red: ink(0xdb4128), ochre: ink(0xf5b43c), key: ink(0x14264a) };
const NIGHT = { paper: ink(0xf2ecd8), tint: ink(0x6fa6cf), red: ink(0xd24a35), ochre: ink(0xffd45a), key: ink(0x0c1838) };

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
        uPaper: { value: DAY.paper },
        uTint: { value: DAY.tint },
        uRed: { value: DAY.red },
        uOchre: { value: DAY.ochre },
        uKey: { value: DAY.key },
        uMint: { value: new THREE.Vector3(...MINT) },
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
    const inks = outdoor && night > 0.5 ? NIGHT : DAY;
    u.uPaper.value = inks.paper;
    u.uTint.value = inks.tint;
    u.uRed.value = inks.red;
    u.uOchre.value = inks.ochre;
    u.uKey.value = inks.key;
    u.uNight.value = outdoor && night > 0.5 ? 1 : 0;
    u.uOutdoor.value = outdoor ? 1 : 0;
    u.uTime.value = time;
    renderer.setRenderTarget(null);
    this.quad.render(renderer);
  }
}
