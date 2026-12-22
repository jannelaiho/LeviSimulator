import { fellY } from "../../world/fell";
import { glsl, INKS } from "./inks";

/** Pen strokes for everything lying on the ground. They are fixed to the snow in metres and only their width is in pixels, so they stay put when the reader turns. */
export const PEN = `
vec2 kpX, kpY;
void penInit( vec2 wp ) { kpX = dFdx( wp ); kpY = dFdy( wp ); }
float penPx( vec2 d ) { return max( length( vec2( dot( kpX, d ), dot( kpY, d ) ) ), 1e-5 ); }
float penLine( float d, float px ) { return 1.0 - smoothstep( 0.5, 1.5, abs( d ) / px ); }
float penBand( float d, float halfM, float px ) { float h = max( halfM, 0.6 * px ); return 1.0 - smoothstep( h - 0.5 * px, h + 0.5 * px, abs( d ) ); }
float penEnd( float along, float halfM, float px ) { return 1.0 - smoothstep( halfM - 0.5 * px, halfM + 0.5 * px, abs( along ) ); }
`;

/**
 * Snow is bare paper, and what the pen adds says whose snow it is. The wind's: short strokes lying level across the
 * slope. The municipality's groomer: long strokes in threes, down the run, inside a drawn edge.
 */
