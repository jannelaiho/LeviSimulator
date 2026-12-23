import type * as THREE from "three";

/** What the styles share for the New Year fireworks: each spark is one stroke along its flight that thins out instead of fading. */
function swap(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`art: the fireworks shader changed near "${from}"`);
  return text.replace(from, () => to);
}

const FLASH_M = "20.0";

const SPARK = `
varying vec3 vC;
varying vec2 vWay;
varying vec3 vPen;
vec2 along() {
  vec2 c = vec2( gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y ) * vPen.x;
  return vec2( clamp( dot( c, vWay ) / max( vPen.y, 1e-3 ) + 0.5, 0.0, 1.0 ), dot( c, vec2( -vWay.y, vWay.x ) ) );
}
float spark( float ragged ) {
  vec2 c = vec2( gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y ) * vPen.x;
  float s = along().x;
  float r = 0.5 * vPen.z * mix( 0.12, 1.0, s ) * ragged;
  float cover = clamp( r - length( c - vWay * ( s - 0.5 ) * vPen.y ) + 0.5, 0.0, 1.0 );
  if ( cover < 0.02 ) discard;
  return cover;
}
`;

/**
 * `code` writes the colour from `vC`, the bare hue, and `spark( 1.0 )`, how much of the pixel the stroke covers.
 * The white flash in the middle of a burst is left out, and `least` keeps distant strokes at that share of the picture's height in width.
 */
export function flatSparks(m: THREE.ShaderMaterial, code: string, { grow = 1, least = 0.004, pars = "" } = {}): void {
  m.vertexShader = swap(
    swap(
      swap(m.vertexShader, "attribute vec3 aCol;", "attribute vec3 aCol; attribute vec3 aTrail; varying vec2 vWay; varying vec3 vPen;"),
      "vec4 mv = modelViewMatrix * vec4(position, 1.0);",
      "vec4 mv = modelViewMatrix * vec4( position - 0.5 * aTrail, 1.0 );",
    ),
    "gl_PointSize = clamp(uScale * aSize / max(-mv.z, 1.0), 2.0, 96.0);",
    `
  float strong = max( vC.r, max( vC.g, vC.b ) );
  float fade = clamp( strong / 4.0, 0.0, 1.0 );
  vC /= max( strong, 1e-4 );
  float near = max( -mv.z, 1.0 );
  vec3 trail = mat3( modelViewMatrix ) * aTrail;
  vec2 onScreen = ( trail.xy + mv.xy * trail.z / near ) * projectionMatrix[ 1 ][ 1 ] * uScale / ( 1.8 * near );
  float len = length( onScreen );
  vWay = len > 0.01 ? onScreen / len : vec2( 0.0, 1.0 );
  float wide = aSize > ${FLASH_M} ? 0.0 : clamp( uScale * aSize * ${grow.toFixed(2)} / near, uScale * ${least.toFixed(4)}, uScale * 0.011 ) * fade;
  len = min( len, uScale * 0.16 );
  vPen = vec3( len + wide + 2.0, len, wide );
  gl_PointSize = vPen.x;
  if ( wide < 0.5 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );`,
  );
  m.fragmentShader = `${pars}${SPARK}\nvoid main() {\n${code}\n}`;
}
