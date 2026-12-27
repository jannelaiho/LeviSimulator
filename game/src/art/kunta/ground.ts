import type * as THREE from "three";
import type { ArtMaterials } from "../hooks";
import { HILL_GLSL, RUN_GLSL, slopeUniforms } from "../slopeMap";
import { glsl, INKS } from "./inks";
import { ROAD_GONE } from "../../world/roadEnd";
import { PEN } from "./snow";

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Replaces a piece of today's shader, and says so when that piece is no longer there. */
function swap(text: string, piece: string, by: string): string {
  if (!text.includes(piece)) throw new Error(`kunta ground: today's shader no longer has "${piece}"`);
  return text.replace(piece, by);
}

function redraw(m: THREE.Material, key: string, before: (sh: Shader) => void, after: (sh: Shader) => void = () => {}): void {
  const today = m.onBeforeCompile,
    todayKey = m.customProgramCacheKey();
  m.defines = { ...m.defines, KUNTA_GROUND: "" };
  m.onBeforeCompile = (sh, renderer) => {
    before(sh);
    today.call(m, sh, renderer);
    after(sh);
  };
  m.customProgramCacheKey = () => `${todayKey}-kunta-${key}`;
}

const instead = (sh: Shader, chunk: string, code: string): void => void (sh.fragmentShader = swap(sh.fragmentShader, `#include <${chunk}>`, code));
const addPen = (sh: Shader): void => void (sh.fragmentShader = swap(sh.fragmentShader, "void main() {", `${PEN}\nvoid main() {`));

/** Roads are grey with two darker ruts, a path is a row of prints that turns into a dotted line, a snowmobile leaves a ladder. */
const ROADS = `
float u = vR.x, v = vR.y, hw = vR.w, ax = u * hw, gro = 0.0;
int kind = int( vR.z + 0.5 );
vec2 wp = vRW.xz, perp = vec2( -vDir.y, vDir.x );
penInit( wp );
float pa = max( length( vec2( dFdx( ax ), dFdy( ax ) ) ), 1e-5 ), pv = max( length( vec2( dFdx( v ), dFdy( v ) ) ), 1e-5 );
float dist = length( wp - cameraPosition.xz );
vec3 kuntaBase = ${glsl(INKS.paper)};
float kuntaDash = 0.0;
if ( kind <= 2 ) {
  kuntaBase = ${glsl(INKS.slush)};
  float lane = kind == 2 ? 0.0 : hw * 0.47, rut = 0.0;
  for ( int s = 0; s < 2; s ++ ) rut = max( rut, penBand( abs( ax - ( float( s ) * 2.0 - 1.0 ) * lane ) - 0.82, 0.2, pa ) );
  float open = 1.0 - smoothstep( 0.1, 0.6, ( vR.z - float( kind ) ) * 2.0 );
  kuntaBase = mix( kuntaBase, ${glsl(INKS.concrete)}, 0.7 * rut * open * ( 1.0 - smoothstep( 0.12, 0.3, pa ) ) );
  float zebra = uStreetBox.w > 0.5 ? texture2D( uStreetWear, clamp( ( wp - uStreetBox.xy ) * uStreetBox.z, 0.0, 1.0 ) ).g : 0.0;
  if ( zebra > 0.3 && kind <= 1 && abs( u ) < 0.9 ) kuntaBase = mix( ${glsl(INKS.concrete)}, ${glsl(INKS.paper)}, smoothstep( 0.25 - pa, 0.25 + pa, abs( fract( ax ) - 0.5 ) ) );
  kuntaDash = penLine( abs( ax ) - hw + 0.12, pa ) * open * mix( 0.8, 0.2, smoothstep( 40.0, 180.0, dist ) );
  ${ROAD_GONE}
  kuntaBase = mix( kuntaBase, ${glsl(INKS.paper)}, step( 0.45, roadGone + ( nz( wp / 5.0 ) - 0.5 ) * 0.2 ) );
} else if ( kind == 3 ) {
  float near = 1.0 - smoothstep( 0.02, 0.045, pv ), foot = 0.0;
  float n = floor( v / 0.68 ), way = mod( n, 2.0 ) * 2.0 - 1.0;
  if ( near > 0.0 ) foot = 1.0 - smoothstep( 0.85, 1.05, length( vec2( ( ax - way * 0.13 ) / 0.07, ( fract( v / 0.68 ) - 0.5 ) * 0.68 / 0.16 ) ) );
  kuntaBase = mix( kuntaBase, ${glsl(INKS.concrete)}, foot * near );
  kuntaDash = penLine( ax, pa ) * penEnd( ( fract( v / 2.4 ) - 0.5 ) * 2.4, 0.6, pv ) * ( 1.0 - near ) * 0.7 * ( 1.0 - smoothstep( 120.0, 300.0, dist ) );
} else if ( kind == 4 ) {
  if ( abs( ax ) > 0.75 ) discard;
  float rung = smoothstep( 0.25 - pv * 2.0, 0.25 + pv * 2.0, abs( fract( v / 0.4 ) - 0.5 ) );
  kuntaBase = mix( kuntaBase, ${glsl(INKS.concrete)}, step( abs( ax ), 0.24 ) * mix( rung, 0.5, smoothstep( 0.05, 0.12, pv ) ) );
  kuntaDash = penLine( abs( ax ) - 0.5, pa ) * ( 1.0 - smoothstep( 60.0, 160.0, dist ) );
} else {
  kuntaBase = ${glsl(INKS.slush)};
  kuntaDash = penLine( 1.32 - abs( v ), pv ) * step( 0.1, u ) * step( u, 0.9 ) * 0.8;
}
diffuseColor = vec4( vec3( 0.93 ), 1.0 );
`;
const ROADS_GLOW = `
{
  vec2 lamp = texture2D( uGlowMap, ( vRW.xz + uHalf ) / ( 2.0 * uHalf ) ).rg;
  totalEmissiveRadiance += diffuseColor.rgb * ( villageLight( vRW.xz, uGlowStrength ) + vec3( 1.0, 0.68, 0.36 ) * ( lamp.r * lamp.r * uGlowStrength + lamp.g * lamp.g * uFloodStrength ) );
}
`;