export const SNOW = `
if ( uIsBase > 0.5 && uDetailR > 0.0 && max( abs( vWPos.x - uOff.x ), abs( vWPos.z - uOff.y ) ) < uDetailR - 1.5 ) discard;
vec2 wp = vWPos.xz;
vec2 suv = ( wp + uHalf ) / ( 2.0 * uHalf );
penInit( wp );
vec4 sm = texture2D( uSurf, suv );
vec2 pdv = sm.rg * 2.0 - 1.0;
float dist = length( wp - cameraPosition.xz );
float plen = length( pdv ), n1 = nz( wp / 9.0 );
float edge = plen + ( n1 - 0.5 ) * 0.1 - 0.54;
float lake = smoothstep( 0.3, 0.7, texture2D( uLake, suv ).r );
float road = smoothstep( 0.25, 0.4, sm.b ) * ( 1.0 - lake );
float yard = texture2D( uYard, suv ).r;
float woods = clamp( texture2D( uForest, suv ).r * uForestGain, 0.0, 1.0 );
float slope = 1.0 - clamp( vWN.y, 0.0, 1.0 );
bool run = edge > 0.0, wild = !run && road < 0.5 && lake < 0.5;
vec3 kuntaBase = ${glsl(INKS.paper)};
float kuntaDash = 0.0;
if ( wild ) {
  // past the last drawn tree the woods are one flat ink
  float wood = woods + ( nz( wp / 37.0 ) - 0.5 ) * 0.25 - 0.38, wide = max( fwidth( wood ), 0.01 );
  kuntaBase = mix( kuntaBase, ${glsl(INKS.corridor)}, smoothstep( -wide, wide, wood ) * smoothstep( 500.0, 900.0, dist ) );
  float rock = nz( wp / 23.0 ) * 0.65 + nz( wp / 7.0 ) * 0.35 + slope * 0.9 - 0.72 - 0.3 * ( 1.0 - smoothstep( ${fellY(468).toFixed(1)}, ${fellY(500).toFixed(1)}, vWPos.y ) );
  float rw = max( fwidth( rock ), 0.002 );
  kuntaBase = mix( kuntaBase, ${glsl(INKS.concrete)}, smoothstep( -rw, rw, rock ) );
  kuntaDash = penLine( rock, rw ) * ( 1.0 - smoothstep( 60.0, 200.0, dist ) );
  vec2 cell = floor( wp / 2.7 );
  // seen flat they would pile up into a grey band
  float near = ( 1.0 - smoothstep( 25.0, 60.0, dist ) ) * ( 1.0 - smoothstep( 0.03, 0.09, max( length( kpX ), length( kpY ) ) ) );
  if ( near > 0.0 && rock < 0.0 && hsh( cell + 3.1 ) > 0.62 ) {
    vec2 lie = normalize( vec2( -vWN.z, vWN.x ) + vec2( 0.032, 0.024 ) ), over = vec2( -lie.y, lie.x );
    vec2 p = wp - ( cell + 0.3 + 0.4 * vec2( hsh( cell ), hsh( cell + 7.7 ) ) ) * 2.7;
    float along = dot( p, lie ), across = dot( p, over ), len = 0.16 + 0.22 * hsh( cell + 1.9 );
    float pl = penPx( lie ), pa = penPx( over );
    float first = penLine( across - 0.05 * sin( along * 5.0 ), pa ) * penEnd( along, len, pl );
    float second = penLine( across + 0.16, pa ) * penEnd( along - len * 1.1, len * 0.45, pl );
    kuntaDash = max( kuntaDash, max( first, second ) * near );
  }
}
if ( run && road < 0.5 ) {
  vec2 cell = floor( wp / 6.0 ), mid = ( cell + 0.36 + 0.28 * vec2( hsh( cell + 2.3 ), hsh( cell + 8.9 ) ) ) * 6.0;
  float far = smoothstep( 25.0, 70.0, dist ), pick = hsh( cell + 5.7 );
  float ink = smoothstep( 0.0, 0.1, pick - mix( 0.35, 0.72, far ) ) * ( 1.0 - smoothstep( 80.0, 170.0, dist ) );
  if ( ink > 0.0 ) {
    vec2 way = textureLod( uSurf, ( mid + uHalf ) / ( 2.0 * uHalf ), 0.0 ).rg * 2.0 - 1.0;
    float th = atan( way.y, way.x ) * 0.5;
    vec2 down = vec2( cos( th ), sin( th ) ), over = vec2( -down.y, down.x ), p = wp - mid;
    float along = dot( p, down ), across = dot( p, over ), pl = penPx( down ), pa = penPx( over );
    float len = 0.9 + 0.8 * hsh( cell + 1.3 );
    float three = penLine( across, pa ) * penEnd( along, len, pl );
    float beside = 1.0 - smoothstep( 0.08, 0.14, pa );
    three = max( three, penLine( across - 0.32, pa ) * penEnd( along - 0.3, len * 0.7, pl ) * beside );
    three = max( three, penLine( across + 0.32, pa ) * penEnd( along + 0.25, len * 0.55, pl ) * beside );
    kuntaDash = three * ink * ( 1.0 - 0.8 * uPowder );
  }
}
kuntaDash = max( kuntaDash, penLine( edge, max( fwidth( edge ), 1e-5 ) ) * ( 1.0 - road ) * ( 1.0 - lake ) * mix( 0.8, 0.25, smoothstep( 60.0, 350.0, dist ) ) );
float near = 1.0 - smoothstep( 14.0, 28.0, dist );
if ( wild && near > 0.0 && yard > 0.12 ) {
  // trodden snow: a boot print here and there
  vec2 q = wp / 0.76, cell = floor( q );
  if ( hsh( cell + 17.0 ) > 0.9 ) {
    float a = hsh( cell + 5.3 ) * 6.2832;
    vec2 d = mat2( cos( a ), sin( a ), - sin( a ), cos( a ) ) * ( fract( q ) - 0.5 );
    kuntaBase = mix( kuntaBase, ${glsl(INKS.slush)}, ( 1.0 - smoothstep( 0.8, 1.0, length( d / vec2( 0.075, 0.18 ) ) ) ) * near );
  }
}
kuntaBase = mix( kuntaBase, ${glsl(INKS.slush)}, step( 0.5, road ) );
if ( lake > 0.0 ) {
  vec2 wind = mat2( 0.8, 0.6, - 0.6, 0.8 ) * wp;
  float ice = nz( wind / vec2( 77.0, 38.0 ) ) * 0.7 + nz( wind / vec2( 23.0, 9.0 ) ) * 0.3 - 0.56, iw = max( fwidth( ice ), 0.002 );
  kuntaBase = mix( kuntaBase, ${glsl("#bcd0da")}, smoothstep( -iw, iw, ice ) * lake );
}
if ( uBare > 0.0 ) {
  float mf = nz( wp / 19.0 ) * 0.6 + nz( wp / 5.3 ) * 0.4;
  float thaw = uBare * 1.35 + slope * 0.5 - ( run ? 0.4 : 0.0 ) - 0.35 - mf, tw = max( fwidth( thaw ), 0.002 );
  kuntaBase = mix( kuntaBase, ${glsl(INKS.putty)}, smoothstep( -tw, tw, thaw ) * ( 1.0 - lake ) * ( 1.0 - road ) );
}
diffuseColor.rgb = vec3( 0.93 );
`;

/** Which spots a lamp reaches. Today's sparkle and ice shine are left out: on paper they are specks. */
export const SNOW_GLOW = `
{
  vec2 lamp = texture2D( uGlowMap, suv ).rg;
  totalEmissiveRadiance += diffuseColor.rgb * ( villageLight( wp, uGlowStrength ) + vec3( 1.0, 0.68, 0.36 ) * dot( lamp, lamp ) * uGlowStrength );
}
`;
