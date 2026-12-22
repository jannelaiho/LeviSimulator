/** Replaces main() of the outline pass; the declarations and depth helpers above it stay. */
export const ANIME_INK_MAIN = `
uniform float uStorm;
float invZ( vec2 uv ) { return -1.0 / viewZ( texture2D( tDepth, depthUV( uv ) ).r ); }
float inkAt( vec2 uv, vec2 t ) {
  float c = invZ( uv );
  float l = invZ( uv - vec2( t.x, 0.0 ) ), r = invZ( uv + vec2( t.x, 0.0 ) );
  float d = invZ( uv - vec2( 0.0, t.y ) ), u = invZ( uv + vec2( 0.0, t.y ) );
  float m = max( c, max( max( l, r ), max( d, u ) ) );
  float z = 1.0 / m;
  float e = ( abs( l + r - 2.0 * c ) + abs( d + u - 2.0 * c ) ) / m;
  // the same crease covers fewer pixels close up, so near surfaces need a lower threshold to keep their folds
  float k = mix( 0.012, 0.05, smoothstep( 1.0, 25.0, z ) );
  return smoothstep( k, k * 2.6, e ) * ( 1.0 - smoothstep( uLineFar * 0.3, uLineFar, z ) );
}
void main() {
  vec4 c = texture2D( tColor, vUv );
  if ( uLine > 0.0 ) {
    float z = -viewZ( texture2D( tDepth, depthUV( vUv ) ).r );
    // a heavier pen for what is close
    vec2 t = vec2( uTexel.x / uTexel.y, 1.0 ) / 900.0 * mix( 1.9, 0.9, smoothstep( 4.0, 70.0, z ) );
    vec2 h = uTexel * 0.5;
    float ink = 0.25 * ( inkAt( vUv + vec2( h.x, h.y ), t ) + inkAt( vUv + vec2( -h.x, h.y ), t ) + inkAt( vUv + vec2( h.x, -h.y ), t ) + inkAt( vUv - h, t ) );
    // the pen turns pale where it crosses a black shadow, so a figure keeps its drawing in the dark
    float dark = 1.0 - smoothstep( 0.012, 0.045, lum( c.rgb ) );
    vec3 pen = mix( vec3( 0.006, 0.009, 0.012 ), uInk, dark * ( 1.0 - smoothstep( 14.0, 60.0, z ) ) );
    c.rgb = mix( c.rgb, pen, ink * mix( 1.0, 0.55, smoothstep( 60.0, 300.0, z ) ) * ( 1.0 - uStorm * smoothstep( 16.0, 62.0, z ) ) );
  }
  gl_FragColor = c;
}`;

export const ANIME_FINAL_FS = `
uniform sampler2D tDiffuse, tBloom1, tBloom2, tBloom3;
uniform float uExposure, uNight, uAspect, uTime, uSat, uBloomOn, uRush;
uniform vec3 uLo, uHi, uLift, uBloomW;
varying vec2 vUv;
float h1( float n ) { return fract( sin( n * 91.3458 ) * 47453.5453 ); }
void main() {
  vec3 c = texture2D( tDiffuse, vUv ).rgb;
  if ( any( isnan( c ) ) ) c = vec3( 0.0 );
  // at speed the background is dragged into dry-brush streaks of its own colours, away from the middle of the frame
  if ( uRush > 0.01 ) {
    vec2 mid = vUv - vec2( 0.5, 0.52 );
    float r = length( mid * vec2( uAspect, 1.0 ) );
    float a = atan( mid.y, mid.x * uAspect ) * 90.0;
    float id = floor( a ) + floor( uTime * 0.25 ) * 17.0;
    float bristle = mix( h1( id ), h1( id + 1.0 ), smoothstep( 0.3, 0.7, fract( a ) ) );
    float far = smoothstep( 0.34 + 0.2 * bristle, 0.85, r ) * uRush;
    if ( far > 0.001 ) {
      for ( int i = 1; i < 10; i++ ) {
        vec3 s = texture2D( tDiffuse, vUv - mid * far * float( i ) * 0.045 * ( 0.6 + 0.8 * bristle ) ).rgb;
        if ( ! any( isnan( s ) ) ) c += min( s, vec3( 4.0 ) );
      }
      c *= 0.1;
      c *= 1.0 + 0.22 * ( bristle - 0.5 ) * far;
    }
  }
  if ( uBloomOn > 0.5 ) c += uBloomW.x * texture2D( tBloom1, vUv ).rgb + uBloomW.y * texture2D( tBloom2, vUv ).rgb + uBloomW.z * texture2D( tBloom3, vUv ).rgb;
  c = clamp( c, 0.0, 16.0 ) * uExposure * 1.0;
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = max( mix( vec3( l ), c, 1.06 ), 0.0 );
  // flat, clean tones up to a short shoulder: no filmic crush
  c = mix( c, 1.0 - 0.32 * exp( -( c - 0.68 ) / 0.32 ), step( 0.68, c ) );
  gl_FragColor = sRGBTransferOETF( vec4( c, 1.0 ) );
}`;
