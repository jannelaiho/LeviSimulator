export const ANIME_COMPOSE_FS = `
uniform sampler2D tColor, tAO;
uniform vec2 uTexel;
uniform float uAO, uLine, uLineFar, uLineW, uDebug;
uniform vec3 uInk;
varying vec2 vUv;
float lum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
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
    vec2 t = uTexel * uLineW * mix( 1.7, 0.9, smoothstep( 4.0, 70.0, z ) );
    vec2 h = uTexel * 0.5;
    float ink = 0.25 * ( inkAt( vUv + vec2( h.x, h.y ), t ) + inkAt( vUv + vec2( -h.x, h.y ), t ) + inkAt( vUv + vec2( h.x, -h.y ), t ) + inkAt( vUv - h, t ) );
    // coloured ink: a dark, saturated version of what it borders
    vec3 pen = mix( c.rgb * 0.1, vec3( 0.03, 0.028, 0.085 ), 0.75 );
    c.rgb = mix( c.rgb, pen, ink * mix( 0.95, 0.6, smoothstep( 60.0, 300.0, z ) ) );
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
  if ( uBloomOn > 0.5 ) c += uBloomW.x * texture2D( tBloom1, vUv ).rgb + uBloomW.y * texture2D( tBloom2, vUv ).rgb + uBloomW.z * texture2D( tBloom3, vUv ).rgb;
  c = clamp( c, 0.0, 16.0 ) * uExposure * mix( 1.22, 0.8, uNight );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = max( mix( vec3( l ), c, 1.16 ), 0.0 );
  // flat, clean tones up to a short shoulder: no filmic crush
  c = mix( c, 1.0 - 0.32 * exp( -( c - 0.68 ) / 0.32 ), step( 0.68, c ) );
  // speed lines around the edge of the frame when skiing fast
  if ( uRush > 0.01 ) {
    vec2 d = ( vUv - 0.5 ) * vec2( uAspect, 1.0 );
    float a = atan( d.y, d.x ) * 38.0;
    float id = floor( a ) + floor( uTime * 0.2 ) * 17.0;
    float reach = mix( 1.05, 0.52, uRush ) + 0.35 * h1( id );
    float w = abs( fract( a ) - 0.5 ) * 2.0;
    float line = smoothstep( reach, reach + 0.45, length( d ) ) * step( 0.45, h1( id + 3.1 ) );
    c = mix( c, vec3( 1.0 ), smoothstep( line, line - 0.12, w ) * step( 0.01, line ) * 0.75 * uRush );
  }
  gl_FragColor = sRGBTransferOETF( vec4( c, 1.0 ) );
}`;
