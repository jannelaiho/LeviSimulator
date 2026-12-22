import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { castFrame, castUniforms } from "../castMap";
import type { ArtFrame, ArtScreen } from "../hooks";
import { LOW_INK, LOW_SPECKS } from "./low";
import { printMenus } from "./menus";
import { INK_PASS } from "./page";
import { clearHaze } from "./patch";
import { INK_WAY, plateUniforms, setPlates, UNPACK } from "./plates";
import { SKY_INK } from "./sky";
import { AIR, AIR_PARS, airUniforms, setAir, stockAt } from "./stocks";

const FS = `
uniform sampler2D tColor, tDepth;
uniform vec4 uProj;
uniform vec2 uRes, uSlide, uLight;
uniform mat4 uCam;
uniform vec3 uCamPos;
uniform float uNight, uOutdoor, uTime, uS, uWay;
${AIR_PARS}
varying vec2 vUv;
vec2 gUv;

float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y ); }
float viewZ( float d ) { return ( uProj.z * uProj.w ) / ( ( uProj.w - uProj.z ) * d - uProj.w ); }
vec2 texel( vec2 uv ) { return ( floor( uv * uRes ) + 0.5 ) / uRes; }
float invZ( vec2 uv ) { return -1.0 / viewZ( texture2D( tDepth, texel( uv ) ).r ); }

${SKY_INK}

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

vec2 shape( vec4 g, vec2 pg, float flat_ ) {
  // a material that draws itself writes this alpha; green 1 is paper, 0.5 the middle tone, 0 ink
  if ( abs( g.a - 0.35 ) < 0.012 ) return vec2( 1.0 - g.g, 1.0 );
  // the same under a headlight or by a fire: its shade goes and its marks, where blue is under 0.8, stay
  if ( g.a > 0.03 && g.a < 0.3 && g.r > 0.995 && g.b > 0.02 && g.b < 0.9 ) return vec2( g.a < 0.27 ? 0.4 * max( 0.8 - g.b, 0.0 ) : 1.0 - g.g, 1.0 );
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
  // three paints: pale, middle and dark, each a step darker than the last, in the light and in the shade
  float dark = 1.0 - 0.5 * smoothstep( 0.28, 0.3, lum ) - 0.5 * smoothstep( 0.4, 0.42, lum );
  float dusk = uNight * uOutdoor;
  bool drift = snow > 0.5 && flat_ > 0.5 && uOutdoor > 0.5;
  // unlit snow is the middle tone at night, so the lit side of a person has to stay well above it
  float level = max( body, mix( mix( 0.42, 0.2, dusk ) * dark, 0.5 + 0.3 * dark, shade ) );
  if ( drift ) level = mix( 0.5 * ( 1.0 - smoothstep( 0.05, 0.08, L ) ) * mix( 1.0, 0.3, smoothstep( 0.2, 0.8, uAir.x ) ), 0.36, dusk );
  if ( lamp > 0.02 ) level = mix( level, max( body, 0.42 * dark ), dusk );
  return vec2( level, drift ? 1.0 : snow );
}

// is the thing behind this edge black too? only then does the edge need a pale line to show
float darkAt( vec2 uv ) {
  if ( texture2D( tDepth, texel( uv ) ).r >= 0.999999 ) return uNight;
  vec4 g = texture2D( tColor, uv );
  float lum = dot( sqrt( clamp( g.rgb, 0.0, 1.0 ) ), vec3( 0.32, 0.53, 0.15 ) );
  return 1.0 - step( 0.175, lum );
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
  float fade = 1.0 - 0.9 * smoothstep( 40.0, 180.0, dist ), small = 1.0 - smoothstep( 18.0, 60.0, dist );
  return vec3( smoothstep( 0.4, 2.0, heavy ) * fade, smoothstep( 0.4, 1.6, thin ) * small, smoothstep( 0.4, 1.6, lit ) * fade );
}

bool isMark( vec4 g ) {
  float hi = max( g.r, max( g.g, g.b ) );
  return g.a < 0.02 && ( min( g.r, min( g.g, g.b ) ) > 0.97 || hi < 0.004 || ( g.g > 0.97 && max( g.r, g.b ) < 0.004 ) );
}

#ifndef LOW
bool isSky( vec2 uv ) { return uOutdoor > 0.5 && texture2D( tDepth, uv ).r >= 0.999999; }
#endif

// A half-covered pixel holds a blend of two surfaces, and a blended light level means something else: such a pixel takes the side it is nearer to.
vec4 oneSurface( vec2 uv ) {
  vec2 c = texel( uv );
  vec4 here = texture2D( tColor, c );
  #ifndef LOW
    vec2 x = vec2( 1.0 / uRes.x, 0.0 ), y = vec2( 0.0, 1.0 / uRes.y ), o = x;
    vec4 a = texture2D( tColor, c + x ), b = texture2D( tColor, c - x );
    vec4 u = texture2D( tColor, c + y ), d = texture2D( tColor, c - y );
    if ( distance( u, d ) > distance( a, b ) ) { a = u; b = d; o = y; }
    if ( distance( a, b ) > 0.2 && ! isSky( c ) ) {
      // the sky is drawn later, so its colour here is only the black of an empty picture
      bool skyA = isSky( c + o ), skyB = isSky( c - o );
      if ( skyA != skyB ) here = skyA ? b : a;
      else if ( ! skyA ) here = distance( here, a ) < distance( here, b ) ? a : b;
    }
  #endif
  return here;
}

// how much the colour steps from one side to the other; a mark in the air is not part of the surface
float colourStep( vec2 o ) {
  vec4 a = texture2D( tColor, texel( gUv + o ) ), b = texture2D( tColor, texel( gUv - o ) );
  if ( isMark( a ) || isMark( b ) ) return 0.0;
  vec3 d = abs( sqrt( a.rgb ) - sqrt( b.rgb ) );
  return max( d.r, max( d.g, d.b ) );
}

// the drawing on a surface: buttons, stickers, planks
float detail( float dist ) {
  vec2 t = max( 1.0, uS * 1.1 ) / uRes;
  return smoothstep( 0.2, 0.4, colourStep( vec2( t.x, 0.0 ) ) + colourStep( vec2( 0.0, t.y ) ) ) * ( 1.0 - smoothstep( 12.0, 42.0, dist ) );
}

// two sizes of tremor: the slow drift of an arm and the quick one of a cold hand
vec2 hand( vec2 pg ) {
  vec2 slow = vec2( vn( pg * 0.011 ), vn( pg * 0.011 + 31.0 ) ) - 0.5;
  vec2 fast = vec2( vn( pg * 0.06 + 9.0 ), vn( pg * 0.06 + 53.0 ) ) - 0.5;
  return ( slow * 8.0 + fast * 2.6 ) * uS / uRes;
}

#ifdef LOW
${LOW_INK}
#endif

${UNPACK}
void main() {
  vec2 pg = ( vUv * uRes + uSlide ) / uS;
  gUv = vUv + hand( pg );
  float dp = texture2D( tDepth, texel( gUv ) ).r;
  vec3 v = vec3( ( gUv * 2.0 - 1.0 ) * uProj.xy, -1.0 );
  float dist = -viewZ( dp ), w0 = 1.0 / dist;
  float px = 2.0 * uProj.y / uRes.y * uS;
  vec4 tone = oneSurface( gUv );
  bool sky = dp >= 0.999999 && uOutdoor > 0.5;
  float ink;
  // a mark in the air (art/manga/air.ts): alpha 0, white for paper and green for the middle tone; black there is a dark window pane
  if ( tone.a < 0.02 && min( tone.r, min( tone.g, tone.b ) ) > 0.97 ) ink = 0.0;
  else if ( tone.a < 0.02 && tone.g > 0.97 && max( tone.r, tone.b ) < 0.004 ) ink = 0.5;
  else if ( sky ) ink = skyInk( normalize( mat3( uCam ) * v ), px, tone );
  else {
    #ifdef LOW
      vec4 low = lowContour( w0, dist );
      vec3 l = low.xyz;
      float flat_ = low.w, reach = viewReach( dist );
      vec2 s = shape( tone, pg, flat_ );
      if ( flat_ > 0.5 ) s.x = max( s.x, lowCast( tone, v, dist ) );
    #else
      float flat_ = upFacing( gUv ), reach = dist;
      vec2 s = shape( tone, pg, flat_ );
      vec3 l = contour( w0, dist );
    #endif
    ink = s.x;
    // the thin line on the lit side breaks off here and there, but close by it holds a pale figure off the pale snow
    float hair = l.y * step( 0.34 * smoothstep( 8.0, 24.0, reach ), vn( pg * 0.05 + 40.0 ) );
    // where an outline runs, a second line beside it would only hollow it out
    float cut = max( l.z, 0.9 * detail( reach ) * ( 1.0 - max( l.x, hair ) ) * step( s.y, 0.5 ) );
    ink = mix( ink, 1.0, max( l.x, hair * step( s.x, 0.85 ) ) );
    // full light on pure black is a line somebody already drew: cutting it would leave two hollow ones
    float drawn = step( 0.99, tone.a ) * step( max( tone.r, max( tone.g, tone.b ) ), 0.02 );
    float black = step( 0.85, s.x );
    ink = mix( ink, 1.0 - black, max( cut * black * ( 1.0 - drawn ), cut * ( 1.0 - black ) * step( s.y, 0.5 ) * ( 1.0 - l.z ) ) );
    // far things sink into the page
    float rest = mix( 0.15, 0.5, uNight );
    if ( uOutdoor > 0.5 ) ink = mix( ink, rest, ( ink > rest ? 0.8 : 0.55 ) * smoothstep( 20.0, 350.0, dist ) );
    if ( uFog > 0.0 ) ink = weatherInk( ink, normalize( mat3( uCam ) * v ), dist, pg, px );
  }
  gl_FragColor = vec4( ink, plateAt( tone, sky, ink ) );
}`;