/** Paper, with a few laid stones outlined here and there where the snow has worn thin. */
const PAVING = `
vec2 wp = vMapUv * 4.0;
penInit( wp );
vec3 kuntaBase = ${glsl(INKS.paper)};
float kuntaDash = 0.0;
{
  vec2 stone = vec2( 0.44, 0.22 ), at = wp / stone;
  float row = floor( at.y );
  at.x += 0.5 * mod( row, 2.0 );
  vec2 id = vec2( floor( at.x ), row ), patchId = floor( wp / 3.2 );
  vec2 middle = ( patchId + 0.3 + 0.4 * vec2( kHash( patchId ), kHash( patchId + 7.3 ) ) ) * 3.2;
  vec2 centre = ( id + vec2( 0.5 - 0.5 * mod( row, 2.0 ), 0.5 ) ) * stone;
  float worn = step( 0.55, kHash( patchId + 3.1 ) ) * step( length( centre - middle ), 0.35 + 0.35 * kHash( id ) );
  vec2 inset = ( 0.5 - abs( fract( at ) - 0.5 ) ) * stone - 0.025, px = vec2( penPx( vec2( 1.0, 0.0 ) ), penPx( vec2( 0.0, 1.0 ) ) );
  float rim = min( inset.x, inset.y ), wide = max( px.x, px.y );
  kuntaDash = 0.6 * worn * penLine( rim, inset.x < inset.y ? px.x : px.y ) * ( 1.0 - smoothstep( 0.03, 0.07, wide ) );
}
diffuseColor = vec4( vec3( 0.93 ), 1.0 );
`;

/** The cross-country track is always two blue lines; beside it, the skaters' herringbone. */
const SKI_TRAILS = `
float u = vX.x, v = vX.y, hw = vX.z, uc = vX.w;
vec2 wp = vXW.xz;
if ( abs( u ) > hw * 0.95 || vL.z < 0.3 || ( hw < 2.0 && abs( u - uc ) > 0.4 ) ) discard;
penInit( wp );
float pa = max( length( vec2( dFdx( u ), dFdy( u ) ) ), 1e-5 ), pv = max( length( vec2( dFdx( v ), dFdy( v ) ) ), 1e-5 );
float dist = length( wp - cameraPosition.xz ), apart = 1.0 - smoothstep( 0.05, 0.11, pa );
float pair = max( penBand( u - uc - 0.115, 0.035, pa ), penBand( u - uc + 0.115, 0.035, pa ) );
float blue = mix( penLine( u - uc, pa ), pair, apart ) * mix( 1.0, 0.45, smoothstep( 80.0, 400.0, dist ) );
vec3 kuntaBase = mix( ${glsl(INKS.paper)}, ${glsl(INKS.navy)}, blue );
float kuntaDash = 0.0;
if ( hw > 2.0 && dist < 60.0 ) {
  float skate = u + 0.5 * ( hw - uc + 0.7 ), bar = ( fract( v / 3.0 + ( skate > 0.0 ? 0.5 : 0.0 ) ) - 0.5 ) * 3.0;
  float d = ( bar - abs( skate ) * 1.8 + 0.9 ) * 0.49;
  kuntaDash = penLine( d, max( length( vec2( dFdx( u ), dFdy( u ) ) ) * 0.87 + pv * 0.49, 1e-5 ) ) * penEnd( abs( skate ) - 0.55, 0.4, pa ) * 0.6 * ( 1.0 - smoothstep( 25.0, 60.0, dist ) );
}
diffuseColor = vec4( vec3( 0.93 ), 1.0 );
`;

