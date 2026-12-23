import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import type { ArtFrame, ArtScreen } from "../hooks";
import { Air } from "./air";
import { limitSight } from "../../render/sight";
import { AIR, Backdrop } from "./hour";
import { glsl, INKS } from "./inks";
import { clearHaze } from "./patch";
import { REVONTULET_GLSL } from "./revontulet";
import { MOON_GLSL } from "../moonDisc";
import { SUN_GLSL } from "../sunDisc";
import { STARS_GLSL, starChart } from "./starChart";

export const SUN_R = 0.05;

const VS = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }";
const FS = `
uniform sampler2D tColor, tDepth, tAir;
uniform vec4 uProj;
uniform vec2 uRes, uSlide;
uniform mat4 uCam;
uniform vec3 uSky, uHill;
uniform vec4 uSun; // see placeSun
uniform float uNight, uOutdoor, uS, uAir, uFar;
uniform vec3 uWeather; // lid of cloud, row of clouds, falling snow
uniform float uReach, uQueue;
varying vec2 vUv;
const float MOON_R = 0.036;
const vec3 LINE = ${glsl(INKS.line)};

float viewZ( float d ) { return ( uProj.z * uProj.w ) / ( ( uProj.w - uProj.z ) * d - uProj.w ); }
vec2 texel( vec2 uv ) { return ( floor( uv * uRes ) + 0.5 ) / uRes; }
float invZ( vec2 uv ) { return -1.0 / viewZ( texture2D( tDepth, texel( uv ) ).r ); }
float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float pen( float d, float px, float w ) { return 1.0 - smoothstep( w - 0.5, w + 0.5, abs( d ) / px ); }

// falling snow hangs in three sheets of tracing paper, one behind the other
float sheets( float far ) { return 0.4 * smoothstep( 0.25, 0.32, far ) + 0.35 * smoothstep( 0.5, 0.6, far ) + 0.25 * smoothstep( 0.85, 1.0, far ); }

// lamplight marks alpha without adding colour: over the sky that is no smoke
float puffAt( vec4 t ) { return smoothstep( 0.14, 0.32, t.a ) * step( 0.02, max( t.r, max( t.g, t.b ) ) ); }

${SUN_GLSL}
${MOON_GLSL}
${STARS_GLSL}
uniform vec4 uMoon;
uniform vec3 uMoonSun;
// the fells are bald, round and few
float fells( float az ) {
  float ridge = 0.028 + 0.010 * sin( az * 3.0 + 2.0 ) + 0.007 * sin( az * 7.0 + 4.6 );
  float x = mod( az - 0.95 + 3.14159, 6.28318 ) - 3.14159, x2 = mod( az + 2.0 + 3.14159, 6.28318 ) - 3.14159;
  return max( ridge, max( 0.13 * exp( -pow( abs( x ) / 0.85, 2.6 ) ), 0.072 * exp( -pow( abs( x2 ) / 0.7, 2.4 ) ) ) );
}

${REVONTULET_GLSL}
vec3 backcloth( vec3 d, float px ) {
  float el = asin( clamp( d.y, -1.0, 1.0 ) ), az = atan( d.x, -d.z );
  vec3 c = uSky;
  float open = 1.0 - uWeather.x;
  if ( uNight > 0.01 ) {
    float lit = revontulet( el, az, px, uNight * open );
    c = lightInk( c, lit );
    if ( el > 0.07 && lit < 0.5 ) c = mix( c, ${glsl(INKS.paper)}, uNight * open * starAt( d, px, uS ) );
    if ( uMoon.w > 0.01 ) {
      vec4 disc = moonDisc( d * mat3( uCam ), uMoon.xyz * mat3( uCam ), uMoonSun * mat3( uCam ), MOON_R );
      float rim = ( length( disc.xy ) - 1.0 ) * MOON_R, side = disc.z * MOON_R;
      vec3 face = side < 0.0 ? mix( uSky, uHill, 0.45 ) : moonSeas( disc.xy ) < 0.0 ? ${glsl(INKS.concrete)} : ${glsl(INKS.paper)};
      if ( rim < 0.0 ) face = mix( face, LINE, pen( side, px, 0.7 * uS ) );
      c = mix( c, mix( rim < 0.0 ? face : c, LINE, pen( rim, px, 1.1 * uS ) ), uNight * open * uMoon.w );
    }
  }
  if ( uNight < 0.99 && uSun.w > 0.1 ) {
    float r = offDisc( d * mat3( uCam ), sunAt( uSun, fells( uSun.x ) ) * mat3( uCam ) ) - ${SUN_R};
    c = mix( c, mix( r < 0.0 ? ${glsl(INKS.butter)} : c, LINE, pen( r, px, 1.1 * uS ) ), ( 1.0 - uNight ) * open * sunShown( uSun ) );
  }
  // clouds are all of one approved size, and wait in a row
  if ( uWeather.y > 0.02 && el > 0.2 && el < 0.5 ) {
    float slot = ( az + uQueue ) * 2.2282, id = mod( floor( slot ), 14.0 );
    float grown = smoothstep( 0.0, 0.25, uWeather.y * 1.3 - hash( vec2( id, 4.0 ) ) );
    if ( grown > 0.45 ) {
      vec2 q = vec2( ( fract( slot ) - 0.5 ) * 0.42, el - 0.31 ) / grown;
      float body = min( min( length( q - vec2( -0.075, 0.018 ) ) - 0.036, length( q - vec2( -0.008, 0.034 ) ) - 0.056 ), length( q - vec2( 0.072, 0.012 ) ) - 0.04 );
      body = max( body, -q.y ) * grown;
      vec3 fill = mix( ${glsl(INKS.paper)}, uHill, uNight );
      c = mix( c, mix( body < 0.0 ? fill : c, LINE, pen( body, px, 1.0 * uS ) ), ( 1.0 - uWeather.z ) * smoothstep( 0.45, 0.65, grown ) );
    }
  }
  float ridge = fells( az );
  if ( el < ridge ) c = uHill;
  return mix( c, LINE, pen( el - ridge, px, 0.9 * uS ) * ( 1.0 - uWeather.z ) );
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
      vec3 bare = c;
      float puff = puffAt( g );
      vec3 own = g.rgb / max( g.a, 0.01 );
      bool dyed = max( own.r, max( own.g, own.b ) ) - min( own.r, min( own.g, own.b ) ) > 0.25;
      bool inked = g.a > 0.5 && g.a < 0.95 && max( own.r, max( own.g, own.b ) ) < 0.35; // a yellow hood tints the ink of its far wall up to 0.33; car windows are lighter
      c = mix( c, inked ? LINE : dyed ? min( own, 1.0 ) : mix( ${glsl(INKS.paper)}, vec3( 0.52, 0.62, 0.70 ), uNight ), puff );
      vec2 t = 1.3 * uS / uRes;
      float lo = 1.0, hi = 0.0, close = w0;
      for ( int i = 0; i < 4; i++ ) {
        vec2 o = i < 2 ? vec2( i == 0 ? t.x : -t.x, 0.0 ) : vec2( 0.0, i == 2 ? t.y : -t.y );
        float a = puffAt( texture2D( tColor, uv + o ) );
        close = max( close, invZ( uv + o ) );
        lo = min( lo, a ); hi = max( hi, a );
      }
      c = mix( c, LINE, ( hi - lo ) * step( dp, 1.0 ) );
      // the soft rim of a house is lost in the snow together with the house
      if ( close > w0 * 1.01 ) c = mix( c, uSky, sheets( uReach / close ) );
      // and so are specks with nothing solid beside them, the tips of far trees
      else c = mix( c, bare, ( 1.0 - lo ) * smoothstep( 0.003, 0.006, uReach ) );
    } else c = g.rgb; // a room brings its own backdrop (rooms.ts), with whatever hangs in the air in front of it
  } else {
    if ( uOutdoor > 0.5 ) c = mix( c, ${glsl(INKS.paper)}, 0.4 * smoothstep( 45.0, 320.0, dist ) );
    vec3 dark = c * vec3( 0.40, 0.53, 0.66 ) + vec3( 0.03, 0.05, 0.08 );
    c = mix( c, dark, uNight * ( 1.0 - smoothstep( 0.8, 0.88, g.a ) ) );
  }
  if ( dp < 0.999999 ) c = mix( c, uSky, sheets( dist * uReach ) );
  float r = max( 0.75, uS * mix( 0.85, 1.35, 1.0 - smoothstep( 4.0, 40.0, dist ) ) );
  // the ground draws its own lines; seen flat, its facets would leave rows of specks
  bool ground = abs( g.a - 0.96 ) < 0.012 || abs( g.a - 0.34 ) < 0.02;
  float lo = ground ? 0.06 : 0.03, hi = ground ? 0.2 : 0.14;
  float edge = 0.0, seam = 0.0, darkest = 1.0, nearest = w0;
  for ( int i = 0; i < 4; i++ ) {
    float an = float( i ) * 0.7854;
    vec2 dir = vec2( cos( an ), sin( an ) ) / uRes, o = dir * r;
    float hit = 0.0;
    for ( int k = 0; k < 3; k++ ) {
      vec2 p = dir * max( 0.5, r + ( float( k ) - 1.0 ) * 0.9 );
      float a = invZ( uv + p ), b = invZ( uv - p );
      nearest = max( nearest, max( a, b ) );
      hit += 0.3334 * smoothstep( lo, hi, abs( w0 * 2.0 - a - b ) / max( w0, max( a, b ) ) );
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
  if ( ground ) seam = 0.0;
  edge *= 1.0 - 0.82 * smoothstep( 30.0 * uFar, 160.0 * uFar, dist );
  c = mix( c, LINE, max( edge, seam ) * ( 1.0 - smoothstep( 0.25, 0.85, uReach / nearest ) ) );
  if ( uAir > 0.5 ) {
    vec4 air = texture2D( tAir, uv );
    if ( air.a > 0.01 ) c = mix( c, min( air.rgb / air.a, 1.0 ), min( air.a * 2.0, 1.0 ) );
    vec2 t = 0.9 * uS / uRes;
    float lo = 1.0, hi = 0.0;
    for ( int i = 0; i < 4; i++ ) {
      float a = smoothstep( 0.6, 0.85, texture2D( tAir, uv + ( i < 2 ? vec2( i == 0 ? t.x : -t.x, 0.0 ) : vec2( 0.0, i == 2 ? t.y : -t.y ) ) ).a );
      lo = min( lo, a ); hi = max( hi, a );
    }
    c = mix( c, LINE, hi - lo );
  }
  gl_FragColor = vec4( c, 1.0 );
}`;

