import { NORTHERN_LIGHTS_GLSL } from "../northernLights";
import { glsl } from "./inks";

const FAINT = "#477a78";
const CLEAR = "#7fc29a";
const FOOT = "#cfe5b4";

/** Rays laid as flat strokes of three inks. Light has no outline, so no pen goes round them and the stars stand in the gaps. */
export const REVONTULET_GLSL = `
${NORTHERN_LIGHTS_GLSL}
// 0 sky, 1 faint, 2 clear, 3 the bright foot
float ray( float s, float per, float spread, float px ) {
  return mix( lightNoise( s * per ), 0.5, smoothstep( 0.15, 0.4, per * spread * px ) );
}
float strokes( float up, float s, float spread, float tall, float px ) {
  if ( up < 0.0 || up > tall || tall < 6.0 * px ) return 0.0;
  if ( up < 0.026 * tall && tall > 50.0 * px ) return 3.0;
  float slow = ray( s + uDrift * 0.01, 1.3, spread, px ), a = ray( s, 6.0, spread, px ), b = ray( s + 60.0, 11.0, spread, px );
  float clear = 0.06 + 0.2 * slow + 0.3 * a * a * b, faint = clear + 0.06 + 0.3 * slow * a + 0.38 * b * b * b * b;
  float h = up / tall;
  return h < clear ? 2.0 : h < faint ? 1.0 : 0.0;
}
float revontulet( float el, float az, float px, float seen ) {
  float ink = 0.0, out1 = uLights.x * seen, out2 = uLights.y * seen;
  float a = lightAz( az, uLights.w - 0.2 );
  if ( out1 > 0.01 && abs( a ) < 1.7 ) {
    vec3 at = arc( a );
    float tall = 0.2 * out1 * ( 1.0 - 0.55 * out2 ) * smoothstep( 1.7, 0.7, abs( a ) ) * ( 0.35 + 0.65 * lightNoise( at.y * 0.8 - uDrift * 0.02 ) );
    ink = min( strokes( el - at.x, at.y - uDrift * 0.008, at.z, tall, px ), 2.0 );
  }
  a = lightAz( az, uLights.w + 0.35 );
  if ( out2 > 0.01 && abs( a ) < 1.6 ) for ( int i = 0; i < 3; i++ ) {
    vec3 at;
    if ( !band( i, a, at ) ) break;
    float tall = 0.66 * out2 * ( 1.0 - 0.8 * turning( at.z ) ) * smoothstep( 1.6, 0.6, abs( a ) ) * ( 0.12 + 0.88 * lightNoise( at.y * 0.7 + uDrift * 0.03 ) );
    ink = max( ink, strokes( el - at.x, at.y + uDrift * 0.012, at.z, tall, px ) );
  }
  return ink;
}
vec3 lightInk( vec3 c, float ink ) {
  return ink > 2.5 ? ${glsl(FOOT)} : ink > 1.5 ? ${glsl(CLEAR)} : ink > 0.5 ? ${glsl(FAINT)} : c;
}
`;