/** Banks, drifts and jumps: paper, with short strokes running down the steep sides so that a jump is seen before it is met. */
const PILES = `
vec3 kSnowC = pow( clamp( diffuseColor.rgb, 0.0, 1.0 ), vec3( 0.4545 ) );
bool kSnow = min( kSnowC.r, min( kSnowC.g, kSnowC.b ) ) > 0.45 && max( kSnowC.r, max( kSnowC.g, kSnowC.b ) ) - min( kSnowC.r, min( kSnowC.g, kSnowC.b ) ) < 0.22;
vec3 kuntaBase = kSnow ? ${glsl(INKS.paper)} : kuntaInk( diffuseColor.rgb );
float kuntaDash = 0.0;
{
  vec3 kN = normalize( vKuntaN );
  float steep = 1.0 - smoothstep( 0.85, 0.93, abs( kN.y ) );
  float face = floor( atan( kN.z, kN.x + 1e-5 ) / 0.7854 + 0.5 ) * 0.7854;
  float along = dot( vKuntaW.xz, vec2( -sin( face ), cos( face ) ) );
  float px = max( length( vec2( dFdx( along ), dFdy( along ) ) ), 1e-5 );
  float id = floor( along / 0.8 );
  float at = ( fract( along / 0.8 ) - 0.3 - 0.4 * fract( sin( id * 12.9898 ) * 43758.5453 ) ) * 0.8;
  if ( kSnow ) kuntaDash = penLine( at, px ) * steep * ( 1.0 - smoothstep( 0.08, 0.16, px ) ) * step( 0.5, fract( id * 0.5 + 0.25 ) ) * step( 0.35, fract( vKuntaW.y * 0.9 + fract( id * 0.618 ) ) );
}
`;

/** Marks are multiplied onto the paper in grey, thinner and paler than the pen, so that old tracks never compete with people. */
const TRACKS = `
varying vec2 vL;
varying vec4 vI;
varying vec3 vF;
varying float vDepth;
${PEN}
float print( vec2 p, vec2 r, float px ) { return 1.0 - smoothstep( 1.0 - px / r.x, 1.0 + px / r.x, length( p / r ) ); }
void main() {
  int kind = int( vI.x + 0.5 ); // an exact compare leaves specks: the same number at every corner still varies a little in between
  bool tiled = kind == 2 || kind == 3 || kind == 4 || kind == 5 || kind == 7;
  float x = vL.x * vI.y * vI.z, ax = abs( x ), w = vI.z * 0.5, y = tiled ? vL.y : vL.y * vI.w;
  float px = max( length( vec2( dFdx( vL.x ), dFdy( vL.x ) ) ) * vI.z, 1e-5 ), py = max( length( vec2( dFdx( y ), dFdy( y ) ) ), 1e-5 );
  float rung = mix( smoothstep( 0.25 - py * 4.0, 0.25 + py * 4.0, abs( fract( y / 0.25 ) - 0.5 ) ), 0.5, smoothstep( 0.03, 0.08, py ) );
  float m;
  if ( kind == 2 ) m = penBand( ax - w * 0.4, 0.028, px );
  else if ( kind == 3 ) m = penBand( x, w * 0.7, px ) * rung;
  else if ( kind == 4 ) m = max( penBand( ax - w * 0.92, 0.025, px ), penBand( x, w * 0.34, px ) * rung );
  else if ( kind == 5 ) m = penBand( ax - w * 0.7, 0.035, px );
  else if ( kind == 7 ) m = max( penBand( ax - w * 0.9, 0.035, px ), penBand( x, w * 0.85, px ) * rung * 0.6 );
  else if ( kind == 0 ) m = max( print( vec2( x, y - vI.w * 0.18 ), vI.w * vec2( 0.16, 0.24 ), px ), print( vec2( x, y + vI.w * 0.23 ), vI.w * vec2( 0.13, 0.17 ), px ) );
  else if ( kind == 1 ) m = print( vec2( x, y - vI.w * 0.1 ), vec2( w * 0.55, vI.w * 0.3 ), px );
  else m = penBand( length( vec2( x + w * 0.85, y ) ) - w * 0.8, 0.05, px ) * step( -w * 0.35, x );
  m *= smoothstep( 0.05, 0.4, vF.z );
  if ( m < 0.02 ) discard;
  gl_FragColor = vec4( vec3( 0.5 * mix( 1.0, 0.6, m ) ), 1.0 );
}
`;

