/** The drawn sky: far ridge, Levi, stars and aurora. Uses hash, vn, dry and the uniforms of mangaPass.ts. */
export const SKY_INK = `
float ripple( float a, float s ) { return 0.5 * sin( a * 3.0 + s ) + 0.3 * sin( a * 7.0 + s * 2.3 ) + 0.2 * sin( a * 15.0 + s * 4.1 ); }

// Levi: one broad bald hump, forest up to the tree line, pistes cut straight down through it
float hill( vec3 d, float az, float px, float sky ) {
  float el = d.y;
  float farTop = 0.03 + 0.012 * ripple( az, 2.0 );
  if ( abs( el - farTop ) < px * 1.1 && sin( az * 31.0 ) > -0.7 ) sky = 0.5;
  else if ( el < farTop ) sky = 0.4 * uNight;
  float x = az - 0.95;
  x = mod( x + 3.14159, 6.28318 ) - 3.14159;
  float hump = 0.135 * exp( -pow( abs( x ) / 0.85, 2.6 ) );
  float x2 = mod( az + 2.0 + 3.14159, 6.28318 ) - 3.14159;
  hump = max( hump, 0.075 * exp( -pow( abs( x2 ) / 0.7, 2.4 ) ) ) + 0.003 * ripple( az * 2.0, 1.0 ) * smoothstep( 0.004, 0.03, hump );
  if ( el > hump ) return sky;
  float tree = hump * 0.74 + 0.006 * vn( vec2( az * 160.0, 1.0 ) ) + 0.012 * ripple( az * 3.0, 5.0 );
  float snow = 0.4 * uNight;
  if ( el > tree ) return hump - el < px * 1.6 ? 0.5 : snow;
  float ink = uNight > 0.5 ? 0.72 : 0.5;
  for ( int i = 0; i < 9; i++ ) {
    float fi = float( i );
    float c = 0.95 + ( fi - 4.0 ) * 0.17 + 0.05 * sin( fi * 9.0 ) + ( tree - el ) * 1.7 * sin( fi * 4.7 );
    float w = 0.008 + 0.012 * hash( vec2( fi, 2.0 ) ) + ( tree - el ) * 0.09;
    float e = abs( mod( az - c + 3.14159, 6.28318 ) - 3.14159 ) - w + 0.004 * vn( vec2( el * 500.0, fi ) );
    if ( e < 0.0 ) ink = snow;
  }
  return ink;
}

float skyInk( vec3 d, float px ) {
  float el = asin( clamp( d.y, -1.0, 1.0 ) ), az = atan( d.x, -d.z );
  vec2 q = vec2( az, el ) * uRes.y / ( 2.0 * uProj.y ) / uS;
  float ink;
  if ( uNight > 0.5 ) {
    ink = 1.0;
    vec2 sp = d.xz / ( d.y + 0.4 ) * 13.0, c = floor( sp ), f = fract( sp ) - 0.5;
    float h = hash( c + 7.1 );
    f -= ( vec2( hash( c + 1.3 ), hash( c + 5.9 ) ) - 0.5 ) * 0.7;
    if ( h > 0.74 && el > 0.13 && length( f ) < 0.018 + 0.03 * h * h * h ) ink = 0.0;
    // the aurora is two pulls of a wide, nearly dry brush
    for ( int i = 0; i < 2; i++ ) {
      float fi = float( i ), t = uTime * 0.02 + fi * 2.3;
      float a = az - 0.1 + fi * 0.5;
      float mid = 0.52 + fi * 0.26 + 0.17 * sin( a * 1.5 + t ) + 0.06 * sin( a * 4.2 - t );
      float half_ = ( 0.13 - 0.04 * fi ) * ( 0.75 + 0.35 * sin( a * 2.1 + 1.0 + fi ) );
      float v = ( el - mid ) / half_;
      if ( abs( v ) > 1.0 ) continue;
      float run = smoothstep( -1.7, -1.35, a ) * smoothstep( 1.9, 0.2, a );
      float bristle = 0.65 * vn( vec2( a * 1.6 + fi * 9.0, v * 24.0 ) ) + 0.35 * vn( vec2( a * 9.0, v * 61.0 + 3.0 ) );
      if ( bristle < 0.12 + 0.66 * run * ( 1.0 - 0.45 * v * v ) ) ink = 0.5;
    }
  } else {
    ink = 0.2 * dry( q * vec2( 1.0, 0.75 ), 0.3 * smoothstep( 0.3, 0.95, el ) );
  }
  return hill( d, az, px, ink );
}
`;
