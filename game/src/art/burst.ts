import type * as THREE from "three";

/** What the styles share for the New Year fireworks: sparks and streaks as flat shapes that shrink instead of fading. */
function swap(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`art: the fireworks shader changed near "${from}"`);
  return text.replace(from, () => to);
}

const HUE = `
  float strong = max( vC.r, max( vC.g, vC.b ) );
  vFade = clamp( strong / 4.0, 0.0, 1.0 );
  vC /= max( strong, 1e-4 );`;

const FLASH_M = "20.0";

const SPARK = `
varying vec3 vC;
varying float vFade;
float spark() {
  float px = fwidth( gl_PointCoord.x );
  float r = max( 0.26, min( 0.5, 1.3 * px ) ) * vFade;
  if ( r < 0.4 * px ) discard;
  return clamp( ( r - length( gl_PointCoord - 0.5 ) ) / px + 0.5, 0.0, 1.0 );
}
`;

/**
 * `code` writes the colour from `vC`, the bare hue, and `spark()`, how much of the pixel the disc covers.
 * The white flash in the middle of a burst is left out, and `least` keeps distant sparks at that share of the picture's height.
 */
export function flatSparks(m: THREE.ShaderMaterial, code: string, { grow = 1, least = 0.004, pars = "" } = {}): void {
  m.vertexShader = swap(
    swap(
      m.vertexShader,
      "gl_PointSize = clamp(uScale * aSize / max(-mv.z, 1.0), 2.0, 96.0);",
      `gl_PointSize = aSize > ${FLASH_M} ? 0.0 : clamp( uScale * aSize * ${grow.toFixed(2)} / max( -mv.z, 1.0 ), max( 2.0, uScale * ${least.toFixed(4)} ), uScale * 0.1 );${HUE}`,
    ),
    "void main() {",
    "varying float vFade;\nvoid main() {",
  );
  m.fragmentShader = `${pars}${SPARK}\nvoid main() {\n${code}\n}`;
}

/** A streak keeps one strength along its length and gets shorter as it dies. `code` writes the colour from `hue`. */
export const flatStreak = (code: string): string => `
  float strong = max( vColor.r, max( vColor.g, vColor.b ) );
  if ( strong < 0.8 ) discard;
  vec3 hue = vColor.rgb / strong;
  ${code}`;