const PRINT = `
uniform sampler2D tPlate;
uniform vec2 uRes;
uniform float uSoft;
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
  if ( uSoft > 0.0 ) {
    vec2 h = 0.5 * t;
    vec3 box = texture2D( tPlate, vUv + h ).rgb + texture2D( tPlate, vUv - h ).rgb + texture2D( tPlate, vUv + vec2( h.x, -h.y ) ).rgb + texture2D( tPlate, vUv + vec2( -h.x, h.y ) ).rgb;
    m = mix( m, 0.25 * box, uSoft );
  }
  gl_FragColor = vec4( m, 1.0 );
}`;

const _d = new THREE.Vector3();

export class StripScreen implements ArtScreen {
  readonly rt: THREE.WebGLRenderTarget;
  private readonly plate = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly draw: THREE.ShaderMaterial;
  private readonly drawQuad: FullScreenQuad;
  private readonly printQuad: FullScreenQuad;
  private readonly air: Air;
  private readonly cloth = new Backdrop();
  private readonly soft = { value: 0 };

  constructor() {
    clearHaze();
    const depth = new THREE.DepthTexture(1, 1);
    depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { depthTexture: depth });
    this.air = new Air(this.rt);
    const uRes = { value: new THREE.Vector2(1, 1) };
    this.draw = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: VS,
      fragmentShader: FS,
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: depth },
        tAir: { value: this.air.rt.texture },
        uAir: { value: 0 },
        uWeather: { value: new THREE.Vector3() },
        ...this.cloth.lights.uniforms,
        uReach: { value: 0 },
        uQueue: { value: 0 },
        uProj: { value: new THREE.Vector4() },
        uRes,
        uSlide: { value: new THREE.Vector2() },
        uCam: { value: new THREE.Matrix4() },
        uSky: { value: this.cloth.sky },
        uHill: { value: this.cloth.hill },
        uSun: { value: AIR.sun },
        uMoon: { value: AIR.moon },
        uMoonSun: { value: AIR.moonSun },
        uTurn: { value: AIR.turn },
        tStars: { value: starChart() },
        uNight: { value: 0 },
        uOutdoor: { value: 1 },
        uS: { value: 1 },
        uFar: { value: 1 },
      },
    });
    this.drawQuad = new FullScreenQuad(this.draw);
    this.printQuad = new FullScreenQuad(
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        vertexShader: VS,
        fragmentShader: PRINT,
        uniforms: { tPlate: { value: this.plate.texture }, uRes, uSoft: this.soft },
      }),
    );
  }

  setSize(w: number, h: number, samples: number): void {
    if (samples !== this.rt.samples) {
      this.rt.dispose();
      this.rt.samples = samples;
    }
    this.rt.setSize(w, h);
    this.plate.setSize(w, h);
    this.air.setSize(w, h);
    (this.draw.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.draw.uniforms.uS.value = Math.max(0.6, h / 900);
    const low = samples === 0;
    this.soft.value = low ? 0.6 : 0;
    this.draw.uniforms.uFar.value = low ? Math.min(1, Math.max(0.4, h / 900)) : 1;
  }

  warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<unknown> {
    return this.air.warm(renderer, scene, camera);
  }

  render(renderer: THREE.WebGLRenderer, { dt, scene, camera: view, night, outdoor, lightSteps }: ArtFrame): void {
    const camera = view as THREE.PerspectiveCamera;
    const cloth = this.cloth;
    // a storm event pulls the fog in after the sky has spoken
    if (outdoor && scene.fog) AIR.fogFar = (scene.fog as THREE.Fog).far;
    cloth.update(dt, night, outdoor);
    if (outdoor) limitSight(1 / cloth.reach);
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    lightSteps[3] = 1;
    renderer.render(scene, camera);
    lightSteps[3] = 0;
    const u = this.draw.uniforms;
    u.uAir.value = this.air.render(renderer, scene, camera, dt, cloth.reach, cloth.night) ? 1 : 0;
    const P = camera.projectionMatrix.elements;
    (u.uProj.value as THREE.Vector4).set(1 / P[0], 1 / P[5], camera.near, camera.far);
    (u.uCam.value as THREE.Matrix4).copy(camera.matrixWorld);
    camera.getWorldDirection(_d);
    const focal = (u.uRes.value as THREE.Vector2).y * 0.5 * P[5];
    (u.uSlide.value as THREE.Vector2).set(Math.atan2(_d.x, -_d.z) * focal, Math.asin(_d.y) * focal);
    (u.uWeather.value as THREE.Vector3).set(cloth.lid, cloth.clouds, cloth.veil);
    u.uReach.value = cloth.reach;
    u.uQueue.value = cloth.slide;
    u.uNight.value = cloth.night;
    u.uOutdoor.value = outdoor ? 1 : 0;
    renderer.setRenderTarget(this.plate);
    this.drawQuad.render(renderer);
    renderer.setRenderTarget(null);
    this.printQuad.render(renderer);
  }
}