/** A snow angel is its outline in the same thin grey pen as the foot marks, drawn as far as the arms have swept. */
const SNOW_ANGELS = `
uniform sampler2D uAngel;
uniform float uSdRange;
varying vec2 vUv;
varying vec4 vF;
varying vec3 vS;
${PEN}
void main() {
  vec4 c = texture( uAngel, vUv );
  float px = max( length( vec2( dFdx( vUv.x ), dFdy( vUv.x ) ) ) * vS.x, 1e-5 );
  float m = penBand( ( c.a - 0.5 ) * 2.0 * uSdRange, 0.022, px ) * smoothstep( c.b - 0.1, c.b, vF.w ) * smoothstep( 0.05, 0.4, vF.z );
  if ( m < 0.02 ) discard;
  gl_FragColor = vec4( vec3( 0.5 * mix( 1.0, 0.6, m ) ), 1.0 );
}
`;

export const groundMaterials: { [K in keyof ArtMaterials]?: (m: ArtMaterials[K]) => void } = {
  ground: (m) =>
    redraw(
      m,
      "snow",
      () => {},
      (sh) => {
        Object.assign(sh.uniforms, slopeUniforms);
        addPen(sh);
        sh.fragmentShader = swap(sh.fragmentShader, "void main() {", `${HILL_GLSL}${RUN_GLSL}void main() {`);
      },
    ),
  roads(m) {
    m.transparent = false;
    redraw(
      m,
      "road",
      (sh) => {
        instead(sh, "map_fragment", ROADS);
        instead(sh, "emissivemap_fragment", ROADS_GLOW);
      },
      addPen,
    );
  },
  paving: (m) =>
    redraw(
      m,
      "paving",
      (sh) => instead(sh, "map_fragment", PAVING),
      (sh) => {
        addPen(sh);
        sh.fragmentShader = swap(
          sh.fragmentShader,
          "void main() {",
          "float kHash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }\nvoid main() {",
        );
      },
    ),
  skiTrails(m) {
    m.transparent = false;
    redraw(m, "xc", (sh) => instead(sh, "map_fragment", SKI_TRAILS), addPen);
  },
  snowPiles: (m) =>
    redraw(
      m,
      "pile",
      () => {},
      (sh) => {
        sh.vertexShader = swap(
          swap(sh.vertexShader, "#include <common>", "#include <common>\nvarying vec3 vKuntaW, vKuntaN;"),
          "#include <project_vertex>",
          "#include <project_vertex>\nvKuntaW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvKuntaN = mat3( modelMatrix ) * objectNormal;",
        );
        sh.fragmentShader = swap(sh.fragmentShader, "#include <common>", "#include <common>\nvarying vec3 vKuntaW, vKuntaN;");
        instead(sh, "opaque_fragment", `${PILES}\n#include <opaque_fragment>`);
        addPen(sh);
      },
    ),
  tracks: (m) => void (m.fragmentShader = TRACKS),
  snowAngels: (m) => void (m.fragmentShader = SNOW_ANGELS),
  /** A post whose upper half has the colour of the run. It never gets narrower than two pixels or so, and reads the same at night. */
  pisteMarkers: (m) =>
    redraw(
      m,
      "marker",
      () => {},
      (sh) => {
        sh.vertexShader = swap(
          sh.vertexShader,
          "vMarkerHeight = position.y;",
          `vMarkerHeight = position.y;
transformed.xz *= max( 2.2, length( ( instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz - cameraPosition ) / 30.0 );`,
        );
        instead(
          sh,
          "opaque_fragment",
          `vec3 kuntaBase = vMarkerHeight > 0.8 ? kuntaInk( diffuseColor.rgb ) : ${glsl(INKS.line)};
float kuntaDash = 0.0;
#include <opaque_fragment>
gl_FragColor.a = 1.0;`,
        );
      },
    ),
};