// Prints the plate: finds the direction of each ink edge and blends along it, so edges do not crawl in steps.
const PRINT = `
uniform sampler2D tInk;
uniform vec2 uRes;
uniform vec3 uPaper, uTone, uInk, uLit[3], uShade[3];
varying vec2 vUv;
void main() {
  vec2 t = 1.0 / uRes;
  float m = texture2D( tInk, vUv ).r;
  float a = texture2D( tInk, vUv + vec2( -t.x, t.y ) ).r, b = texture2D( tInk, vUv + t ).r;
  float c = texture2D( tInk, vUv - t ).r, d = texture2D( tInk, vUv + vec2( t.x, -t.y ) ).r;
  #ifdef LOW
    ${LOW_SPECKS}
  #endif
  float lo = min( m, min( min( a, b ), min( c, d ) ) ), hi = max( m, max( max( a, b ), max( c, d ) ) );
  if ( hi - lo > 0.06 ) {
    vec2 dir = vec2( ( c + d ) - ( a + b ), ( a + c ) - ( b + d ) );
    dir = clamp( dir / ( min( abs( dir.x ), abs( dir.y ) ) + max( ( a + b + c + d ) * 0.03125, 0.0078 ) ), -6.0, 6.0 ) * t;
    float n = 0.5 * ( texture2D( tInk, vUv - dir / 6.0 ).r + texture2D( tInk, vUv + dir / 6.0 ).r );
    float w = 0.5 * n + 0.25 * ( texture2D( tInk, vUv - dir * 0.5 ).r + texture2D( tInk, vUv + dir * 0.5 ).r );
    m = w < lo || w > hi ? n : w;
  }
  vec3 p = 0.25 * ( texture2D( tInk, vUv + 0.25 * t ).gba + texture2D( tInk, vUv - 0.25 * t ).gba + texture2D( tInk, vUv + vec2( t.x, -t.y ) * 0.25 ).gba + texture2D( tInk, vUv + vec2( -t.x, t.y ) * 0.25 ).gba );
  float any = min( 1.0, p.x + p.y + p.z );
  if ( any > 0.01 ) {
    float bare = 1.0 - any;
    vec3 lit = uPaper * bare + uLit[0] * p.x + uLit[1] * p.y + uLit[2] * p.z;
    vec3 shade = uTone * bare + uShade[0] * p.x + uShade[1] * p.y + uShade[2] * p.z;
    float k = max( 0.0, m * 2.0 - 1.0 );
    gl_FragColor = vec4( m < 0.5 ? mix( lit, shade, m * 2.0 ) : mix( shade, uInk, mix( k, k * k, any ) ), 1.0 );
    return;
  }
  gl_FragColor = vec4( m < 0.5 ? mix( uPaper, uTone, m * 2.0 ) : mix( uTone, uInk, m * 2.0 - 1.0 ), 1.0 );
}`;

const _d = new THREE.Vector3();

export class MangaScreen implements ArtScreen {
  readonly rt: THREE.WebGLRenderTarget;
  readonly mat: THREE.ShaderMaterial;
  private plate = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  readonly print: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  private low = false;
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
        uWay: { value: 0 },
        ...castUniforms,
        ...airUniforms(),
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
        ...plateUniforms(),
        uPaper: { value: stockAt(0, false).paper },
        uTone: { value: stockAt(0, false).tone },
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
    if (this.low !== (samples === 0)) {
      this.low = samples === 0;
      for (const m of [this.mat, this.print]) {
        m.defines = this.low ? { LOW: 1 } : {};
        m.needsUpdate = true;
      }
    }
    this.rt.setSize(w, h);
    this.plate.setSize(w, h);
    (this.mat.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.mat.uniforms.uS.value = Math.max(0.6, h / 900);
  }

  render(renderer: THREE.WebGLRenderer, { scene, camera: view, focus, outdoor, time, lightSteps }: ArtFrame): void {
    const camera = view as THREE.PerspectiveCamera;
    castFrame(focus, this.low && outdoor && AIR.night <= 0.5);
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    INK_PASS.value = 1;
    lightSteps[3] = 1 + INK_WAY.way;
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
    const stock = setPlates(this.print.uniforms, stockAt(AIR.night, outdoor), AIR.night, outdoor);
    u.uWay.value = INK_WAY.way;
    this.print.uniforms.uPaper.value = stock.paper;
    this.print.uniforms.uTone.value = stock.tone;
    this.print.uniforms.uInk.value = stock.ink;
    printMenus(stock);
    u.uNight.value = outdoor ? AIR.night : 0;
    setAir(u, outdoor);
    u.uOutdoor.value = outdoor ? 1 : 0;
    u.uTime.value = time;
    renderer.setRenderTarget(this.plate);
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
    this.printQuad.render(renderer);
  }
}
